// La tarea completa: por clave o UUID, en su workspace aunque no sea el activo, y solo con lo que
// quien mira puede ver (sin contenedores para un guest con grant de tarea).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addTask } from "../../../test/work";
import type { Scope } from "../../tokens/values";
import { grants } from "../../db/schema/grants";
import { projects, tags, taskAssignees, tasks, taskTags } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { getTask } from "./get";
import { trashTask } from "./trash";

const NOW = Temporal.Instant.from("2026-12-22T12:00:00Z");
let db: TestDb;
let world: World;
let hidden: string;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  const { portada, nomina } = world.work.tasks;
  await db
    .update(tasks)
    .set({ descriptionMd: "**Hola**", dueDate: "2026-12-22", dueTime: "18:30" })
    .where(eq(tasks.id, portada.id));
  await db.insert(taskAssignees).values({ taskId: portada.id, userId: world.people.member });
  await addChecklist(db, portada.id, ["Uno", "Dos"]);
  const workspaceId = world.workspaces.foc;
  const rows = await db
    .insert(tags)
    .values([
      { workspaceId, name: "visible" },
      { workspaceId, name: "Secreto" },
    ])
    .returning({ id: tags.id });
  hidden = rows[1]!.id;
  await db.insert(taskTags).values([
    { taskId: portada.id, tagId: rows[0]!.id, workspaceId },
    { taskId: nomina.id, tagId: hidden, workspaceId },
  ]);
});
afterAll(() => db.close());

const portadaKey = () => `FOC-${world.work.tasks.portada.number}`;
const get = (userId: string, taskId = portadaKey(), activeWorkspaceId: string | null = null) =>
  getTask(db, { actor: { via: "session", userId, activeWorkspaceId }, taskId, now: NOW });
const handles = (people: { handle: string }[]) => people.map((p) => p.handle);

describe("leer una tarea", () => {
  test("un member la ve entera, por clave (también en minúsculas) y por UUID", async () => {
    const task = await get(world.people.member);
    expect(task).toMatchObject({
      taskId: world.work.tasks.portada.id,
      key: portadaKey(),
      title: "Portada",
      descriptionMd: "**Hola**",
      dueDate: "2026-12-22",
      dueTime: "18:30",
      dueGroup: "today",
      trashed: false,
      archived: false,
      parent: null,
      workspace: { workspaceId: world.workspaces.foc, slug: "foco" },
      place: { project: { slug: "producto" }, board: { slug: "tablero" } },
      allowed: {
        write: true,
        addSubtask: true,
        createTags: true,
        transfer: true,
        restore: false,
      },
      column: { name: "Por hacer", category: "not_started" },
    });
    expect(handles(task.assignees)).toEqual(["member"]);
    expect(task.tags.map((tag) => tag.name)).toEqual(["visible"]);
    expect(task.checklists.map((c) => [c.name, c.items.map((i) => i.text)])).toEqual([
      ["Despliegue", ["Uno", "Dos"]],
    ]);
    expect(task.subtasks.map((s) => [s.title, s.column?.name])).toEqual([["Boceto", "Por hacer"]]);
    expect(task.options.columns).toHaveLength(4);
    expect(task.options.tags.map((tag) => tag.name)).toEqual(["Secreto", "visible"]);
    // Asignables: todo el que puede leerla, también los guests con un grant que la cubre.
    expect(handles(task.options.people)).toEqual([
      "admin",
      "guest_comment",
      "guest_edit",
      "guest_view",
      "member",
      "owner",
    ]);
    expect(JSON.stringify(task)).not.toContain("@foco.test");
    expect((await get(world.people.member, portadaKey().toLowerCase())).key).toBe(portadaKey());
    expect((await get(world.people.member, world.work.tasks.portada.id)).key).toBe(portadaKey());
  });

  test("can.resource-workspace-not-active: con otro workspace activo funciona; sin membresía no existe", async () => {
    const key = portadaKey();
    expect((await get(world.people.member, key, world.workspaces.otr)).title).toBe("Portada");
    const foreign = `OTR-${world.work.tasks.factura.number}`;
    for (const [userId, ref] of [
      [world.people.outsider, key],
      [world.people.member, foreign],
      [world.people.member, "FOC-9999"],
      [world.people.member, "../FOC-1"],
    ] as const) {
      await expect(get(userId, ref)).rejects.toBeInstanceOf(NotFound);
    }
  });

  test("un token necesita el scope read: sin él, la tarea no existe; con él, solo lectura", async () => {
    const token = (scopes: readonly Scope[]) =>
      getTask(db, {
        actor: {
          via: "token",
          userId: world.people.member,
          activeWorkspaceId: null,
          scopes,
          tokenId: "t",
          client: "mcp",
        },
        taskId: portadaKey(),
        now: NOW,
      });
    await expect(token(["pomodoro"])).rejects.toBeInstanceOf(NotFound);
    expect((await token(["read"])).allowed.write).toBe(false);
  });

  test("un guest con grant de tarea la ve sin contenedores ni opciones; su subtarea también", async () => {
    const task = await get(world.people.guestComment);
    expect(task.place).toBeNull();
    expect(Object.values(task.allowed)).not.toContain(true);
    expect(task.options).toEqual({ columns: [], people: [], tags: [] });
    expect(JSON.stringify(task)).not.toContain("Producto");
    expect(JSON.stringify(task)).not.toContain(world.work.boards.tablero.boardId);
    const child = await get(world.people.guestComment, world.work.tasks.boceto.id);
    expect(child.parent).toEqual({ key: portadaKey(), title: "Portada" });
    await expect(get(world.people.guestComment, world.work.tasks.texto.id)).rejects.toBeInstanceOf(
      NotFound,
    );
  });

  test("con grant solo de la subtarea, el padre no se nombra; editarla no deja crear subtareas ni tags", async () => {
    const boceto = world.work.tasks.boceto.id;
    const [grant] = await db
      .insert(grants)
      .values({
        userId: world.people.guestComment,
        workspaceId: world.workspaces.foc,
        resourceType: "task",
        resourceId: boceto,
        level: "edit",
        grantedBy: world.people.owner,
      })
      .returning({ id: grants.id });
    await db.delete(grants).where(eq(grants.resourceId, world.resources.task));
    try {
      const child = await get(world.people.guestComment, boceto);
      expect(child.parent).toBe("hidden");
      expect(JSON.stringify(child)).not.toContain("Portada");
      expect(child.allowed).toEqual({
        write: true,
        addSubtask: false,
        createTags: false,
        transfer: false,
        restore: false,
      });
      expect(child.options.columns).toHaveLength(4);
      // Solo quien puede leerla: el guest del grant de tarea y los del proyecto.
      expect(handles(child.options.people)).toContain("guest_comment");
      // Ninguna tarea que puede leer lleva tags.
      expect(child.options.tags).toEqual([]);
    } finally {
      await db.delete(grants).where(eq(grants.id, grant!.id));
      await db.insert(grants).values({
        userId: world.people.guestComment,
        workspaceId: world.workspaces.foc,
        resourceType: "task",
        resourceId: world.resources.task,
        level: "comment",
        grantedBy: world.people.owner,
      });
    }
  });

  test("un guest con edit del proyecto elige solo entre los tags que ya puede ver", async () => {
    const task = await get(world.people.guestEdit);
    expect(task.allowed).toEqual({
      write: true,
      addSubtask: true,
      createTags: false,
      transfer: true,
      restore: false,
    });
    expect(task.options.tags.map((tag) => tag.name)).toEqual(["visible"]);
  });

  test("en la papelera o en un proyecto archivado, solo lectura; una subtarea tirada no aparece", async () => {
    const actor = session(world.people.member);
    const extra = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: world.work.boards.campana.boardId,
      columnId: world.work.boards.campana.columns.active,
      title: "Con hija",
    });
    const child = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: world.work.boards.campana.boardId,
      columnId: world.work.boards.campana.columns.active,
      parentId: extra.id,
    });
    await trashTask(db, { actor, taskId: child.id });
    expect((await get(world.people.member, extra.id)).subtasks).toEqual([]);
    // Sola en la papelera, puede volver; con su padre también allí, no antes que él.
    expect((await get(world.people.member, child.id)).allowed.restore).toBe(true);
    await trashTask(db, { actor, taskId: extra.id });
    expect((await get(world.people.member, child.id)).allowed.restore).toBe(false);
    expect((await get(world.people.guestView, extra.id)).allowed.restore).toBe(false);
    const trashed = await get(world.people.member, extra.id);
    expect(trashed.trashed).toBe(true);
    expect(trashed.allowed).toEqual({
      write: false,
      addSubtask: false,
      createTags: false,
      transfer: false,
      restore: true,
    });

    await db
      .update(projects)
      .set({ archivedAt: sql`now()` })
      .where(eq(projects.id, world.resources.project));
    const archived = await get(world.people.owner);
    expect(archived.archived).toBe(true);
    expect(archived.allowed.write).toBe(false);
  });
});
