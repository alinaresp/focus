// auth.password-change-closes-sessions con conexiones de verdad y a través del manejador: un inicio
// de sesión con la contraseña antigua, detenido entre comprobarla y crear la sesión, mientras otra
// petición la restablece. Al reanudarse, la sesión no nace (trigger `session_after_password_change`).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestAuth, NEW_STRONG_PASSWORD, STRONG_PASSWORD } from "../../test/auth";
import { createPgTestDb } from "../../test/pg";
import { session, user } from "../db/schema/auth";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(async () => {
  await db.close();
});

test("un inicio de sesión solapado con un restablecimiento no deja sesión", async () => {
  let pause: { reached: () => void; release: Promise<void> } | undefined;
  const t = createTestAuth(db, ["rita@foco.test"], {
    testHooks: {
      beforeSessionCreate: async () => {
        const current = pause;
        if (current === undefined) return;
        current.reached();
        await current.release;
      },
    },
  });
  const email = "rita@foco.test";
  expect((await t.signUp(email)).status).toBe(200);
  await t.verify(email);
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  await db.delete(session).where(eq(session.userId, row!.id));

  let reached = () => {};
  const atPause = new Promise<void>((resolve) => {
    reached = resolve;
  });
  let release = () => {};
  pause = {
    reached,
    release: new Promise<void>((resolve) => {
      release = resolve;
    }),
  };
  const signIn = t.signIn(email, STRONG_PASSWORD);
  // Si el inicio de sesión termina sin llegar a la pausa, el test falla aquí y no por tiempo.
  await Promise.race([
    atPause,
    signIn.then((r) => {
      throw new Error(`el inicio de sesión terminó antes de la pausa: ${r.status} ${r.text}`);
    }),
  ]);
  pause = undefined;

  // Con el inicio de sesión detenido, la persona restablece su contraseña desde otro sitio.
  expect((await t.call("/request-password-reset", { body: { email } })).status).toBe(200);
  const mail = t.mails.findLast((sent) => sent.kind === "reset" && sent.to === email);
  const token = new URL(mail!.url).pathname.split("/").at(-1)!;
  const reset = await t.call("/reset-password", {
    body: { token, newPassword: NEW_STRONG_PASSWORD },
  });
  expect(reset.status).toBe(200);

  release();
  const result = await signIn;
  expect(result.status).not.toBe(200);
  expect(await db.$count(session, eq(session.userId, row!.id))).toBe(0);
  // Con la contraseña nueva, sí.
  expect((await t.signIn(email, NEW_STRONG_PASSWORD)).status).toBe(200);
});
