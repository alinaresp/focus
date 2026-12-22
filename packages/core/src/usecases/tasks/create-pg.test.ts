// race.concurrent-create-numbers-unique (Postgres real): 50 altas en paralelo en una misma columna
// reciben números únicos y consecutivos, y posiciones distintas en el orden de su número.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb } from "../../../test/pg";
import { addBoard, addProject } from "../../../test/work";
import { member, organization, user } from "../../db/schema/auth";
import { tasks } from "../../db/schema/work";
import { createTask } from "./create";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let owner: string;
let workspaceId: string;
beforeAll(async () => {
  db = await createPgTestDb({ max: 12 });
  const [row] = await db
    .insert(user)
    .values({ name: "jefa", email: "jefa@foco.test", handle: "jefa", emailVerified: true })
    .returning({ id: user.id });
  owner = row!.id;
  workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Altas", slug: "altas", key: "ALT" })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner, role: "owner" });
    return ws!.id;
  });
});
afterAll(async () => {
  await db.close();
});

test("50 altas a la vez: números 1..50 sin repetir y posiciones en el orden de su número", async () => {
  const projectId = await addProject(db, { workspaceId });
  const { boardId, columns } = await addBoard(db, { workspaceId, projectId });
  const results = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      createTask(db, {
        actor: session(owner),
        boardId,
        columnId: columns.not_started,
        title: `Tarea ${i}`,
      }),
    ),
  );
  expect(results.map((r) => r.number).sort((a, b) => a - b)).toEqual(
    Array.from({ length: 50 }, (_, i) => i + 1),
  );
  expect(new Set(results.map((r) => r.key)).size).toBe(50);
  const rows = await db
    .select({ number: tasks.number, position: tasks.position })
    .from(tasks)
    .where(eq(tasks.boardId, boardId))
    .orderBy(tasks.position);
  expect(new Set(rows.map((r) => r.position)).size).toBe(50);
  expect(rows.map((r) => r.number)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  const [counter] = await db
    .select({ next: organization.nextTaskNumber })
    .from(organization)
    .where(eq(organization.id, workspaceId));
  expect(counter?.next).toBe(51);
});
