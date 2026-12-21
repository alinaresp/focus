// H2 contra Postgres 19 real (TRD D29): PGlite tiene una sola sesión y no distingue conexiones.
// Un hook dentro del alta de Better Auth no comparte su transacción: por la conexión de Foco no ve la
// cuenta sin confirmar, y si el alta falla, lo que Foco escribió desde el hook se queda.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq, sql } from "drizzle-orm";
import { schema } from "../db/client";
import { events } from "../db/schema/events";
import { user } from "../db/schema/auth";
import { STRONG_PASSWORD } from "../../test/auth";
import { createPgTestDb } from "../../test/pg";
import { userAdditionalFields } from "./schema-options";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(() => db.close());

describe("H2: Better Auth escribe en su propia transacción", () => {
  test("desde un hook del alta, Foco no ve la cuenta y lo que escribe sobrevive al fallo del alta", async () => {
    const seen: string[] = [];
    const auth = betterAuth({
      baseURL: "http://foco.test",
      secret: "secreto-de-tests-con-mas-de-32-caracteres",
      telemetry: { enabled: false },
      logger: { disabled: true },
      database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
      advanced: { database: { generateId: "uuid" } },
      user: { additionalFields: userAdditionalFields },
      emailAndPassword: { enabled: true },
      databaseHooks: {
        account: {
          create: {
            // Dentro de la transacción del alta: la cuenta ya está insertada, la credencial aún no.
            before: async (account) => {
              const rows = await db
                .select({ id: user.id })
                .from(user)
                .where(eq(user.id, account.userId));
              seen.push(rows.length > 0 ? "visible" : "invisible");
              await db.insert(events).values({
                type: "workspace.deleted",
                actorClient: "system",
                payload: {
                  workspaceId: "0190a000-0000-7000-8000-000000000009",
                  key: "AB",
                  memberIds: [],
                },
              });
              throw new Error("fallo provocado tras escribir el evento");
            },
          },
        },
      },
    });
    const body = {
      name: "h2",
      email: "h2@foco.test",
      password: STRONG_PASSWORD,
      handle: "h2_user",
    };
    await expect(auth.api.signUpEmail({ body })).rejects.toThrow();
    expect(seen).toEqual(["invisible"]);
    expect(await db.select({ id: user.id }).from(user)).toEqual([]);
    const [{ count }] = (await db.execute(sql`SELECT count(*)::int AS count FROM events`)).rows as [
      { count: number },
    ];
    expect(count).toBe(1);
  });
});
