// api.errors-no-internals: errores de base, de validación, inesperados y de dominio a través del
// adaptador HTTP real de tRPC. La respuesta lleva un mensaje fijo en español sin SQL, trazas ni ids
// internos; el detalle va solo al log, con el requestId.
import { describe, expect, test } from "bun:test";
import { Conflict, createLogger, Forbidden, Invalid, NotFound, RateLimited } from "@foco/core";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { Writable } from "node:stream";
import { z } from "zod";
import { ERROR_MESSAGES, PublicError } from "./errors";
import type { Services } from "./services";
import { procedure, router } from "./trpc";

const INTERNAL_ID = "0190a000-0000-7000-8000-00000000abcd";

/** Imita el `DatabaseError` de node-postgres: mensaje con SQL, detalle con datos y la consulta. */
function databaseError(): Error {
  return Object.assign(
    new Error('duplicate key value violates unique constraint "user_email_unique"'),
    {
      code: "23505",
      detail: "Key (email)=(ana@ejemplo.com) already exists.",
      table: "user",
      constraint: "user_email_unique",
      query: `INSERT INTO "user" ("id", "email") VALUES ('${INTERNAL_ID}', 'ana@ejemplo.com')`,
    },
  );
}

/** Imita `DrizzleQueryError`: los parámetros, con datos de usuario, van en el mensaje. */
function drizzleQueryError(): Error {
  const query = 'insert into "comments" ("body", "task_id") values ($1, $2)';
  const params = ["texto privado del comentario", INTERNAL_ID];
  const error = Object.assign(
    new Error(`Failed query: ${query}\nparams: ${params.join(",")}`, { cause: databaseError() }),
    { query, params },
  );
  error.name = "DrizzleQueryError";
  return error;
}

const appRouter = router({
  drizzle: procedure.mutation(() => {
    throw drizzleQueryError();
  }),
  extraData: procedure.mutation(() => {
    const data = { reason: "handle_taken", internalSql: "SELECT 1", httpStatus: 200 };
    throw new PublicError("CONFLICT", data, undefined);
  }),
  unavailable: procedure.mutation(() => {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "pg caído" });
  }),
  database: procedure.mutation(() => {
    throw databaseError();
  }),
  validation: procedure
    .input(z.object({ email: z.email(), title: z.string().min(1) }))
    .mutation(() => "ok"),
  unexpected: procedure.mutation(() => {
    throw new TypeError(`Cannot read properties of undefined (reading '${INTERNAL_ID}')`);
  }),
  notFound: procedure.mutation(() => {
    throw new NotFound(`task ${INTERNAL_ID}`);
  }),
  forbidden: procedure.mutation(() => {
    throw new Forbidden(`workspace ${INTERNAL_ID}`, "members.manage");
  }),
  conflict: procedure.mutation(() => {
    throw new Conflict("handle_taken", `handle ocupado por ${INTERNAL_ID}`);
  }),
  unsafeReason: procedure.mutation(() => {
    throw new Conflict(`SELECT * FROM "user" WHERE id = '${INTERNAL_ID}'`);
  }),
  invalid: procedure.mutation(() => {
    throw new Invalid("due_before_start", ["dueDate", `x'; DROP TABLE ${INTERNAL_ID}`]);
  }),
  rateLimited: procedure.mutation(() => {
    throw new RateLimited(12.3);
  }),
  badOutput: procedure
    .output(z.object({ secretColumn: z.number() }))
    .mutation(() => ({ secretColumn: "no es un número" }) as unknown as { secretColumn: number }),
  unauthorized: procedure.mutation(() => {
    throw new TRPCError({ code: "UNAUTHORIZED", message: `sesión ${INTERNAL_ID} caducada` });
  }),
});

interface Call {
  status: number;
  text: string;
  body: { error: { message: string; data: Record<string, unknown> } };
  logs: string;
}

async function call(
  path: string,
  input?: unknown,
  raw?: string,
  method: "GET" | "POST" = "POST",
): Promise<Call> {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  const log = createLogger({ service: "test", level: "debug" }, sink);
  const response = await fetchRequestHandler({
    endpoint: "/trpc",
    router: appRouter,
    req: new Request(`http://foco.test/trpc/${path}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(method === "POST" ? { body: raw ?? JSON.stringify(input ?? null) } : {}),
    }),
    createContext: () => ({
      requestId: "req-1234",
      log,
      // Estos procedimientos no usan la base ni la sesión.
      services: {} as Services,
      session: async () => null,
      token: null,
      limitSession: { consume: async () => {}, ensureWithin: async () => {} },
      limitPublicRead: async () => {},
      limitEmails: { consume: async () => {}, ensureWithin: async () => {} },
    }),
  });
  const text = await response.text();
  return { status: response.status, text, body: JSON.parse(text), logs: lines.join("") };
}

/** Nada interno en lo que recibe el cliente. */
const LEAKS = [
  "duplicate key",
  "constraint",
  "user_email_unique",
  "INSERT",
  "SELECT",
  "DROP",
  "ana@ejemplo.com",
  INTERNAL_ID,
  "Cannot read",
  "TypeError",
  "stack",
  "    at ",
  "/workspace",
  "node_modules",
  "members.manage",
  "Key (",
  "secretColumn",
  "caducada",
];

function expectNoLeaks(result: Call) {
  for (const leak of LEAKS) expect(result.text).not.toContain(leak);
}

describe("api.errors-no-internals", () => {
  test("error de base: 500 con mensaje genérico; el SQL y los datos solo en el log", async () => {
    const result = await call("database");
    expect(result.status).toBe(500);
    expect(result.body.error.message).toBe(ERROR_MESSAGES.INTERNAL_SERVER_ERROR);
    expect(result.body.error.data["requestId"]).toBe("req-1234");
    expectNoLeaks(result);
    expect(result.logs).toContain("user_email_unique");
    expect(result.logs).toContain("req-1234");
  });

  test("error de consulta de Drizzle: ni los parámetros ni el detalle de Postgres llegan al log", async () => {
    const result = await call("drizzle");
    expect(result.status).toBe(500);
    expectNoLeaks(result);
    expect(result.logs).not.toContain("texto privado del comentario");
    expect(result.logs).not.toContain("ana@ejemplo.com");
    expect(result.logs).not.toContain(INTERNAL_ID);
    expect(result.logs).toContain("user_email_unique");
    expect(result.logs).toContain("23505");
    expect(result.logs).toContain('insert into \\"comments\\"');
  });

  test("cualquier 5xx se registra como error, no solo el 500", async () => {
    const result = await call("unavailable");
    expect(result.status).toBe(503);
    expect(result.logs).toContain('"level":50');
    expect(result.text).not.toContain("pg caído");
  });

  test("error inesperado: 500 genérico, sin traza ni ids; la traza va al log", async () => {
    const result = await call("unexpected");
    expect(result.status).toBe(500);
    expect(result.body.error.message).toBe(ERROR_MESSAGES.INTERNAL_SERVER_ERROR);
    expectNoLeaks(result);
    expect(result.logs).toContain("Cannot read");
    expect(result.logs).toContain('"level":50');
  });

  test("validación: 400 con los campos afectados, sin los valores ni los mensajes de Zod", async () => {
    const result = await call("validation", { email: "ana@ejemplo.com x", title: "" });
    expect(result.status).toBe(400);
    expect(result.body.error.message).toBe(ERROR_MESSAGES.BAD_REQUEST);
    expect(result.body.error.data["fields"]).toEqual(["email", "title"]);
    expect(result.text).not.toContain("ana@ejemplo.com x");
    expect(result.text).not.toContain("Invalid");
    expectNoLeaks(result);
  });

  test("JSON mal formado: 400 genérico, y el cuerpo rechazado no llega ni al log", async () => {
    const result = await call(
      "validation",
      undefined,
      '{"password": "contraseña-secreta" no es json',
    );
    expect(result.status).toBe(400);
    expect(result.body.error.message).toBe(ERROR_MESSAGES.BAD_REQUEST);
    expectNoLeaks(result);
    expect(result.text).not.toContain("contraseña-secreta");
    expect(result.logs).not.toContain("contraseña-secreta");
  });

  test("un error de validación no registra los valores rechazados", async () => {
    const result = await call("validation", { email: "privado@ejemplo.com x", title: "" });
    expect(result.logs).not.toContain("privado@ejemplo.com x");
  });

  test("datos de más en un PublicError no llegan al cliente ni cambian el estado", async () => {
    const result = await call("extraData");
    expect(result.status).toBe(409);
    expect(result.body.error.data["reason"]).toBe("handle_taken");
    expect(result.text).not.toContain("internalSql");
    expect(result.body.error.data["httpStatus"]).toBe(409);
  });

  test("salida que no cumple su esquema: 500 genérico, sin campos y registrado como error", async () => {
    const result = await call("badOutput");
    expect(result.status).toBe(500);
    expect(result.body.error.message).toBe(ERROR_MESSAGES.INTERNAL_SERVER_ERROR);
    expect(result.body.error.data["fields"]).toBeUndefined();
    expect(result.logs).toContain('"level":50');
    // El ZodError de salida queda en el log por ruta y código, sin el valor rechazado.
    expect(result.logs).toContain('"code":"invalid_type"');
    expect(result.logs).toContain("secretColumn");
    expect(result.logs).not.toContain("no es un número");
    expectNoLeaks(result);
  });

  test("errores del propio tRPC conservan su código: sin sesión 401, método no admitido 405", async () => {
    const unauthorized = await call("unauthorized");
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.body.error.message).toBe(ERROR_MESSAGES.UNAUTHORIZED);
    const wrongMethod = await call("database", undefined, undefined, "GET");
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.body.error.message).toBe(ERROR_MESSAGES.BAD_REQUEST);
    expectNoLeaks(wrongMethod);
  });

  test("procedimiento inexistente: 404 genérico, sin listar rutas", async () => {
    const result = await call("noExiste");
    expect(result.status).toBe(404);
    expect(result.body.error.message).toBe(ERROR_MESSAGES.NOT_FOUND);
    expect(result.text).not.toContain('noExiste"');
  });

  const domain = [
    ["notFound", 404, "NOT_FOUND"],
    ["forbidden", 403, "FORBIDDEN"],
    ["conflict", 409, "CONFLICT"],
    ["invalid", 400, "BAD_REQUEST"],
    ["rateLimited", 429, "TOO_MANY_REQUESTS"],
  ] as const;
  for (const [path, status, code] of domain) {
    test(`${path}: ${status} con el mensaje fijo, sin el detalle del error de dominio`, async () => {
      const result = await call(path);
      expect(result.status).toBe(status);
      expect(result.body.error.message).toBe(ERROR_MESSAGES[code]);
      expect(result.body.error.data["code"]).toBe(code);
      expectNoLeaks(result);
      // Un error de dominio no es un fallo: se registra en debug, no en error.
      expect(result.logs).not.toContain('"level":50');
    });
  }

  test("los datos públicos de cada error: motivo estable, campos seguros y espera", async () => {
    expect((await call("conflict")).body.error.data["reason"]).toBe("handle_taken");
    const invalid = await call("invalid");
    expect(invalid.body.error.data["reason"]).toBe("due_before_start");
    expect(invalid.body.error.data["fields"]).toEqual(["dueDate"]);
    expect((await call("rateLimited")).body.error.data["retryAfterSeconds"]).toBe(13);
  });

  test("un motivo que no es un código estable no sale", async () => {
    const result = await call("unsafeReason");
    expect(result.body.error.data["reason"]).toBeUndefined();
    expectNoLeaks(result);
  });
});
