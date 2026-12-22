// Borrar una carpeta mientras otra transacción crea un tablero dentro (Postgres real, TRD D29): el
// borrado espera al alta y responde «no está vacía», en vez de dejar al alta con un error interno
// de clave foránea.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { addFolder, addProject } from "../../../test/work";
import { member, organization, user } from "../../db/schema/auth";
import { boards, folders } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { createBoard } from "../boards/create";
import { deleteFolder } from "./delete";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let owner: string;
let projectId: string;
beforeAll(async () => {
  db = await createPgTestDb();
  const [row] = await db
    .insert(user)
    .values({ name: "jefa", email: "jefa@foco.test", handle: "jefa", emailVerified: true })
    .returning({ id: user.id });
  owner = row!.id;
  const workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Carpetas", slug: "carpetas", key: "CAR" })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner, role: "owner" });
    return ws!.id;
  });
  projectId = await addProject(db, { workspaceId });
});
afterAll(async () => {
  await db.close();
});

test("crear un tablero en la carpeta mientras se borra: el tablero queda y la carpeta también", async () => {
  const folderId = await addFolder(db, { projectId, name: "Disputada" });
  await db.execute(sql`CREATE FUNCTION test_slow_board() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_board BEFORE INSERT ON boards
    FOR EACH ROW EXECUTE FUNCTION test_slow_board()`);
  let results: PromiseSettledResult<unknown>[];
  try {
    const creating = createBoard(db, {
      actor: session(owner),
      projectId,
      folderId,
      name: "Dentro",
    });
    await waitForBackend(db, "PgSleep");
    const deleting = deleteFolder(db, { actor: session(owner), folderId });
    results = await Promise.allSettled([creating, deleting]);
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_board ON boards`);
    await db.execute(sql`DROP FUNCTION test_slow_board()`);
  }
  expect(results[0]!.status).toBe("fulfilled");
  expect(results[1]!.status).toBe("rejected");
  expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(Conflict);
  expect(await db.select().from(folders).where(eq(folders.id, folderId))).toHaveLength(1);
  expect(await db.select().from(boards).where(eq(boards.folderId, folderId))).toHaveLength(1);
});
