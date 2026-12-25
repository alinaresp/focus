// Tokens personales en el núcleo (F2-T06): se ven una vez, se guardan como hash, solo los administra
// una sesión web y los que caducan o se revocan no vuelven a autenticar.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, pgFailure, SQLSTATE, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import { session, token as tokenActor } from "../../test/invitations";
import { issueToken, openSession } from "../../test/tokens";
import { apiTokens } from "../db/schema/tokens";
import { createToken, listTokens, revokeToken } from "./tokens";
import { MAX_TOKENS, type NewTokenInput } from "./values";
import { bearerValue, hashOf, verifyToken } from "./verify";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.delete(apiTokens);
});

const input: NewTokenInput = { name: "Portátil", scopes: ["read", "write"], expiresInDays: 90 };
const create = (userId = world.people.member, extra: Partial<NewTokenInput> = {}) =>
  issueToken(db, { actor: session(userId), ...input, ...extra });

describe("crear y listar", () => {
  test("el valor se ve una vez; en la base solo queda su SHA-256", async () => {
    const { token, value } = await create();
    expect(value).toMatch(/^foco_pat_[A-Za-z0-9_-]{43}$/);
    expect(token).toMatchObject({ name: "Portátil", scopes: ["read", "write"], expired: false });
    expect(value.startsWith(token.prefix)).toBe(true);
    expect(token.prefix).toHaveLength(13);
    const [row] = await db.select().from(apiTokens);
    expect(row!.tokenHash).toBe(hashOf(value).toString("hex"));
    const secret = value.slice(token.prefix.length);
    expect(JSON.stringify(row)).not.toContain(secret);

    const { tokens: listed } = await listTokens(db, { actor: session(world.people.member) });
    expect(listed).toEqual([token]);
    expect(JSON.stringify(listed)).not.toContain(row!.tokenHash);
    expect((await listTokens(db, { actor: session(world.people.owner) })).tokens).toEqual([]);
  });

  test("dos tokens nunca son iguales, y la caducidad es opcional", async () => {
    const [one, two] = [await create(), await create(undefined, { expiresInDays: null })];
    expect(one.value).not.toBe(two.value);
    expect(two.token.expiresAt).toBeNull();
    const days = Temporal.Instant.from(one.token.createdAt)
      .until(one.token.expiresAt!)
      .total({ unit: "hours" });
    expect(days).toBe(90 * 24);
    const { tokens: listed } = await listTokens(db, { actor: session(world.people.member) });
    expect(listed.map((token) => token.tokenId)).toEqual([two.token.tokenId, one.token.tokenId]);
  });

  test("lo que no vale se rechaza por campo", async () => {
    const cases: [Partial<Record<keyof NewTokenInput, unknown>>, string[]][] = [
      [{ name: " \n " }, ["name"]],
      [{ name: "x".repeat(61) }, ["name"]],
      [{ name: "a\u202Eb" }, ["name"]],
      [{ scopes: [] }, ["scopes"]],
      [{ scopes: ["read", "read"] }, ["scopes"]],
      [{ scopes: ["admin"] }, ["scopes"]],
      [{ expiresInDays: 0 }, ["expiresInDays"]],
      [{ expiresInDays: 367 }, ["expiresInDays"]],
      [{ expiresInDays: 1.5 }, ["expiresInDays"]],
    ];
    for (const [extra, fields] of cases) {
      const attempt = create(undefined, extra as Partial<NewTokenInput>);
      await expect(attempt).rejects.toMatchObject({ reason: "token_invalid", fields });
    }
    expect(await db.select().from(apiTokens)).toEqual([]);
  });

  test("sin la sesión que lo pide (cerrada, caducada, de otra cuenta o inventada) no nace", async () => {
    const actor = session(world.people.member);
    const closed = await openSession(db, world.people.member);
    await db.execute(sql`DELETE FROM session WHERE id = ${closed}`);
    const expired = await openSession(db, world.people.member);
    await db.execute(sql`UPDATE session SET expires_at = now() WHERE id = ${expired}`);
    const other = await openSession(db, world.people.owner);
    for (const sessionId of [closed, expired, other, "no-es-un-id"]) {
      const attempt = createToken(db, { actor, sessionId, ...input });
      await expect(attempt).rejects.toMatchObject({ name: "NotFound", resource: "session" });
    }
    expect(await db.select().from(apiTokens)).toEqual([]);
  });

  test("hay un tope por cuenta; revocar deja sitio", async () => {
    const { token } = await create();
    await db.execute(sql`
      INSERT INTO api_tokens (user_id, name, token_hash, prefix, scopes)
      SELECT ${world.people.member}, 'n', encode(sha256(i::text::bytea), 'hex'), 'p', '{read}'
      FROM generate_series(1, ${MAX_TOKENS - 1}::int) i`);
    await expect(create()).rejects.toMatchObject({ reason: "too_many_tokens" });
    await create(world.people.owner);
    await revokeToken(db, { actor: session(world.people.member), tokenId: token.tokenId });
    await create();
  });
});

describe("adv.token.admin-via-token", () => {
  test("un token con todos los scopes no crea, lista ni revoca tokens", async () => {
    const { token } = await create();
    const actor = tokenActor(world.people.member);
    const attempts = [
      createToken(db, {
        actor,
        sessionId: await openSession(db, world.people.member),
        ...input,
      }),
      listTokens(db, { actor }),
      revokeToken(db, { actor, tokenId: token.tokenId }),
    ];
    for (const attempt of attempts) {
      await expect(attempt).rejects.toMatchObject({ name: "Forbidden", action: "tokens.manage" });
    }
    expect(await db.select().from(apiTokens)).toHaveLength(1);
  });
});

describe("autenticar", () => {
  test("da la cuenta, los scopes y lo que le queda; anota el último uso una vez por minuto", async () => {
    const { token, value } = await create();
    const verified = await verifyToken(db, value);
    expect(verified).toMatchObject({
      tokenId: token.tokenId,
      userId: world.people.member,
      scopes: ["read", "write"],
    });
    expect(verified!.remainingMs! / 86_400_000).toBeCloseTo(90, 2);
    const usedAt = async () => (await db.select().from(apiTokens))[0]!.lastUsedAt;
    const first = await usedAt();
    expect(first).not.toBeNull();
    await verifyToken(db, value);
    expect(await usedAt()).toBe(first);
    await db.update(apiTokens).set({ lastUsedAt: "2026-01-01T00:00:00Z" });
    await verifyToken(db, value);
    expect(await usedAt()).not.toContain("2026-01-01");

    const forever = await create(undefined, { expiresInDays: null });
    expect((await verifyToken(db, forever.value))?.remainingMs).toBeNull();
  });

  test("adv.token.revoked-reuse: revocado no autentica; ni se deja revocar uno ajeno", async () => {
    const { token, value } = await create();
    const { tokenId } = token;
    for (const [userId, id] of [
      [world.people.owner, tokenId],
      [world.people.member, "no-es-un-id"],
      [world.people.member, crypto.randomUUID()],
    ] as const) {
      const attempt = revokeToken(db, { actor: session(userId), tokenId: id });
      await expect(attempt).rejects.toMatchObject({ name: "NotFound" });
    }
    expect(await verifyToken(db, value)).not.toBeNull();

    const actor = session(world.people.member);
    await revokeToken(db, { actor, tokenId });
    const revokedAt = async () => (await db.select().from(apiTokens))[0]!.revokedAt;
    const when = await revokedAt();
    const usedAt = (await db.select().from(apiTokens))[0]!.lastUsedAt;
    expect(await verifyToken(db, value)).toBeNull();
    expect((await listTokens(db, { actor })).tokens).toEqual([]);
    // Repetirlo no mueve la fecha; intentar usarlo tampoco cuenta como uso.
    expect(await revokeToken(db, { actor, tokenId })).toEqual({ tokenId });
    expect(await revokedAt()).toBe(when);
    expect((await db.select().from(apiTokens))[0]!.lastUsedAt).toBe(usedAt);
  });

  test("adv.token.expired-reuse: caducado no autentica, y la lista lo dice", async () => {
    const { token, value } = await create();
    await db
      .update(apiTokens)
      .set({ expiresAt: sql`now()` })
      .where(eq(apiTokens.id, token.tokenId));
    expect(await verifyToken(db, value)).toBeNull();
    const {
      tokens: [listed],
    } = await listTokens(db, { actor: session(world.people.member) });
    expect(listed).toMatchObject({ expired: true, lastUsedAt: null });
  });

  test("adv.token.malformed-header: solo un `Bearer` con un valor bien formado", async () => {
    const { value } = await create();
    expect(bearerValue(`Bearer ${value}`)).toBe(value);
    expect(bearerValue(`bearer ${value}`)).toBe(value);
    const double = new Headers({ authorization: `Bearer ${value}` });
    double.append("authorization", `Bearer ${value}`);
    const headers = [
      "",
      "Bearer",
      "Bearer ",
      value,
      `Basic ${value}`,
      `Bearer ${value} ${value}`,
      double.get("authorization")!,
      `Bearer ${value},${value}`,
      `Bearer ${value.replace("foco_pat_", "ghp_")}`,
      `Bearer ${value.slice(0, -1)}`,
    ];
    for (const header of headers) expect(bearerValue(header)).toBeNull();
    const values = [
      "",
      value.slice(0, -1),
      `${value}A`,
      `${value}\n`,
      ` ${value}`,
      value.toUpperCase(),
      value.replace("foco_pat_", "ghp_"),
      value.replace("foco_pat_", ""),
      hashOf(value).toString("hex"),
      `foco_pat_${"%".repeat(43)}`,
      `foco_pat_${"\0".repeat(43)}`,
      "A".repeat(100_000),
    ];
    for (const wrong of values) expect(await verifyToken(db, wrong)).toBeNull();
  });
});

describe("adv.token.timing-safe", () => {
  test("acertar casi todo el token no tarda distinto que no acertar nada", async () => {
    const { value } = await create();
    const last = value.at(-1) === "A" ? "B" : "A";
    const near = value.slice(0, -1) + last;
    const far = `foco_pat_${"z".repeat(43)}`;
    const times = { near: [] as number[], far: [] as number[] };
    const measure = async (kind: "near" | "far") => {
      const start = performance.now();
      expect(await verifyToken(db, kind === "near" ? near : far)).toBeNull();
      times[kind].push(performance.now() - start);
    };
    // Alternados: lo que haga la máquina entretanto afecta igual a los dos.
    for (let i = 0; i < 300; i += 1) {
      await measure(i % 2 === 0 ? "near" : "far");
      await measure(i % 2 === 0 ? "far" : "near");
    }
    const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length / 2]!;
    const ratio = median(times.near) / median(times.far);
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(1.6);
  });
});

describe("lo que impide la base", () => {
  test("ni el valor en claro como hash, ni scopes inventados, ni dos iguales", async () => {
    const { value } = await create();
    const [row] = await db.select().from(apiTokens);
    const base = {
      userId: world.people.member,
      name: "n",
      prefix: "foco_pat_abcd",
      scopes: ["read"],
      tokenHash: "0".repeat(64),
    };
    const insert = (extra: Partial<typeof base>) =>
      pgFailure(() => db.insert(apiTokens).values({ ...base, ...extra }));
    const violated = (constraint: string) => ({ code: SQLSTATE.checkViolation, constraint });
    expect(await insert({ tokenHash: value })).toMatchObject(violated("api_tokens_hash_format"));
    expect(await insert({ prefix: value })).toMatchObject(violated("api_tokens_prefix_short"));
    expect(await insert({ scopes: [] })).toMatchObject(violated("api_tokens_scopes_valid"));
    expect(await insert({ scopes: ["read", "admin"] })).toMatchObject(
      violated("api_tokens_scopes_valid"),
    );
    expect(await insert({ tokenHash: row!.tokenHash })).toMatchObject({
      code: SQLSTATE.uniqueViolation,
    });
  });
});
