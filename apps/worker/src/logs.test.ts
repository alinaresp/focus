// logs.redact-secrets en el worker: un fallo al leer la sesión del handshake se registra sin los
// mensajes de la cadena de errores, que en un error de la base llevan los parámetros de la consulta
// (el token de la sesión entre ellos).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { type Auth, createLogger } from "@foco/core";
import { createTestDb, type TestDb } from "../../../packages/core/test/db";
import { APP_URL, handshake } from "../test/support";
import { startWorker, type Worker } from "./worker";

const token = ["tok", "En", "Sesion", "Secreto", "123"].join("");
let db: TestDb;
let worker: Worker;
const lines: string[] = [];
beforeAll(async () => {
  db = await createTestDb();
  const failing = {
    api: {
      getSession: () => {
        const query = new Error(
          `Failed query: select * from session where token = $1\nparams: ${token}`,
        );
        throw new Error("Failed to get session", { cause: query });
      },
    },
  } as unknown as Auth;
  worker = startWorker({
    db,
    auth: failing,
    appUrl: APP_URL,
    wsPath: "/ws",
    port: 0,
    hostname: "127.0.0.1",
    log: createLogger(
      { service: "worker", level: "info" },
      { write: (l: string) => lines.push(l) },
    ),
    listenUrl: null,
    sweepMs: 3_600_000,
    enqueue: () => Promise.reject(new Error("sin cola en este test")),
  });
});
afterAll(async () => {
  await worker.stop();
  await db.close();
});

test("una sesión ilegible da 503 y el log no lleva el token", async () => {
  const status = await handshake(worker.port, "/ws", {
    origin: APP_URL,
    cookie: `better-auth.session_token=${token}.firma`,
  });
  expect(status).toBe(503);
  const out = lines.join("");
  expect(out).toContain("no se pudo leer la sesión del socket");
  expect(out).not.toContain(token);
});
