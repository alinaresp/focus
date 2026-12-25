// Carreras de credenciales con conexiones de verdad (F2-T14e): crear un token mientras se restablece
// la contraseña, y activar un workspace mientras se borra.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq, isNull, sql } from "drizzle-orm";
import { createTestAuth, resetPassword } from "../../test/auth";
import { session as sessionActor } from "../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../test/pg";
import { openSession } from "../../test/tokens";
import { session, user } from "../db/schema/auth";
import { apiTokens } from "../db/schema/tokens";
import { NotFound } from "../errors";
import { createToken } from "../tokens/tokens";
import { verifyToken } from "../tokens/verify";
import { deleteWorkspace } from "../usecases/workspaces/delete";
import { activeWorkspaceOf, setActiveWorkspace } from "./active-workspace";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let t: ReturnType<typeof createTestAuth>;
beforeAll(async () => {
  db = await createPgTestDb({ max: 8 });
  t = createTestAuth(db);
});
afterAll(() => db.close());

const settled = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );

async function person(email: string) {
  await t.signedIn(email);
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  return { id: row!.id, sessionId: await openSession(db, row!.id) };
}
const create = (who: { id: string; sessionId: string }) =>
  createToken(db, {
    actor: sessionActor(who.id),
    sessionId: who.sessionId,
    name: "CLI",
    scopes: ["read"],
    expiresInDays: null,
  });
const live = (userId: string) =>
  db.$count(apiTokens, and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));

test("auth.password-reset-revokes-tokens: un alta que esperaba no nace tras el restablecimiento", async () => {
  const ana = await person("ana@foco.test");
  let late: ReturnType<typeof settled> | undefined;
  await db.transaction(async (tx) => {
    // Detiene el alta antes de que mire su sesión, sin estorbar al restablecimiento.
    await tx.select().from(user).where(eq(user.id, ana.id)).for("no key update");
    late = settled(create(ana));
    await waitForBackend(db, "transactionid");
    expect(await resetPassword(t, "ana@foco.test")).toBe(200);
  });
  expect(await late).toMatchObject({ error: { name: "NotFound", resource: "session" } });
  expect(await live(ana.id)).toBe(0);
});

test("auth.password-reset-revokes-tokens: uno a medio crear se revoca al confirmarse", async () => {
  const bea = await person("bea@foco.test");
  await db.execute(sql`
    CREATE FUNCTION slow_token() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN PERFORM pg_sleep(0.4); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER slow_token BEFORE INSERT ON api_tokens
                       FOR EACH ROW EXECUTE FUNCTION slow_token()`);
  try {
    const creating = create(bea);
    await waitForBackend(db, "PgSleep");
    expect(await resetPassword(t, "bea@foco.test")).toBe(200);
    const { value } = await creating;
    expect(await verifyToken(db, value)).toBeNull();
    expect(await live(bea.id)).toBe(0);
  } finally {
    await db.execute(sql`DROP TRIGGER slow_token ON api_tokens`);
    await db.execute(sql`DROP FUNCTION slow_token()`);
  }
});

test("race.activate-vs-delete-workspace: activar espera al borrado y ninguna se aborta", async () => {
  const eva = await person("eva@foco.test");
  const workspaceId = await db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(
      sql`INSERT INTO organization (name, slug, key) VALUES ('Beta', 'beta', 'BET') RETURNING id`,
    );
    await tx.execute(sql`INSERT INTO member (organization_id, user_id, role)
                         VALUES (${rows[0]!.id}, ${eva.id}, 'owner')`);
    return rows[0]!.id;
  });
  // El borrado se detiene con el workspace bloqueado y antes de llegar a sus miembros.
  await db.execute(sql`
    CREATE FUNCTION slow_delete() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN PERFORM pg_sleep(0.6); RETURN OLD; END $$`);
  await db.execute(sql`CREATE TRIGGER slow_delete BEFORE DELETE ON organization
                       FOR EACH ROW EXECUTE FUNCTION slow_delete()`);
  try {
    const deleting = settled(
      deleteWorkspace(db, { actor: sessionActor(eva.id), workspaceId, confirmKey: "BET" }),
    );
    await waitForBackend(db, "PgSleep");
    const activating = settled(
      setActiveWorkspace(db, { sessionId: eva.sessionId, userId: eva.id, workspaceId }),
    );
    expect(await deleting).toEqual({ value: { workspaceId } });
    expect(await activating).toMatchObject({ error: expect.any(NotFound) });
  } finally {
    await db.execute(sql`DROP TRIGGER slow_delete ON organization`);
    await db.execute(sql`DROP FUNCTION slow_delete()`);
  }
  expect(await activeWorkspaceOf(db, eva.sessionId)).toBeNull();
  expect(await db.$count(session, eq(session.id, eva.sessionId))).toBe(1);
});
