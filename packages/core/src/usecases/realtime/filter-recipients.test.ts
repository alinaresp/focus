// realtime.filterRecipients: a quién de los suscritos llega un evento y en qué forma (TRD §8).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import type { StoredEvent } from "../../events/outbox";
import { eventChannels } from "../../realtime/channels";
import type { Outcome } from "../../realtime/outcomes";
import { filterRecipients } from "./filter-recipients";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const envelope = {
  id: "0190a000-0000-7000-8000-0000000000e1",
  seq: 7,
  createdAt: "2026-12-21T10:00:00.000000Z",
  projectId: null,
  boardId: null,
  taskId: null,
  actorClient: "web",
  clientLabel: null,
};
const inFoc = (event: Pick<StoredEvent, "type" | "payload">): StoredEvent =>
  ({
    ...envelope,
    ...event,
    workspaceId: world.workspaces.foc,
    actorId: world.people.owner,
  }) as StoredEvent;

const kinds = (outcomes: Map<string, { kind: string }>) =>
  Object.fromEntries(
    Object.entries(world.people).flatMap(([name, id]) => {
      const outcome = outcomes.get(id);
      return outcome === undefined ? [] : [[name, outcome.kind]];
    }),
  );

describe("canal del workspace", () => {
  test("llega a quien puede suscribirse; quien ya no puede pierde el canal", async () => {
    const event = inFoc({
      type: "member.joined",
      payload: { userId: world.people.member, role: "member" },
    });
    const outcomes = await filterRecipients(db, {
      event,
      channel: `ws:${world.workspaces.foc}`,
      userIds: Object.values(world.people),
    });
    expect(kinds(outcomes)).toEqual({
      owner: "event",
      admin: "event",
      member: "event",
      guestView: "lost",
      guestComment: "lost",
      guestEdit: "lost",
      outsider: "lost",
    });
    const sent = outcomes.get(world.people.member);
    expect(sent?.kind === "event" ? sent.event : null).toMatchObject({
      id: envelope.id,
      seq: 7,
      type: "member.joined",
      payload: { userId: world.people.member },
    });
  });

  test("invitaciones, grants y cambios de rol solo para quien gestiona personas (DP-06)", async () => {
    const events: Pick<StoredEvent, "type" | "payload">[] = [
      {
        type: "invitation.created",
        payload: {
          invitationId: world.invitations.outsiderToFoc,
          role: "member",
          grant: null,
          replacedIds: [],
        },
      },
      { type: "invitation.canceled", payload: { invitationId: world.invitations.outsiderToFoc } },
      {
        type: "grant.created",
        payload: {
          userId: world.people.guestEdit,
          resourceType: "project",
          resourceId: world.resources.project,
          level: "edit",
        },
      },
      {
        type: "grant.revoked",
        payload: {
          userId: world.people.guestEdit,
          resourceType: "project",
          resourceId: world.resources.project,
        },
      },
      {
        type: "member.role_changed",
        payload: { userId: world.people.member, from: "admin", to: "member" },
      },
      {
        type: "workspace.ownership_transferred",
        payload: { fromUserId: world.people.owner, toUserId: world.people.admin },
      },
    ];
    for (const event of events) {
      const outcomes = await filterRecipients(db, {
        event: inFoc(event),
        channel: `ws:${world.workspaces.foc}`,
        userIds: [world.people.owner, world.people.admin, world.people.member],
      });
      const own = event.type === "member.role_changed";
      expect(kinds(outcomes)).toEqual({
        owner: "event",
        admin: "event",
        member: own ? "event" : "skip",
      });
      if (!own) continue;
      // La cuenta que deja de gestionar solo sabe que su rol cambió; otra como ella, ni eso.
      expect(outcomes.get(world.people.member)).toEqual({
        kind: "event",
        event: {
          id: envelope.id,
          seq: 7,
          createdAt: expect.any(String),
          type: "member.own_role_changed",
        },
      });
      const others = await filterRecipients(db, {
        event: inFoc({
          type: "member.role_changed",
          payload: { userId: world.people.admin, from: "member", to: "admin" },
        }),
        channel: `ws:${world.workspaces.foc}`,
        userIds: [world.people.member],
      });
      expect(kinds(others)).toEqual({ member: "skip" });
    }
  });

  test("altas y bajas llegan a todos, pero el rol de otra persona solo a quien gestiona", async () => {
    for (const type of ["member.joined", "member.removed"] as const) {
      const outcomes = await filterRecipients(db, {
        event: inFoc({ type, payload: { userId: world.people.admin, role: "admin" } }),
        channel: `ws:${world.workspaces.foc}`,
        userIds: [world.people.owner, world.people.member],
      });
      const payloadOf = (id: string) => {
        const outcome = outcomes.get(id);
        return outcome?.kind === "event" ? outcome.event["payload"] : undefined;
      };
      expect(payloadOf(world.people.owner)).toEqual({ userId: world.people.admin, role: "admin" });
      expect(payloadOf(world.people.member)).toEqual({ userId: world.people.admin });
    }
  });

  test("un evento de otro workspace no pasa por este canal", async () => {
    const event = {
      ...inFoc({ type: "workspace.renamed", payload: { name: "Otro nombre" } }),
      workspaceId: world.workspaces.otr,
    } as StoredEvent;
    const outcomes = await filterRecipients(db, {
      event,
      channel: `ws:${world.workspaces.foc}`,
      userIds: [world.people.owner],
    });
    expect(kinds(outcomes)).toEqual({ owner: "skip" });
  });
});

describe("canales de proyecto, tablero y tarea", () => {
  const taskEvent = (
    task: { id: string },
    place: { projectId: string; boardId: string },
    event: Pick<StoredEvent, "type" | "payload">,
  ): StoredEvent => ({ ...inFoc(event), ...place, taskId: task.id }) as StoredEvent;
  const tablero = () => ({
    projectId: world.resources.project,
    boardId: world.work.boards.tablero.boardId,
  });
  const interno = () => ({
    projectId: world.spare.focProject,
    boardId: world.work.boards.interno.boardId,
  });
  const renamed = {
    type: "task.updated",
    payload: { title: "Nueva", changes: { title: "Nueva" } },
  } as const;
  const at = async (event: StoredEvent, channel: string) =>
    filterRecipients(db, { event, channel, userIds: Object.values(world.people) });
  const sentTo = (outcomes: Awaited<ReturnType<typeof at>>, person: string) => {
    const outcome = outcomes.get(world.people[person as keyof World["people"]]);
    return outcome?.kind === "event" ? outcome.event : undefined;
  };

  test("cada canal del evento llega a quien lee ese canal; los demás lo pierden", async () => {
    const { portada } = world.work.tasks;
    const event = taskEvent(portada, tablero(), renamed);
    const team = { owner: "event", admin: "event", member: "event" };
    for (const channel of [`project:${event.projectId}`, `board:${event.boardId}`]) {
      expect(kinds(await at(event, channel))).toEqual({
        ...team,
        guestView: "event",
        guestEdit: "event",
        guestComment: "lost",
        outsider: "lost",
      });
    }
    const onTask = await at(event, `task:${portada.id}`);
    expect(kinds(onTask)).toEqual({
      ...team,
      guestView: "event",
      guestEdit: "event",
      guestComment: "event",
      outsider: "lost",
    });
    // Con grant solo de la tarea no se aprende en qué proyecto ni tablero vive (D56).
    expect(sentTo(onTask, "guestComment")).toMatchObject({
      taskId: portada.id,
      projectId: null,
      boardId: null,
    });
    expect(sentTo(onTask, "guestView")).toMatchObject(tablero());
    // Por un canal que no lo contiene, a nadie.
    const other = await at(event, `board:${world.work.boards.campana.boardId}`);
    expect(new Set(Object.values(kinds(other)))).toEqual(new Set(["skip"]));
  });

  test("un evento de una tarea que hoy está en otro proyecto no llega al guest del de entonces", async () => {
    // Ocurrió en «Tablero», pero hoy «Nómina» vive en «Interno»: sigue en el canal, sin el evento.
    const event = taskEvent(world.work.tasks.nomina, tablero(), renamed);
    const outcomes = await at(event, `board:${event.boardId}`);
    expect(kinds(outcomes)).toMatchObject({ member: "event", guestView: "skip" });
  });

  test("realtime.transfer-reaches-both-boards: el origen recibe task.left si ya no puede leerla", async () => {
    const { nomina } = world.work.tasks;
    const to = interno();
    const event = taskEvent(nomina, to, {
      type: "task.transferred",
      payload: {
        title: "Nómina",
        fromProjectId: tablero().projectId,
        fromBoardId: tablero().boardId,
        columnId: world.work.boards.interno.columns.not_started,
        position: "a0",
        subtasks: 0,
      },
    });
    for (const channel of [`project:${tablero().projectId}`, `board:${tablero().boardId}`]) {
      const outcomes = await at(event, channel);
      expect(sentTo(outcomes, "member")).toMatchObject({ type: "task.transferred", ...to });
      // Ni el título ni nada del destino.
      expect(sentTo(outcomes, "guestView")).toEqual({
        id: envelope.id,
        seq: envelope.seq,
        createdAt: envelope.createdAt,
        type: "task.left",
        taskId: nomina.id,
        boardId: tablero().boardId,
      });
    }
    for (const channel of [`project:${to.projectId}`, `board:${to.boardId}`]) {
      expect(kinds(await at(event, channel))).toMatchObject({ member: "event", guestView: "lost" });
    }
  });

  test("la que volvió a salir del proyecto: el tablero de origen la quita; el proyecto espera a su evento", async () => {
    // «Tablero» → «Campaña» (mismo proyecto), cuando «Nómina» ya está en «Interno».
    const { nomina } = world.work.tasks;
    const campana = { ...tablero(), boardId: world.work.boards.campana.boardId };
    const event = taskEvent(nomina, campana, {
      type: "task.transferred",
      payload: {
        title: "Nómina",
        fromProjectId: tablero().projectId,
        fromBoardId: tablero().boardId,
        columnId: world.work.boards.campana.columns.not_started,
        position: "a0",
        subtasks: 0,
      },
    });
    expect(sentTo(await at(event, `board:${tablero().boardId}`), "guestView")?.type).toBe(
      "task.left",
    );
    for (const channel of [`board:${campana.boardId}`, `project:${campana.projectId}`]) {
      expect(kinds(await at(event, channel))).toMatchObject({ member: "event", guestView: "skip" });
    }
  });

  test("con grant de tarea, ni el origen de una transferencia ni un padre que no puede leer", async () => {
    const { portada, boceto } = world.work.tasks;
    const moved = taskEvent(portada, tablero(), {
      type: "task.transferred",
      payload: {
        title: "Portada",
        fromProjectId: world.spare.focProject,
        fromBoardId: world.work.boards.interno.boardId,
        columnId: world.work.boards.tablero.columns.not_started,
        position: "a0",
        subtasks: 1,
      },
    });
    const outcomes = await at(moved, `task:${portada.id}`);
    for (const person of ["guestComment", "guestView"]) {
      const payload = sentTo(outcomes, person)?.["payload"];
      expect(payload).toMatchObject({ title: "Portada", subtasks: 1 });
      expect(payload).not.toHaveProperty("fromProjectId");
      expect(payload).not.toHaveProperty("fromBoardId");
    }
    expect(sentTo(outcomes, "member")?.["payload"]).toHaveProperty("fromBoardId");

    const created = (task: { id: string }, parentId: string) =>
      taskEvent(task, tablero(), {
        type: "task.created",
        payload: {
          key: "FOC-9",
          number: 9,
          title: "Hija",
          columnId: world.work.boards.tablero.columns.not_started,
          parentId,
          position: "a0",
        },
      });
    const readable = await at(created(boceto, portada.id), `task:${boceto.id}`);
    expect(sentTo(readable, "guestComment")?.["payload"]).toMatchObject({ parentId: portada.id });
    const hidden = created(portada, world.work.tasks.nomina.id);
    expect(
      sentTo(await at(hidden, `task:${portada.id}`), "guestComment")?.["payload"],
    ).toMatchObject({ parentId: null });
  });

  test("al borrarse un tablero, su canal se pierde y el del proyecto recibe el aviso", async () => {
    const event = {
      ...inFoc({ type: "board.deleted", payload: {} }),
      projectId: world.resources.project,
      boardId: "0190a000-0000-7000-8000-00000000dead",
    } as StoredEvent;
    expect(kinds(await at(event, `board:${event.boardId}`))).toMatchObject({ owner: "lost" });
    expect(kinds(await at(event, `project:${event.projectId}`))).toMatchObject({
      owner: "event",
      guestView: "event",
    });
  });
});

describe("canal de la cuenta", () => {
  const deleted = (memberIds: string[]): StoredEvent =>
    ({
      ...envelope,
      workspaceId: null,
      actorId: world.people.owner,
      type: "workspace.deleted",
      payload: { workspaceId: world.workspaces.foc, key: "FOC", memberIds },
    }) as StoredEvent;

  test("workspace.deleted llega a cada exmiembro, sin la lista de miembros", async () => {
    const memberIds = [world.people.owner, world.people.member];
    const outcomes = await filterRecipients(db, {
      event: deleted(memberIds),
      channel: `user:${world.people.member}`,
      userIds: [world.people.member],
    });
    const sent = outcomes.get(world.people.member);
    expect(sent?.kind === "event" ? sent.event : null).toEqual({
      id: envelope.id,
      seq: 7,
      createdAt: envelope.createdAt,
      type: "workspace.deleted",
      workspaceId: world.workspaces.foc,
      key: "FOC",
    });
    expect(JSON.stringify(sent)).not.toContain(world.people.owner);
  });

  test("ni a quien no era miembro ni por el canal de otra cuenta", async () => {
    const outcomes = await filterRecipients(db, {
      event: deleted([world.people.owner]),
      channel: `user:${world.people.member}`,
      userIds: [world.people.member, world.people.outsider],
    });
    expect(kinds(outcomes)).toEqual({ member: "skip", outsider: "lost" });
  });
});

describe("ws.focus-private-to-owner", () => {
  const focus = (type: string, taskId = world.work.tasks.portada.id): StoredEvent =>
    ({
      ...envelope,
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
      boardId: world.work.boards.tablero.boardId,
      taskId,
      actorId: world.people.member,
      actorClient: "web",
      type,
      payload: {
        sessionId: crypto.randomUUID(),
        kind: "focus",
        plannedMinutes: 25,
        cycleIndex: 1,
        elapsedMs: 1_500_000,
        task: { key: "FOC-1", title: "Portada" },
      },
    }) as StoredEvent;
  const TYPES = ["started", "paused", "resumed", "completed", "abandoned"].map(
    (what) => `pomodoro.${what}`,
  );
  const people = () => Object.values(world.people);

  test("un evento de foco solo pasa por el canal de su cuenta", () => {
    for (const type of TYPES) {
      expect(eventChannels(focus(type))).toEqual([`user:${world.people.member}`]);
    }
  });

  test("por los demás canales no llega a nadie, tampoco a quien administra ni a su dueño", async () => {
    const { workspaces, resources, work } = world;
    for (const type of TYPES) {
      const event = focus(type);
      for (const channel of [
        `ws:${workspaces.foc}`,
        `project:${resources.project}`,
        `board:${work.boards.tablero.boardId}`,
        `task:${work.tasks.texto.id}`,
      ]) {
        const outcomes = await filterRecipients(db, { event, channel, userIds: people() });
        expect([...outcomes.values()].filter((outcome) => outcome.kind === "event")).toEqual([]);
      }
    }
  });

  test("quien lee la tarea solo sabe que cambió su tiempo dedicado, y solo al terminar", async () => {
    const channel = `task:${world.work.tasks.portada.id}`;
    const { owner, guestComment, outsider } = world.people;
    for (const type of TYPES) {
      const event = focus(type);
      const outcomes = await filterRecipients(db, { event, channel, userIds: people() });
      const notice = {
        kind: "event",
        event: {
          id: event.id,
          seq: event.seq,
          createdAt: event.createdAt,
          type: "task.time_changed",
          taskId: world.work.tasks.portada.id,
        },
      };
      const expected = type === "pomodoro.completed" ? notice : { kind: "skip" };
      expect(outcomes.get(owner)).toEqual(expected as Outcome);
      expect(outcomes.get(guestComment)).toEqual(expected as Outcome);
      expect(outcomes.get(outsider)?.kind).not.toBe("event");
    }
    // La de una subtarea no se cuenta en su padre.
    const child = focus("pomodoro.completed", world.work.tasks.boceto.id);
    const above = await filterRecipients(db, { event: child, channel, userIds: [owner] });
    expect(above.get(owner)).toEqual({ kind: "skip" });
  });
});

describe("adv.pomodoro.stats-hide-lost-access: eventos de foco por el canal de la cuenta", () => {
  const focus = (userId: string, taskId: string | null): StoredEvent =>
    ({
      ...envelope,
      workspaceId: taskId === null ? null : world.workspaces.foc,
      projectId: taskId === null ? null : world.resources.project,
      boardId: taskId === null ? null : world.work.boards.tablero.boardId,
      taskId,
      actorId: userId,
      actorClient: "system",
      type: "pomodoro.completed",
      payload: {
        sessionId: envelope.id,
        kind: "focus",
        plannedMinutes: 25,
        cycleIndex: 1,
        elapsedMs: 1_500_000,
        task: taskId === null ? null : { key: "FOC-1", title: "Portada" },
      },
    }) as StoredEvent;
  const own = async (userId: string, event: StoredEvent) => {
    const outcomes = await filterRecipients(db, {
      event,
      channel: `user:${userId}`,
      userIds: [userId],
    });
    const outcome = outcomes.get(userId);
    return outcome?.kind === "event" ? outcome.event : outcome?.kind;
  };

  test("a su cuenta, con la tarea si puede leerla; a otra, nada", async () => {
    const { guestView, member } = world.people;
    const event = focus(guestView, world.work.tasks.portada.id);
    expect(eventChannels(event)).toContain(`user:${guestView}`);
    expect(await own(guestView, event)).toMatchObject({
      taskId: world.work.tasks.portada.id,
      projectId: null,
      boardId: null,
      payload: { task: { key: "FOC-1", title: "Portada" } },
    });
    expect(await own(member, event)).toBe("skip");
    expect(await own(member, focus(member, null))).toMatchObject({ payload: { task: null } });
  });

  test("sin acceso a la tarea, solo el temporizador", async () => {
    // «nómina» está en el proyecto que el guest no ve; quien está fuera no ve ninguna.
    const cases = [
      [world.people.guestView, world.work.tasks.nomina.id],
      [world.people.outsider, world.work.tasks.portada.id],
    ] as const;
    for (const [userId, taskId] of cases) {
      const sent = await own(userId, focus(userId, taskId));
      expect(sent).toMatchObject({
        type: "pomodoro.completed",
        workspaceId: null,
        taskId: null,
        payload: { elapsedMs: 1_500_000, task: { visible: false } },
      });
      const text = JSON.stringify(sent);
      for (const hidden of ["FOC-1", "Portada", taskId, world.workspaces.foc]) {
        expect(text).not.toContain(hidden);
      }
    }
  });
});
