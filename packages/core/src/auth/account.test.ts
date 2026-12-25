// La propia cuenta desde la web (F2-T14j): cada uno ve solo la suya, sus sesiones sin tokens, y un
// token personal no la lee.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "../../test/db";
import { newAccount, session as sessionActor, token as tokenActor } from "../../test/invitations";
import { openSession } from "../../test/tokens";
import { session, user } from "../db/schema/auth";
import { Forbidden, NotFound } from "../errors";
import { accountSettings, accountSummary } from "./account";

let db: Awaited<ReturnType<typeof createTestDb>>;
let ana: string;
let bea: string;
let anaRow: typeof user.$inferSelect;
beforeAll(async () => {
  db = await createTestDb();
  ana = (await newAccount(db, "ana")).id;
  bea = (await newAccount(db, "bea")).id;
  [anaRow] = (await db.select().from(user).where(eq(user.id, ana))) as [typeof anaRow];
});
afterAll(() => db.close());

describe("accountSettings", () => {
  test("la sesión que pregunta va primero; las caducadas y las de otros no salen", async () => {
    const mine = await openSession(db, ana);
    const phone = await openSession(db, ana);
    const old = await openSession(db, ana);
    const hers = await openSession(db, bea);
    await db.update(session).set({ userAgent: "Telefono/1" }).where(eq(session.id, phone));
    await db.execute(sql`UPDATE session SET expires_at = now() WHERE id = ${old}`);

    const { sessions, ...profile } = await accountSettings(db, {
      actor: sessionActor(ana),
      sessionId: mine,
    });
    expect(profile).toEqual({
      name: anaRow.name,
      handle: anaRow.handle,
      email: anaRow.email,
      timeZone: anaRow.timezone,
    });
    expect(sessions).toEqual([
      { sessionId: mine, userAgent: null, openedAt: expect.any(String), current: true },
      { sessionId: phone, userAgent: "Telefono/1", openedAt: expect.any(String), current: false },
    ]);
    expect(sessions.map((one) => one.sessionId)).not.toContain(hers);
    for (const one of sessions) Temporal.Instant.from(one.openedAt);
  });

  test("nunca lleva el valor de una sesión", async () => {
    const mine = await openSession(db, ana);
    const answer = JSON.stringify(
      await accountSettings(db, { actor: sessionActor(ana), sessionId: mine }),
    );
    const rows = await db
      .select({ token: session.token })
      .from(session)
      .where(eq(session.userId, ana));
    expect(rows.length).toBeGreaterThan(0);
    for (const { token } of rows) expect(answer).not.toContain(token);
  });
});

describe("accountSummary", () => {
  test("dice si puede crear un workspace: solo un email verificado de la lista", async () => {
    const summary = (signupEmails: string[]) =>
      accountSummary(db, { actor: sessionActor(ana), signupEmails });
    expect(await summary([anaRow.email])).toEqual({
      userId: ana,
      name: anaRow.name,
      handle: anaRow.handle,
      image: null,
      canCreateWorkspace: true,
    });
    expect((await summary([])).canCreateWorkspace).toBe(false);
  });

  test("una cuenta que ya no existe no se encuentra", async () => {
    await expect(
      accountSummary(db, { actor: sessionActor(crypto.randomUUID()), signupEmails: [] }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

test("un token no lee la cuenta, tenga los scopes que tenga", async () => {
  const actor = tokenActor(ana);
  await expect(accountSettings(db, { actor, sessionId: "x" })).rejects.toBeInstanceOf(Forbidden);
  await expect(accountSummary(db, { actor, signupEmails: [] })).rejects.toBeInstanceOf(Forbidden);
});
