// Verificar un token mientras se revoca (F2-T06), con dos conexiones a Postgres real.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { session } from "../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../test/pg";
import { issueToken } from "../../test/tokens";
import { user } from "../db/schema/auth";
import { apiTokens } from "../db/schema/tokens";
import { MAX_TOKENS } from "./values";
import { verifyToken } from "./verify";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let actor: ReturnType<typeof session>;
beforeAll(async () => {
  // Con otro aislamiento por defecto: lo que lo necesita fija el suyo.
  db = await createPgTestDb({
    sessionSql: "SET default_transaction_isolation = 'repeatable read'",
  });
  const [account] = await db
    .insert(user)
    .values({ name: "Ola", email: "ola@foco.test", handle: "ola", emailVerified: true })
    .returning({ id: user.id });
  actor = session(account!.id);
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.delete(apiTokens);
});

const create = () => issueToken(db, { actor, name: "CLI", scopes: ["read"], expiresInDays: null });
const lastUse = async () => (await db.select().from(apiTokens))[0]!.lastUsedAt;

test("adv.token.revoked-reuse: si lo revocan mientras se verifica, ya no vale ni cuenta como uso", async () => {
  const { value } = await create();
  let verifying: ReturnType<typeof verifyToken> | undefined;
  await db.transaction(async (tx) => {
    await tx.update(apiTokens).set({ revokedAt: sql`now()` });
    verifying = verifyToken(db, value);
    await waitForBackend(db, "transactionid");
  });
  expect(await verifying).toBeNull();
  expect(await lastUse()).toBeNull();
});

test("adv.token.expired-reuse: si caduca mientras se verifica, tampoco", async () => {
  const { value } = await create();
  await db.update(apiTokens).set({ expiresAt: sql`clock_timestamp() + interval '1 second'` });
  let verifying: ReturnType<typeof verifyToken> | undefined;
  await db.transaction(async (tx) => {
    await tx.select().from(apiTokens).for("update");
    verifying = verifyToken(db, value);
    await waitForBackend(db, "transactionid");
    await tx.execute(sql`SELECT pg_sleep(1.1)`);
  });
  expect(await verifying).toBeNull();
  expect(await lastUse()).toBeNull();
});

test("dos altas a la vez no pasan del tope", async () => {
  await create();
  await db.execute(sql`
    INSERT INTO api_tokens (user_id, name, token_hash, prefix, scopes)
    SELECT user_id, 'n', encode(sha256(i::text::bytea), 'hex'), 'p', '{read}'
    FROM api_tokens, generate_series(1, ${MAX_TOKENS - 2}::int) i`);
  let creating: Promise<unknown> | undefined;
  await db.transaction(async (tx) => {
    await tx.select().from(user).for("no key update");
    creating = create().then(
      () => "creado",
      (error: { reason?: string }) => error.reason,
    );
    await waitForBackend(db, "transactionid");
    await tx.execute(sql`
      INSERT INTO api_tokens (user_id, name, token_hash, prefix, scopes)
      SELECT id, 'último', repeat('a', 64), 'p', '{read}' FROM "user"`);
  });
  expect(await creating).toBe("too_many_tokens");
});
