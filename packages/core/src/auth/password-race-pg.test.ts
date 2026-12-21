// auth.password-change-closes-sessions con conexiones de verdad y a través del manejador: un inicio
// de sesión con la contraseña antigua, detenido entre comprobarla y crear la sesión, mientras otra
// petición la restablece. Al reanudarse, la sesión no nace (trigger `session_after_password_change`).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  createTestAuth,
  NEW_STRONG_PASSWORD,
  resetTokenOf,
  STRONG_PASSWORD,
} from "../../test/auth";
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
  const token = resetTokenOf(mail!.url);
  const reset = await t.call("/reset-password", {
    body: { token, newPassword: NEW_STRONG_PASSWORD },
  });
  expect(reset.status).toBe(200);

  release();
  const result = await signIn;
  expect(result.status).not.toBe(200);
  // Solo queda la sesión que abre el propio restablecimiento (FLUJO §1): la del inicio detenido no.
  const left = await db
    .select({ token: session.token })
    .from(session)
    .where(eq(session.userId, row!.id));
  expect(left).toHaveLength(1);
  expect(reset.cookies.join(";")).toContain(left[0]!.token);
  // Con la contraseña nueva, sí.
  expect((await t.signIn(email, NEW_STRONG_PASSWORD)).status).toBe(200);
});

test("dos restablecimientos solapados: el primero no abre una sesión que sobreviva al segundo", async () => {
  let pause: { reached: () => void; release: Promise<void> } | undefined;
  const t = createTestAuth(db, ["sara@foco.test"], {
    testHooks: {
      beforeResetSignIn: async () => {
        const current = pause;
        if (current === undefined) return;
        pause = undefined;
        current.reached();
        await current.release;
      },
    },
  });
  const email = "sara@foco.test";
  expect((await t.signUp(email)).status).toBe(200);
  await t.verify(email);
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  const tokenFor = async () => {
    expect((await t.call("/request-password-reset", { body: { email } })).status).toBe(200);
    return resetTokenOf(
      t.mails.findLast((sent) => sent.kind === "reset" && sent.to === email)!.url,
    );
  };
  const first = await tokenFor();
  const second = await tokenFor();

  // El primero escribe su contraseña y se detiene antes de abrir su sesión.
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
  const firstReset = t.call("/reset-password", {
    body: { token: first, newPassword: NEW_STRONG_PASSWORD },
  });
  await Promise.race([
    atPause,
    firstReset.then((r) => {
      throw new Error(`el restablecimiento terminó antes de la pausa: ${r.status} ${r.text}`);
    }),
  ]);

  // Mientras, el segundo cambia la contraseña y entra.
  const secondReset = await t.call("/reset-password", {
    body: { token: second, newPassword: STRONG_PASSWORD },
  });
  expect(secondReset.status).toBe(200);
  expect(secondReset.body).toEqual({ status: true, signedIn: true });

  release();
  const late = await firstReset;
  expect(late.status).toBe(200);
  // El primero cambió una contraseña que ya no es la vigente: no entra.
  expect(late.body).toEqual({ status: true, signedIn: false, superseded: true });
  expect(late.cookies.filter((cookie) => cookie.includes("session_token="))).toEqual([]);
  const left = await db
    .select({ token: session.token })
    .from(session)
    .where(eq(session.userId, row!.id));
  expect(left).toHaveLength(1);
  expect(secondReset.cookies.join(";")).toContain(left[0]!.token);
});

test("el segundo restablecimiento llega justo antes de insertar la sesión del primero: superseded", async () => {
  let pause: { reached: () => void; release: Promise<void> } | undefined;
  const t = createTestAuth(db, ["teo@foco.test"], {
    testHooks: {
      beforeSessionCreate: async () => {
        const current = pause;
        if (current === undefined) return;
        pause = undefined;
        current.reached();
        await current.release;
      },
    },
  });
  const email = "teo@foco.test";
  expect((await t.signUp(email)).status).toBe(200);
  await t.verify(email);
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  const tokenFor = async () => {
    expect((await t.call("/request-password-reset", { body: { email } })).status).toBe(200);
    return resetTokenOf(
      t.mails.findLast((sent) => sent.kind === "reset" && sent.to === email)!.url,
    );
  };
  const first = await tokenFor();
  const second = await tokenFor();

  // El primero escribe su contraseña, lee el reloj y se detiene antes de insertar su sesión.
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
  const firstReset = t.call("/reset-password", {
    body: { token: first, newPassword: NEW_STRONG_PASSWORD },
  });
  await Promise.race([
    atPause,
    firstReset.then((r) => {
      throw new Error(`el restablecimiento terminó antes de la pausa: ${r.status} ${r.text}`);
    }),
  ]);

  // Mientras, el segundo cambia la contraseña y entra.
  const secondReset = await t.call("/reset-password", {
    body: { token: second, newPassword: STRONG_PASSWORD },
  });
  expect(secondReset.status).toBe(200);
  expect(secondReset.body).toEqual({ status: true, signedIn: true });

  release();
  const late = await firstReset;
  expect(late.status).toBe(200);
  // El trigger rechaza su sesión (anterior al segundo cambio) y la respuesta lo dice.
  expect(late.body).toEqual({ status: true, signedIn: false, superseded: true });
  expect(late.cookies.filter((cookie) => cookie.includes("session_token="))).toEqual([]);
  const left = await db
    .select({ token: session.token })
    .from(session)
    .where(eq(session.userId, row!.id));
  expect(left).toHaveLength(1);
  expect(secondReset.cookies.join(";")).toContain(left[0]!.token);
});
