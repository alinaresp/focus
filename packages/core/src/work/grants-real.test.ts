// Grants de proyecto y de tarea sobre los casos de uso reales de F1 (PRD §5.3–5.4, F1-T08). Lo que
// can.test.ts prueba con recursos sueltos, aquí pasa por crear, editar, mover, transferir, enviar
// a la papelera, checklists y columnas. Los listados (F1-T09) y el router tRPC (F1-T10) amplían
// los escalation.* de este archivo.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { eventState } from "../../test/events";
import { createWorld, type World } from "../../test/fixtures/world";
import { newAccount, session } from "../../test/invitations";
import { addTask } from "../../test/work";
import { type Actor, ACTIONS, can } from "../auth/can";
import { member } from "../db/schema/auth";
import { grants } from "../db/schema/grants";
import { tasks } from "../db/schema/work";
import { Forbidden, NotFound } from "../errors";
import { createChecklist } from "../usecases/checklists/create";
import { createColumn } from "../usecases/columns/create";
import { renameProject } from "../usecases/projects/rename";
import { createTask } from "../usecases/tasks/create";
import { moveTask } from "../usecases/tasks/move";
import { restoreTask } from "../usecases/tasks/restore";
import { setAssignees } from "../usecases/tasks/set-assignees";
import { transferTask } from "../usecases/tasks/transfer";
import { trashTask } from "../usecases/tasks/trash";
import { updateTask } from "../usecases/tasks/update";
import { resolveTask } from "./tasks";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

type Level = "view" | "comment" | "edit";
type Grant = ["project" | "task", string, Level];

/** Una guest nueva en FOC con los grants dados. */
async function guestWith(...list: Grant[]): Promise<Actor> {
  const account = await newAccount(db, "guest");
  await db
    .insert(member)
    .values({ organizationId: world.workspaces.foc, userId: account.id, role: "guest" });
  for (const [resourceType, resourceId, level] of list) {
    await db.insert(grants).values({
      userId: account.id,
      workspaceId: world.workspaces.foc,
      resourceType,
      resourceId,
      level,
      grantedBy: world.people.owner,
    });
  }
  return session(account.id);
}

const tablero = () => world.work.boards.tablero;
const freshTask = (title = "Fresca") =>
  addTask(db, {
    workspaceId: world.workspaces.foc,
    boardId: tablero().boardId,
    columnId: tablero().columns.not_started,
    title,
  });
const read = (actor: Actor, taskId: string) =>
  db.transaction(async (tx) => can(tx, actor, "task.read", await resolveTask(tx, taskId)));

/** Rechaza con `error` y no deja eventos ni cambios en la tarea. */
async function denied(
  run: () => Promise<unknown>,
  error: typeof NotFound | typeof Forbidden,
  taskId?: string,
) {
  const before = await eventState(db);
  const row = taskId === undefined ? [] : await db.select().from(tasks).where(eq(tasks.id, taskId));
  await expect(run()).rejects.toBeInstanceOf(error);
  expect(await eventState(db)).toEqual(before);
  if (taskId !== undefined) {
    expect(await db.select().from(tasks).where(eq(tasks.id, taskId))).toEqual(row);
  }
}

describe("grants sobre tareas reales", () => {
  test("can.guest-project-view-grant-reads-tasks: lee las del proyecto y no escribe", async () => {
    const guest = session(world.people.guestView);
    const t = await freshTask();
    expect(await read(guest, t.id)).toBe(true);
    expect(await read(guest, world.work.tasks.boceto.id)).toBe(true);
    expect(await read(guest, world.work.tasks.nomina.id)).toBe(false);
    await denied(
      () => updateTask(db, { actor: guest, taskId: t.id, changes: { title: "No" } }),
      Forbidden,
      t.id,
    );
    await denied(
      () => createTask(db, { actor: guest, boardId: tablero().boardId, title: "No" }),
      Forbidden,
    );
    await denied(
      () => moveTask(db, { actor: guest, taskId: t.id, columnId: tablero().columns.done }),
      Forbidden,
      t.id,
    );
    await denied(
      () => setAssignees(db, { actor: guest, taskId: t.id, userIds: [] }),
      Forbidden,
      t.id,
    );
    await denied(
      () => createChecklist(db, { actor: guest, taskId: t.id, name: "No" }),
      Forbidden,
      t.id,
    );
    // De «Interno» no ve nada.
    await denied(
      () =>
        updateTask(db, {
          actor: guest,
          taskId: world.work.tasks.nomina.id,
          changes: { title: "No" },
        }),
      NotFound,
      world.work.tasks.nomina.id,
    );
  });

  test("can.guest-project-edit-grant-creates-tasks: crea y edita, pero no columnas ni proyecto", async () => {
    const guest = session(world.people.guestEdit);
    const { taskId } = await createTask(db, {
      actor: guest,
      boardId: tablero().boardId,
      title: "Suya",
    });
    await createTask(db, {
      actor: guest,
      boardId: tablero().boardId,
      parentId: taskId,
      title: "Hija",
    });
    await updateTask(db, { actor: guest, taskId, changes: { priority: "high" } });
    await moveTask(db, { actor: guest, taskId, columnId: tablero().columns.active });
    await createChecklist(db, { actor: guest, taskId, name: "Pasos" });
    await denied(
      () =>
        createColumn(db, {
          actor: guest,
          boardId: tablero().boardId,
          name: "No",
          category: "active",
        }),
      Forbidden,
    );
    await denied(
      () => renameProject(db, { actor: guest, projectId: world.resources.project, name: "No" }),
      Forbidden,
    );
  });

  test("can.guest-task-grant-covers-subtasks: el grant de la tarea alcanza a sus subtareas", async () => {
    const { portada, boceto, texto } = world.work.tasks;
    const guest = await guestWith(["task", portada.id, "edit"]);
    expect(await read(guest, boceto.id)).toBe(true);
    await updateTask(db, { actor: guest, taskId: boceto.id, changes: { priority: "low" } });
    await createChecklist(db, { actor: guest, taskId: boceto.id, name: "De la hija" });
    // Pero no a otras tareas del tablero.
    expect(await read(guest, texto.id)).toBe(false);
    // El de comment, igual para leer, y no edita (ni la tarea ni sus subtareas).
    const commenter = session(world.people.guestComment);
    expect(await read(commenter, boceto.id)).toBe(true);
    await denied(
      () => updateTask(db, { actor: commenter, taskId: boceto.id, changes: { title: "No" } }),
      Forbidden,
      boceto.id,
    );
  });

  test("can.guest-task-grant-does-not-read-board: su tablero, columnas y proyecto no existen", async () => {
    const { portada } = world.work.tasks;
    const guest = await guestWith(["task", portada.id, "edit"]);
    await denied(
      () => createTask(db, { actor: guest, boardId: tablero().boardId, title: "No" }),
      NotFound,
    );
    await denied(
      () =>
        createColumn(db, {
          actor: guest,
          boardId: tablero().boardId,
          name: "No",
          category: "active",
        }),
      NotFound,
    );
    // Transferirla a otro tablero de su proyecto: el destino no existe para ella.
    await denied(
      () =>
        transferTask(db, {
          actor: guest,
          taskId: portada.id,
          boardId: world.work.boards.campana.boardId,
        }),
      NotFound,
      portada.id,
    );
    expect(
      await db.transaction((tx) =>
        can(tx, guest, "project.read", {
          kind: "project",
          workspaceId: world.workspaces.foc,
          projectId: world.resources.project,
        }),
      ),
    ).toBe(false);
  });

  test("can.guest-grants-accumulate: basta con que un grant lo permita", async () => {
    const one = await freshTask("Acumula 1");
    const two = await freshTask("Acumula 2");
    const taskEdit = await guestWith(
      ["task", one.id, "edit"],
      ["project", world.resources.project, "view"],
    );
    await updateTask(db, { actor: taskEdit, taskId: one.id, changes: { priority: "urgent" } });
    const projectEdit = await guestWith(
      ["task", two.id, "view"],
      ["project", world.resources.project, "edit"],
    );
    await updateTask(db, { actor: projectEdit, taskId: two.id, changes: { priority: "urgent" } });
  });

  test("can.grant-on-foreign-workspace-resource-ignored: un grant que apunta a OTR no sirve", async () => {
    const { factura } = world.work.tasks;
    // Guest también en OTR, sin grants allí: los de FOC que apuntan a OTR no deben servirle.
    const guest = await guestWith(
      ["task", factura.id, "edit"],
      ["project", world.spare.otrProject, "edit"],
    );
    await db.insert(member).values({
      organizationId: world.workspaces.otr,
      userId: (guest as { userId: string }).userId,
      role: "guest",
    });
    expect(await read(guest, factura.id)).toBe(false);
    await denied(
      () => updateTask(db, { actor: guest, taskId: factura.id, changes: { title: "No" } }),
      NotFound,
      factura.id,
    );
  });

  test("can.property-grant-monotonic: subir el nivel de un grant nunca quita permisos", async () => {
    const { portada, boceto, texto, nomina } = world.work.tasks;
    const resources = await db.transaction(async (tx) => [
      await resolveTask(tx, portada.id),
      await resolveTask(tx, boceto.id),
      await resolveTask(tx, texto.id),
      await resolveTask(tx, nomina.id),
      {
        kind: "project" as const,
        workspaceId: world.workspaces.foc,
        projectId: world.resources.project,
      },
    ]);
    const levels: Level[] = ["view", "comment", "edit"];
    for (const [type, id] of [
      ["project", world.resources.project],
      ["task", portada.id],
    ] as const) {
      let previous = new Set<string>();
      let lowest: Set<string> | undefined;
      for (const level of levels) {
        const guest = await guestWith([type, id, level]);
        const allowed = new Set<string>();
        await db.transaction(async (tx) => {
          for (const [r, resource] of resources.entries()) {
            for (const action of ACTIONS) {
              if (await can(tx, guest, action, resource)) allowed.add(`${r}:${action}`);
            }
          }
        });
        for (const kept of previous) expect(allowed.has(kept)).toBe(true);
        lowest ??= allowed;
        previous = allowed;
      }
      // Y el nivel más alto da algo que el más bajo no daba: los grants cuentan.
      expect(previous.size).toBeGreaterThan(lowest!.size);
      expect([...previous].some((key) => key.endsWith(":task.write"))).toBe(true);
    }
  });

  test("can.resource-workspace-not-active: OTR-n con FOC activo funciona con membresía, no sin ella", async () => {
    const { factura } = world.work.tasks;
    const ref = `OTR-${factura.number}`;
    const account = await newAccount(db, "dos_ws");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: account.id, role: "member" });
    const actor: Actor = {
      via: "session",
      userId: account.id,
      activeWorkspaceId: world.workspaces.foc,
    };
    await denied(
      () => updateTask(db, { actor, taskId: ref, changes: { priority: "low" } }),
      NotFound,
      factura.id,
    );
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.otr, userId: account.id, role: "member" });
    await updateTask(db, { actor, taskId: ref, changes: { priority: "low" } });
    const [row] = await db.select().from(tasks).where(eq(tasks.id, factura.id));
    expect(row?.priority).toBe("low");
  });
});

describe("escaladas de guest con tareas reales", () => {
  test("escalation.guest-comment-grant-cannot-edit-title: Forbidden y sin cambios (núcleo)", async () => {
    const guest = session(world.people.guestComment);
    const { portada } = world.work.tasks;
    for (const changes of [
      { title: "Mía" },
      { descriptionMd: "Mía" },
      { priority: "urgent" as const },
    ]) {
      await denied(
        () => updateTask(db, { actor: guest, taskId: portada.id, changes }),
        Forbidden,
        portada.id,
      );
    }
  });

  test("escalation.guest-view-cannot-trash-or-transfer: denegado y sin cambios", async () => {
    const guest = session(world.people.guestView);
    const t = await freshTask("No se va");
    await denied(() => trashTask(db, { actor: guest, taskId: t.id }), Forbidden, t.id);
    await denied(
      () =>
        transferTask(db, {
          actor: guest,
          taskId: t.id,
          boardId: world.work.boards.campana.boardId,
        }),
      Forbidden,
      t.id,
    );
    await trashTask(db, { actor: session(world.people.member), taskId: t.id });
    await denied(() => restoreTask(db, { actor: guest, taskId: t.id }), Forbidden, t.id);
  });

  test("escalation.guest-task-grant-cannot-list-board: lo que hoy lee el tablero no existe para ella", async () => {
    // Los listados llegan en F1-T09, que añade aquí su caso; hoy, lo que lee el tablero de una
    // tarea (soltar tras otra tarjeta, crear en él) responde como si no existiera.
    const { portada, texto } = world.work.tasks;
    const guest = await guestWith(["task", portada.id, "edit"]);
    // «Texto» está en «En progreso»: el ancla es válida, y solo el permiso la oculta.
    await denied(
      () =>
        moveTask(db, {
          actor: guest,
          taskId: portada.id,
          columnId: tablero().columns.active,
          afterTaskId: texto.id,
        }),
      NotFound,
      portada.id,
    );
    await denied(
      () => createTask(db, { actor: guest, boardId: tablero().boardId, title: "No" }),
      NotFound,
    );
  });
});
