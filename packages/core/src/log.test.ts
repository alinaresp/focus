// logs.redact-secrets: cookies, Authorization, contraseñas, tokens y cuerpos de comentarios no llegan al log.
import { describe, expect, test } from "bun:test";
import { createLogger } from "./log";

function capture() {
  const lines: string[] = [];
  const logger = createLogger(
    { service: "test", level: "debug" },
    { write: (l: string) => lines.push(l) },
  );
  return { logger, output: () => lines.join("") };
}

const token = `foco_pat_${"A".repeat(43)}`;
const password = "contraseña-muy-secreta";
const cookie = "better-auth.session_token=abc.def";
const comment = "texto privado del comentario";

describe("logs.redact-secrets", () => {
  test("cabeceras de una petición", () => {
    const { logger, output } = capture();
    logger.info({
      req: {
        method: "POST",
        url: "/api/trpc",
        headers: { cookie, authorization: `Bearer ${token}` },
      },
      res: { headers: { "set-cookie": cookie } },
    });
    const out = output();
    expect(out).not.toContain(cookie);
    expect(out).not.toContain(token);
    expect(out).toContain("/api/trpc");
  });

  test("contraseñas, tokens y secretos a cualquier profundidad", () => {
    const { logger, output } = capture();
    logger.info({
      input: {
        email: "ana@ejemplo.com",
        password,
        newPassword: password,
        currentPassword: password,
      },
      deep: {
        a: { b: { c: { token, apiKey: token, secret: password, BETTER_AUTH_SECRET: password } } },
      },
      list: [{ password }, { authorization: token }],
    });
    const out = output();
    expect(out).not.toContain(password);
    expect(out).not.toContain(token);
    expect(out).toContain("ana@ejemplo.com");
  });

  test("cuerpos de comentarios", () => {
    const { logger, output } = capture();
    logger.info({
      comment: { id: "c1", body: comment },
      input: { taskKey: "FOC-1", body: comment },
    });
    const out = output();
    expect(out).not.toContain(comment);
    expect(out).toContain("FOC-1");
  });

  test("un token dentro del mensaje o de un error", () => {
    const { logger, output } = capture();
    logger.warn(`token rechazado: ${token}`);
    logger.error({ err: new Error(`falló con ${token}`) }, "error");
    const out = output();
    expect(out).not.toContain(token);
    expect(out).toContain("token rechazado");
  });

  test("un error sin mensaje explícito: pino copia err.message a msg", () => {
    const { logger, output } = capture();
    logger.error({ err: new Error(`falló con ${token}`) });
    logger.error(new Error(`otra vez ${token}`));
    expect(output()).not.toContain(token);
  });

  test("argumentos de formato %o y %j", () => {
    const { logger, output } = capture();
    logger.info("entrada %o", { password, comment: { body: comment } });
    logger.info("entrada %j", { input: { password } });
    const out = output();
    expect(out).not.toContain(password);
    expect(out).not.toContain(comment);
  });

  test("campos de un logger hijo y setBindings", () => {
    const { logger, output } = capture();
    const child = logger.child({ requestId: "r9", password, auth: { token } });
    child.info("hijo");
    child.setBindings({ apiKey: token });
    child.info("hijo con bindings");
    const out = output();
    expect(out).not.toContain(password);
    expect(out).not.toContain(token);
    expect(out).toContain("r9");
  });

  test("comentarios registrados directamente o en lista", () => {
    const { logger, output } = capture();
    logger.info({ id: "c2", taskKey: "FOC-2", body: comment });
    logger.info({ comments: [{ id: "c3", body: comment }] });
    const out = output();
    expect(out).not.toContain(comment);
    expect(out).toContain("FOC-2");
  });

  test("tokens en la query de una URL (verificación, recuperación)", () => {
    const { logger, output } = capture();
    // Valor de prueba armado por partes para que gitleaks no lo tome por una clave real.
    const secretParam = ["a1b2c3", "d4e5f6", "secreto"].join("");
    logger.info({ req: { url: `/api/auth/verify-email?token=${secretParam}&callbackURL=/me` } });
    logger.info(`GET /api/auth/reset-password?code=${secretParam}`);
    const out = output();
    expect(out).not.toContain(secretParam);
    expect(out).toContain("/api/auth/verify-email");
    expect(out).toContain("callbackURL=/me");
  });

  test("conserva code y cause de un error, sin secretos", () => {
    const { logger, output } = capture();
    const cause = new Error(`causa con ${token}`);
    const error = Object.assign(new Error("fallo de conexión", { cause }), {
      code: "ECONNREFUSED",
    });
    logger.error({ err: error }, "db");
    const out = output();
    expect(out).toContain("ECONNREFUSED");
    expect(out).toContain("causa con");
    expect(out).not.toContain(token);
  });

  test("el registro conserva lo que no es secreto", () => {
    const { logger, output } = capture();
    logger.info({ requestId: "r1", userId: "u1", via: "web", actor_client: "web" }, "ok");
    const line = JSON.parse(output()) as Record<string, unknown>;
    expect(line).toMatchObject({
      requestId: "r1",
      userId: "u1",
      via: "web",
      service: "test",
      msg: "ok",
    });
  });

  test("cabeceras como pares [nombre, valor]", () => {
    const { logger, output } = capture();
    const headers = new Headers({ cookie, authorization: `Bearer ${token}`, accept: "text/html" });
    logger.info({ headers: Array.from(headers) });
    const out = output();
    expect(out).not.toContain(cookie);
    expect(out).not.toContain(token);
    expect(out).toContain("text/html");
  });

  test("un objeto compartido por dos campos no se marca como ciclo", () => {
    const { logger, output } = capture();
    const shared = { id: "t-1" };
    const loop: Record<string, unknown> = { id: "loop" };
    loop["self"] = loop;
    logger.info({ a: shared, b: shared, loop });
    const line = JSON.parse(output()) as Record<string, unknown>;
    expect(line["b"]).toEqual({ id: "t-1" });
    expect((line["loop"] as Record<string, unknown>)["self"]).toBe("[circular]");
  });

  test("credencial unida al formatear el mensaje", () => {
    const { logger, output } = capture();
    const opaque = ["opaco", "Credencial", "123"].join("");
    logger.info("Authorization: Bearer %s", opaque);
    logger.info({ ruta: "/api" }, "cabecera %s %s", "Bearer", opaque);
    const out = output();
    expect(out).not.toContain(opaque);
    expect(out).toContain("/api");
  });

  test("token de Better Auth en el camino de la URL", () => {
    const { logger, output } = capture();
    const resetToken = ["tok", "Reset", "987"].join("");
    logger.info({ req: { url: `/api/auth/reset-password/${resetToken}?callbackURL=/nueva` } });
    const out = output();
    expect(out).not.toContain(resetToken);
    expect(out).toContain("/api/auth/reset-password/");
  });

  test("cabeceras planas (rawHeaders)", () => {
    const { logger, output } = capture();
    logger.info({ rawHeaders: ["Host", "foco.example", "Cookie", cookie, "Accept", "text/html"] });
    const out = output();
    expect(out).not.toContain(cookie);
    expect(out).toContain("foco.example");
    expect(out).toContain("text/html");
  });

  test("token interpolado con %s en una URL", () => {
    const { logger, output } = capture();
    const opaque = ["tok", "Interp", "456"].join("");
    logger.info("enlace /api/auth/verify-email?token=%s&callbackURL=/me", opaque);
    const out = output();
    expect(out).not.toContain(opaque);
    expect(out).toContain("callbackURL=/me");
  });

  test("respuesta HTTP con cabeceras ya serializadas", () => {
    const { logger, output } = capture();
    logger.info({
      res: { statusCode: 200, _header: `HTTP/1.1 200 OK\r\nSet-Cookie: ${cookie}\r\n` },
    });
    const out = output();
    expect(out).not.toContain(cookie);
    expect(out).toContain("200");
  });

  test("cabeceras Cookie y Set-Cookie escritas dentro de un mensaje o de un error", () => {
    const { logger, output } = capture();
    const opaque = ["sesion", "Opaca", "789"].join("");
    logger.warn(`upgrade rechazado\r\nCookie: foco.session=${opaque}; otra=1\r\nOrigin: x`);
    logger.error(new Error(`respuesta\nset-cookie: foco.session=${opaque}; Path=/`));
    logger.info({ detalle: `cookie:${opaque}` });
    const out = output();
    expect(out).not.toContain(opaque);
    expect(out).toContain("Origin: x");
  });
});
