// trash.hidden-everywhere (núcleo): una tarea en la papelera no aparece ni sirve en ningún sitio del
// núcleo que exista; solo la alcanzan su resolución por clave (para `/t/<clave>`, con acceso) y
// restaurar. El test crece con cada cliente y cada listado (TESTING-ADVERSARIAL §4.11); el de la API
// está en packages/api/src/trash-hidden.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { addChecklist } from "../../test/checklists";
import { createTestDb, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import { session } from "../../test/invitations";
import { addBoard, addTask } from "../../test/work";
import { tags, taskTags } from "../db/schema/work";
import { Conflict, NotFound } from "../errors";
import { createChecklist } from "../usecases/checklists/create";
import { addChecklistItem } from "../usecases/checklists/add-item";
import { deleteColumn } from "../usecases/columns/delete";
import { addTag } from "../usecases/tasks/add-tag";
import { createTask } from "../usecases/tasks/create";
import { moveTask } from "../usecases/tasks/move";
import { restoreTask } from "../usecases/tasks/restore";
import { setAssignees } from "../usecases/tasks/set-assignees";
import { transferTask } from "../usecases/tasks/transfer";
import { trashTask } from "../usecases/tasks/trash";
import { updateTask } from "../usecases/tasks/update";
import { tagVisibleTo } from "./tag-visibility";
import { resolveTask } from "./tasks";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("trash.hidden-everywhere (núcleo)", () => {
  test("una tarea en la papelera no se edita, no ancla, no es padre ni hace visible un tag", async () => {
    const member = session(world.people.member);
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const base = { workspaceId: world.workspaces.foc, boardId };
    const gone = await addTask(db, { ...base, columnId: c.active, title: "Tirada" });
    const other = await addTask(db, { ...base, columnId: c.not_started, title: "Viva" });
    const { checklistId } = await addChecklist(db, gone.id, ["Uno"]);
    const [tag] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: "Solo en la papelera" })
      .returning({ id: tags.id, workspaceId: tags.workspaceId });
    await db
      .insert(taskTags)
      .values({ taskId: gone.id, tagId: tag!.id, workspaceId: world.workspaces.foc });
    // Un guest con acceso a la tarea ve el tag mientras está viva.
    const guest = session(world.people.guestView);
    expect(await db.transaction((tx) => tagVisibleTo(tx, guest, tag!))).toBe(true);

    await trashTask(db, { actor: member, taskId: gone.id });

    const writes = [
      () => updateTask(db, { actor: member, taskId: gone.id, changes: { title: "Otra" } }),
      () => setAssignees(db, { actor: member, taskId: gone.id, userIds: [] }),
      () => addTag(db, { actor: member, taskId: gone.id, tagId: tag!.id }),
      () => createChecklist(db, { actor: member, taskId: gone.id, name: "Nueva" }),
      () => addChecklistItem(db, { actor: member, taskId: gone.id, checklistId, text: "Dos" }),
      () => moveTask(db, { actor: member, taskId: gone.id, columnId: c.done }),
      () =>
        transferTask(db, {
          actor: member,
          taskId: gone.id,
          boardId: world.work.boards.tablero.boardId,
        }),
      () => createTask(db, { actor: member, boardId, parentId: gone.id, title: "Hija" }),
    ];
    for (const write of writes) await expect(write()).rejects.toBeInstanceOf(Conflict);
    // Ni de ancla para soltar otra tarjeta tras ella.
    await expect(
      moveTask(db, { actor: member, taskId: other.id, columnId: c.active, afterTaskId: gone.id }),
    ).rejects.toBeInstanceOf(NotFound);
    // Ni hace visible su tag a quien no es miembro.
    expect(await db.transaction((tx) => tagVisibleTo(tx, guest, tag!))).toBe(false);
    // Su columna cuenta como vacía: se borra sin destino y la tarea queda sin columna.
    await deleteColumn(db, { actor: session(world.people.owner), columnId: c.active });

    // Lo que sí la alcanza: resolverla por clave (para /t/<clave>) y restaurarla.
    const found = await db.transaction((tx) => resolveTask(tx, `FOC-${gone.number}`));
    expect(found.trashed).toBe(true);
    await restoreTask(db, { actor: member, taskId: `FOC-${gone.number}` });
    expect(await db.transaction((tx) => tagVisibleTo(tx, guest, tag!))).toBe(true);
    const [back] = await db.select().from(taskTags).where(eq(taskTags.taskId, gone.id));
    expect(back?.tagId).toBe(tag!.id);
  });
});
