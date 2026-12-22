import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session } from "../../../test/invitations";
import { grants } from "../../db/schema/grants";
import { taskAssignees } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { setAssignees } from "./set-assignees";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const assignees = async (taskId: string) =>
  (
    await db
      .select({ userId: taskAssignees.userId })
      .from(taskAssignees)
      .where(eq(taskAssignees.taskId, taskId))
  )
    .map((row) => row.userId)
    .sort();
const set = (taskId: string, userIds: string[], by = world.people.member) =>
  setAssignees(db, { actor: session(by), taskId, userIds });

describe("asignados", () => {
  test("se asigna a quien ve la tarea, también a guests con grant que la cubre", async () => {
    const { portada, boceto } = world.work.tasks;
    const people = [world.people.admin, world.people.guestView, world.people.guestEdit];
    await expectEmits(
      db,
      setAssignees,
      { actor: session(world.people.member), taskId: portada.id, userIds: people },
      ["task.assignees_changed"],
    );
    expect(await assignees(portada.id)).toEqual([...people].sort());
    // El grant de tarea de guestComment cubre sus subtareas.
    await set(boceto.id, [world.people.guestComment]);
    expect(await assignees(boceto.id)).toEqual([world.people.guestComment]);
  });

  test("fijar la lista quita a quien sobra y repetirla no emite", async () => {
    const { portada } = world.work.tasks;
    await set(portada.id, [world.people.admin, world.people.admin.toUpperCase()]);
    expect(await assignees(portada.id)).toEqual([world.people.admin]);
    const before = await eventState(db);
    await set(portada.id, [world.people.admin]);
    expect(await eventState(db)).toEqual(before);
    await set(portada.id, []);
    expect(await assignees(portada.id)).toEqual([]);
  });

  test("idor.set-assignees-non-member: sin acceso a la tarea es como un id inventado (404)", async () => {
    const { nomina, texto } = world.work.tasks;
    const stranger = await newAccount(db);
    const cases: [string, string][] = [
      [texto.id, world.people.outsider], // de otro workspace
      [texto.id, stranger.id], // cuenta sin workspace
      [nomina.id, world.people.guestEdit], // guest cuyo grant no cubre «Interno»
      [texto.id, world.people.guestComment], // grant de otra tarea
      [texto.id, crypto.randomUUID()],
      [texto.id, "no-es-un-uuid"],
    ];
    for (const [taskId, userId] of cases) {
      const before = await eventState(db);
      await expect(
        set(taskId, [world.people.member, userId], world.people.owner),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await assignees(taskId)).toEqual([]);
      expect(await eventState(db)).toEqual(before);
    }
  });

  test("quien perdió el acceso no sigue en la lista pedida, pero se le puede quitar", async () => {
    const taskId = world.work.tasks.anuncio.id;
    await set(taskId, [world.people.guestEdit, world.people.member]);
    await db.delete(grants).where(eq(grants.userId, world.people.guestEdit));
    await expect(
      set(taskId, [world.people.guestEdit, world.people.member, world.people.admin]),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await assignees(taskId)).toEqual([world.people.guestEdit, world.people.member].sort());
    await set(taskId, [world.people.member]);
    expect(await assignees(taskId)).toEqual([world.people.member]);
  });

  test("añadir y quitar parte de la lista del momento: no deshace lo que otro acaba de asignar", async () => {
    const taskId = world.work.tasks.texto.id;
    const { owner, admin, member, outsider } = world.people;
    const edit = (add: string[], remove: string[], by = member) =>
      setAssignees(db, { actor: session(by), taskId, add, remove });
    await edit([owner], []);
    await edit([admin], [], owner);
    await edit([member], [owner]);
    expect(await assignees(taskId)).toEqual([admin, member].sort());
    // Repetirlo, o quitar a quien no está, no cambia ni emite nada.
    const before = await eventState(db);
    await edit([member], [owner, outsider]);
    expect(await eventState(db)).toEqual(before);
    // Lo que se añade se comprueba igual que en la lista entera (idor.set-assignees-non-member).
    for (const id of [outsider, crypto.randomUUID(), "no-es-un-uuid"]) {
      await expect(edit([id], [])).rejects.toBeInstanceOf(NotFound);
    }
    expect(await assignees(taskId)).toEqual([admin, member].sort());
    await expect(
      edit(
        Array.from({ length: 19 }, () => crypto.randomUUID()),
        [],
      ),
    ).rejects.toBeInstanceOf(Invalid);
    await edit([], [admin, member]);
  });

  test("quien no puede editar la tarea no asigna; más de 20, Invalid", async () => {
    await expect(
      set(world.work.tasks.portada.id, [world.people.member], world.people.guestView),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      set(
        world.work.tasks.portada.id,
        Array.from({ length: 21 }, () => crypto.randomUUID()),
      ),
    ).rejects.toBeInstanceOf(Invalid);
  });
});
