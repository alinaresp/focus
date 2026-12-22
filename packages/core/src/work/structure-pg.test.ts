// Estructura con transacciones concurrentes (Postgres real, TRD D29 y D43): el orden de bloqueo
// workspace → proyecto evita interbloqueos con el borrado del workspace, y dos altas en el mismo
// proyecto no comparten posición.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { session } from "../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../test/pg";
import { addProject } from "../../test/work";
import { member, organization, user } from "../db/schema/auth";
import { folders, tags } from "../db/schema/work";
import { Conflict } from "../errors";
import { renameTag } from "../usecases/tags/rename";
import { createFolder } from "../usecases/folders/create";
import { archiveProject } from "../usecases/projects/archive";
import { deleteWorkspace } from "../usecases/workspaces/delete";

type PgDb = Awaited<ReturnType<typeof createPgTestDb>>;
let db: PgDb;
// La misma base con REPEATABLE READ por defecto en cada sesión: los casos de uso fijan READ
// COMMITTED y no dependen de la configuración del servidor.
let repeatable: PgDb;
let owner: string;
beforeAll(async () => {
  db = await createPgTestDb();
  repeatable = await createPgTestDb({
    sessionSql: "SET default_transaction_isolation = 'repeatable read'",
  });
  owner = await addOwner(db);
  if ((await addOwner(repeatable)) !== owner) throw new Error("la jefa no coincide");
});
afterAll(async () => {
  await db.close();
  await repeatable.close();
});

async function addOwner(target: PgDb): Promise<string> {
  const [row] = await target
    .insert(user)
    .values({
      id: "0190a000-0000-7000-8000-00000000a0a0",
      name: "jefa",
      email: "jefa@foco.test",
      handle: "jefa",
      emailVerified: true,
    })
    .returning({ id: user.id });
  return row!.id;
}

async function newWorkspace(key: string, target: PgDb = db): Promise<string> {
  return target.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: key, slug: key.toLowerCase(), key })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner, role: "owner" });
    return ws!.id;
  });
}

/** Una pausa en cada escritura de `table`, para abrir la ventana entre dos transacciones. */
async function slowly<T>(
  table: "projects" | "folders" | "tags",
  run: () => Promise<T>,
  target: PgDb = db,
): Promise<T> {
  await target.execute(sql`CREATE FUNCTION test_slow() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await target.execute(
    sql`CREATE TRIGGER test_slow BEFORE INSERT OR UPDATE ON ${sql.identifier(table)}
        FOR EACH ROW EXECUTE FUNCTION test_slow()`,
  );
  try {
    return await run();
  } finally {
    await target.execute(sql`DROP TRIGGER test_slow ON ${sql.identifier(table)}`);
    await target.execute(sql`DROP FUNCTION test_slow()`);
  }
}

test("archivar un proyecto mientras se borra su workspace: sin interbloqueo, los dos terminan", async () => {
  const workspaceId = await newWorkspace("ARC");
  const projectId = await addProject(db, { workspaceId });
  const results = await slowly("projects", async () => {
    const archiving = archiveProject(db, { actor: session(owner), projectId });
    await waitForBackend(db, "PgSleep");
    const deleting = deleteWorkspace(db, { actor: session(owner), workspaceId, confirmKey: "ARC" });
    return Promise.allSettled([archiving, deleting]);
  });
  expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(await db.select().from(organization).where(eq(organization.id, workspaceId))).toEqual([]);
});

for (const [label, pick, key] of [
  ["READ COMMITTED", () => db, "POS"],
  ["REPEATABLE READ por defecto en la sesión", () => repeatable, "PRR"],
] as const) {
  test(`dos carpetas creadas a la vez en un proyecto tienen posiciones distintas (${label})`, async () => {
    const target = pick();
    const workspaceId = await newWorkspace(key, target);
    const projectId = await addProject(target, { workspaceId });
    const results = await slowly(
      "folders",
      async () => {
        const first = createFolder(target, { actor: session(owner), projectId, name: "Una" });
        await waitForBackend(target, "PgSleep");
        const second = createFolder(target, { actor: session(owner), projectId, name: "Otra" });
        return Promise.allSettled([first, second]);
      },
      target,
    );
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    const rows = await target
      .select({ name: folders.name, position: folders.position })
      .from(folders)
      .where(eq(folders.projectId, projectId))
      .orderBy(folders.position);
    expect(rows.map((row) => row.name)).toEqual(["Una", "Otra"]);
    expect(new Set(rows.map((row) => row.position)).size).toBe(2);
  });
}

test("un alta dentro de una transacción REPEATABLE READ se rechaza en vez de repetir posición", async () => {
  const workspaceId = await newWorkspace("NID");
  const projectId = await addProject(db, { workspaceId });
  const attempt = db.transaction(
    (tx) => createFolder(tx as never, { actor: session(owner), projectId, name: "Anidada" }),
    { isolationLevel: "repeatable read" },
  );
  await expect(attempt).rejects.toThrow("READ COMMITTED");
  expect(await db.select().from(folders).where(eq(folders.projectId, projectId))).toEqual([]);
});

// Sin turno, cada UPDATE podría escribir su fila antes de comprobar el índice único y esperar a la
// otra transacción: interbloqueo (40P01) y un error interno. La ventana está entre la escritura de
// la fila y la del índice, y desde SQL no se puede ensanchar; el test fija el resultado con turno.
test("dos tags que se renombran al nombre del otro a la vez: los dos son conflicto, nada cambia", async () => {
  const workspaceId = await newWorkspace("TAG");
  const [a, b] = await db
    .insert(tags)
    .values([
      { workspaceId, name: "alfa" },
      { workspaceId, name: "beta" },
    ])
    .returning({ id: tags.id });
  const results = await slowly("tags", async () => {
    const first = renameTag(db, { actor: session(owner), tagId: a!.id, name: "beta" });
    await waitForBackend(db, "PgSleep");
    const second = renameTag(db, { actor: session(owner), tagId: b!.id, name: "alfa" });
    return Promise.allSettled([first, second]);
  });
  for (const result of results) {
    expect(result.status).toBe("rejected");
    expect((result as PromiseRejectedResult).reason).toBeInstanceOf(Conflict);
  }
  const names = await db
    .select({ name: tags.name })
    .from(tags)
    .where(eq(tags.workspaceId, workspaceId))
    .orderBy(tags.name);
  expect(names.map((row) => row.name)).toEqual(["alfa", "beta"]);
});
