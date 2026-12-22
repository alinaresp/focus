import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addTask } from "../../../test/work";
import { tasks } from "../../db/schema/work";
import { Forbidden } from "../../errors";
import { restoreTask } from "./restore";
import { trashTask } from "./trash";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const state = async (ids: string[]) =>
  Object.fromEntries(
    (
      await db
        .select({
          id: tasks.id,
          deletedAt: tasks.deletedAt,
          columnId: tasks.columnId,
          position: tasks.position,
        })
        .from(tasks)
        .where(inArray(tasks.id, ids))
    ).map((row) => [row.id, row]),
  );

const family = async (title: string) => {
  const { boardId, columns: c } = world.work.boards.tablero;
  const base = { workspaceId: world.workspaces.foc, boardId };
  const parent = await addTask(db, { ...base, columnId: c.active, title });
  const one = await addTask(db, { ...base, columnId: c.active, parentId: parent.id, title: "Una" });
  const two = await addTask(db, { ...base, columnId: c.done, parentId: parent.id, title: "Dos" });
  return { parent, one, two };
};

describe("papelera", () => {
  test("enviar lleva sus subtareas; restaurar las devuelve juntas a su sitio", async () => {
    const { parent, one, two } = await family("Familia");
    const ids = [parent.id, one.id, two.id];
    const before = await state(ids);
    const member = session(world.people.member);
    await expectEmits(db, trashTask, { actor: member, taskId: parent.id }, ["task.trashed"]);
    const trashed = await state(ids);
    for (const id of ids) expect(trashed[id]!.deletedAt).not.toBeNull();
    // Todas con el mismo instante: es lo que las une al restaurar.
    expect(new Set(ids.map((id) => trashed[id]!.deletedAt)).size).toBe(1);
    // Enviarla otra vez no cambia nada.
    const events = await eventState(db);
    await trashTask(db, { actor: member, taskId: parent.id });
    expect(await eventState(db)).toEqual(events);

    await expectEmits(db, restoreTask, { actor: member, taskId: `FOC-${parent.number}` }, [
      "task.restored",
    ]);
    expect(await state(ids)).toEqual(before);
  });

  test("un guest con view la ve pero no la envía ni la restaura (403)", async () => {
    const { texto } = world.work.tasks;
    const guest = session(world.people.guestView);
    await expect(trashTask(db, { actor: guest, taskId: texto.id })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await trashTask(db, { actor: session(world.people.guestEdit), taskId: texto.id });
    await expect(restoreTask(db, { actor: guest, taskId: texto.id })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await restoreTask(db, { actor: session(world.people.guestEdit), taskId: texto.id });
  });
});
