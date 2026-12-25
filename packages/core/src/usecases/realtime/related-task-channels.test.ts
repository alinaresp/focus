// realtime.relatedTaskChannels: el padre y las subtareas a los que alcanza un evento (TRD §8).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import type { StoredEvent } from "../../events/outbox";
import { filterRecipients } from "./filter-recipients";
import { relatedTaskChannels } from "./related-task-channels";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const eventOf = (type: string, taskId: string | null): StoredEvent =>
  ({
    id: "0190a000-0000-7000-8000-0000000000e2",
    seq: 9,
    createdAt: "2026-12-22T10:00:00.000000Z",
    type,
    workspaceId: world.workspaces.foc,
    projectId: world.resources.project,
    boardId: world.work.boards.tablero.boardId,
    taskId,
    actorId: world.people.owner,
    actorClient: "web",
    clientLabel: null,
    payload: { title: "Secreto del padre", subtasks: 1 },
  }) as StoredEvent;

test("al enviar, restaurar o transferir una tarea, los canales de sus subtareas", async () => {
  const { portada, boceto, texto } = world.work.tasks;
  for (const type of ["task.trashed", "task.restored", "task.transferred"]) {
    expect(await relatedTaskChannels(db, { event: eventOf(type, portada.id) })).toEqual([
      `task:${boceto.id}`,
    ]);
    expect(await relatedTaskChannels(db, { event: eventOf(type, texto.id) })).toEqual([]);
  }
  // Lo que solo cambia al padre no las alcanza.
  expect(await relatedTaskChannels(db, { event: eventOf("task.updated", portada.id) })).toEqual([]);
  expect(await relatedTaskChannels(db, { event: eventOf("board.renamed", null) })).toEqual([]);
  // Cualquier cambio de una subtarea alcanza a su padre, que la muestra.
  for (const type of ["task.created", "task.updated", "task.trashed"]) {
    expect(await relatedTaskChannels(db, { event: eventOf(type, boceto.id) })).toEqual([
      `task:${portada.id}`,
    ]);
  }
});

test("ws.focus-private-to-owner: un foco terminado avisa a su tarea, y ningún otro ni a su padre", async () => {
  const { portada, boceto } = world.work.tasks;
  for (const { id } of [portada, boceto]) {
    expect(await relatedTaskChannels(db, { event: eventOf("pomodoro.completed", id) })).toEqual([
      `task:${id}`,
    ]);
    for (const type of ["pomodoro.started", "pomodoro.paused", "pomodoro.abandoned"]) {
      expect(await relatedTaskChannels(db, { event: eventOf(type, id) })).toEqual([]);
    }
  }
  expect(await relatedTaskChannels(db, { event: eventOf("pomodoro.completed", null) })).toEqual([]);
});

test("quien lee la subtarea recibe el aviso sin nada del padre; quien no, pierde el canal", async () => {
  const { portada, boceto } = world.work.tasks;
  const at = (event: StoredEvent, channel: string) =>
    filterRecipients(db, {
      event,
      channel,
      userIds: [world.people.guestComment, world.people.member, world.people.outsider],
    });
  const outcomes = await at(eventOf("task.trashed", portada.id), `task:${boceto.id}`);
  const notice = {
    kind: "event" as const,
    event: {
      id: "0190a000-0000-7000-8000-0000000000e2",
      seq: 9,
      createdAt: "2026-12-22T10:00:00.000000Z",
      type: "task.parent_changed",
      taskId: boceto.id,
    },
  };
  expect(outcomes.get(world.people.guestComment)).toEqual(notice);
  expect(outcomes.get(world.people.member)).toEqual(notice);
  expect(outcomes.get(world.people.outsider)).toEqual({ kind: "lost" });
  // Ni otro tipo de evento, ni el canal de una tarea que no es subtarea suya.
  for (const [event, channel] of [
    [eventOf("task.updated", portada.id), `task:${boceto.id}`],
    [eventOf("task.trashed", portada.id), `task:${world.work.tasks.texto.id}`],
    [eventOf("task.updated", boceto.id), `task:${world.work.tasks.texto.id}`],
  ] as const) {
    expect((await at(event, channel)).get(world.people.member)).toEqual({ kind: "skip" });
  }
});

test("quien lee el padre, también por un grant solo suyo, sabe que cambió una subtarea", async () => {
  const { portada, boceto } = world.work.tasks;
  const outcomes = await filterRecipients(db, {
    event: eventOf("task.updated", boceto.id),
    channel: `task:${portada.id}`,
    userIds: [world.people.guestComment, world.people.member, world.people.outsider],
  });
  const notice = {
    kind: "event" as const,
    event: {
      id: "0190a000-0000-7000-8000-0000000000e2",
      seq: 9,
      createdAt: "2026-12-22T10:00:00.000000Z",
      type: "task.subtask_changed",
      taskId: portada.id,
    },
  };
  expect(outcomes.get(world.people.guestComment)).toEqual(notice);
  expect(outcomes.get(world.people.member)).toEqual(notice);
  expect(outcomes.get(world.people.outsider)).toEqual({ kind: "lost" });
});
