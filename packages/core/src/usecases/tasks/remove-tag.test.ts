import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { tags, taskTags } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { addTag } from "./add-tag";
import { removeTag } from "./remove-tag";

let db: TestDb;
let world: World;
let urgente: string;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  const [row] = await db
    .insert(tags)
    .values({ workspaceId: world.workspaces.foc, name: "Urgente" })
    .returning({ id: tags.id });
  urgente = row!.id;
});
afterAll(() => db.close());

describe("quitar tag", () => {
  test("lo quita quien edita la tarea; quitar uno que no tiene no emite", async () => {
    const taskId = world.work.tasks.portada.id;
    const actor = session(world.people.member);
    await addTag(db, { actor, taskId, tagId: urgente });
    await expectEmits(db, removeTag, { actor, taskId, tagId: urgente }, ["task.tag_removed"]);
    expect(await db.select().from(taskTags).where(eq(taskTags.taskId, taskId))).toEqual([]);
    const before = await eventState(db);
    await removeTag(db, { actor, taskId, tagId: urgente });
    expect(await eventState(db)).toEqual(before);
  });

  test("una tarea de otro workspace no existe", async () => {
    await expect(
      removeTag(db, {
        actor: session(world.people.owner),
        taskId: world.work.tasks.factura.id,
        tagId: urgente,
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
