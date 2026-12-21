// Fila 41 con conexiones de verdad: una sesión cambia a B mientras otra transacción quita esa
// membresía (y aún no confirma), y entretanto la misma sesión cambia a C. El cambio a B espera a
// la membresía; al desaparecer esta, falla sin tocar nada: el activo queda en C, nunca vacío ni A.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createPgTestDb } from "../../test/pg";
import { session } from "../db/schema/auth";
import { NotFound } from "../errors";
import { activeWorkspaceOf, setActiveWorkspace } from "./active-workspace";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});

const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;

async function person(handle: string) {
  const [row] = rows<{ id: string }>(
    await db.execute(sql`INSERT INTO "user" (name, email, handle, email_verified)
                         VALUES (${handle}, ${`${handle}@foco.test`}, ${handle}, true) RETURNING id`),
  );
  return row!.id;
}

/** Workspace con su owner (en la misma transacción: la base exige que nazca con owner). */
function workspace(name: string, key: string, owner: string, members: string[] = []) {
  return db.transaction(async (tx) => {
    const [row] = rows<{ id: string }>(
      await tx.execute(sql`INSERT INTO organization (name, slug, key)
                           VALUES (${name}, ${name.toLowerCase()}, ${key}) RETURNING id`),
    );
    await tx.execute(sql`INSERT INTO member (organization_id, user_id, role)
                         VALUES (${row!.id}, ${owner}, 'owner')`);
    for (const member of members) {
      await tx.execute(sql`INSERT INTO member (organization_id, user_id, role)
                           VALUES (${row!.id}, ${member}, 'member')`);
    }
    return row!.id;
  });
}
afterAll(async () => {
  await db.close();
});

test("dos cambios solapados con una membresía que desaparece: queda el último válido", async () => {
  // Lía es de A, de B (como member) y de C.
  const owner = await person("lia");
  const other = await person("otro");
  const a = await workspace("Alfa", "ALF", owner);
  const b = await workspace("Beta", "BET", other, [owner]);
  const c = { id: await workspace("Gamma", "GAM", owner) };
  const [row] = await db
    .insert(session)
    .values({
      userId: owner,
      token: crypto.randomUUID(),
      expiresAt: sql`now() + interval '1 day'`,
      activeOrganizationId: a,
    })
    .returning({ id: session.id });
  const sessionId = row!.id;

  // Quitar la membresía en B, sin confirmar todavía.
  let commitRemoval = () => {};
  const removalHeld = new Promise<void>((resolve) => {
    commitRemoval = resolve;
  });
  let removalStarted = () => {};
  const started = new Promise<void>((resolve) => {
    removalStarted = resolve;
  });
  const removal = db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM member WHERE organization_id = ${b} AND user_id = ${owner}`);
    removalStarted();
    await removalHeld;
  });
  await started;

  let toB: Promise<unknown> | undefined;
  try {
    toB = setActiveWorkspace(db, { sessionId, userId: owner, workspaceId: b }).then(
      () => "ok" as const,
      (error: unknown) => error,
    );
    // Da tiempo a que el cambio a B quede esperando la membresía.
    await Bun.sleep(150);
    // El cambio a C no espera a nada: si esperara a la membresía de B, el test fallaría por tiempo.
    const toC = setActiveWorkspace(db, { sessionId, userId: owner, workspaceId: c.id });
    const timeout = Bun.sleep(5000).then(() => "esperó" as const);
    expect(await Promise.race([toC, timeout])).toEqual({ activeWorkspaceId: c.id });
  } finally {
    // Pase lo que pase, la transacción retenida termina: si no, la base no se cierra.
    commitRemoval();
    await removal;
  }
  expect(await toB!).toBeInstanceOf(NotFound);
  expect(await activeWorkspaceOf(db, sessionId)).toBe(c.id);
});
