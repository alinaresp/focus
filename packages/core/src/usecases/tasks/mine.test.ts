import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session } from "../../../test/invitations";
import { addBoard, addProject, addTask } from "../../../test/work";
import { member, organization, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { projects, taskAssignees, tasks } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { GROUP_LIMIT } from "../../schemas/task-list";
import { myTasks } from "./mine";
import { trashTask } from "./trash";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

/** Lunes 21 de diciembre de 2026, 05:30 UTC: domingo noche en México, lunes tarde en Tokio. */
const NOW = Temporal.Instant.from("2026-12-21T05:30:00Z");

async function person(timezone: string) {
  const account = await newAccount(db, "zona");
  await db.update(user).set({ timezone }).where(eq(user.id, account.id));
  await db
    .insert(member)
    .values({ organizationId: world.workspaces.foc, userId: account.id, role: "member" });
  return account.id;
}

async function assigned(
  userId: string,
  fields: { title: string; dueDate?: string; parentId?: string; columnId?: string },
) {
  const { boardId, columns: c } = world.work.boards.tablero;
  const t = await addTask(db, {
    workspaceId: world.workspaces.foc,
    boardId,
    columnId: c.not_started,
    ...fields,
  });
  await db.insert(taskAssignees).values({ taskId: t.id, userId });
  return t;
}

const titles = (list: { title: string }[]) => list.map((t) => t.title);

describe("Mis tareas", () => {
  test("dates.today-uses-account-timezone: la misma tarea, en UTC−6 y UTC+9 al filo de medianoche", async () => {
    const mexico = await person("America/Mexico_City");
    const tokyo = await person("Asia/Tokyo");
    // En México aún es el domingo 20; en Tokio, ya el lunes 21.
    for (const userId of [mexico, tokyo]) {
      await assigned(userId, { title: "Del domingo", dueDate: "2026-12-20" });
      await assigned(userId, { title: "Del lunes", dueDate: "2026-12-21" });
      await assigned(userId, { title: "Del domingo siguiente", dueDate: "2026-12-27" });
    }
    const mx = await myTasks(db, {
      actor: session(mexico),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(mx.today).toBe("2026-12-20");
    expect(mx.weekEnd).toBe("2026-12-20");
    expect(titles(mx.groups.today)).toEqual(["Del domingo"]);
    expect(titles(mx.groups.later)).toEqual(["Del lunes", "Del domingo siguiente"]);
    const jp = await myTasks(db, {
      actor: session(tokyo),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(jp.today).toBe("2026-12-21");
    expect(jp.weekEnd).toBe("2026-12-27");
    expect(titles(jp.groups.overdue)).toEqual(["Del domingo"]);
    expect(titles(jp.groups.today)).toEqual(["Del lunes"]);
    expect(titles(jp.groups.week)).toEqual(["Del domingo siguiente"]);
  });

  test("trae lo público de los asignados de lo devuelto, y de nadie más", async () => {
    const me = await person("Europe/Madrid");
    const shared = await assigned(me, { title: "De dos" });
    await db.insert(taskAssignees).values({ taskId: shared.id, userId: world.people.admin });
    const mine = await myTasks(db, { actor: session(me), workspaceId: world.workspaces.foc });
    expect(mine.people.map((p) => p.userId).sort()).toEqual([me, world.people.admin].sort());
    expect(JSON.stringify(mine.people)).not.toContain("@foco.test");
  });

  test("agrupa, incluye subtareas y deja fuera lo terminado, archivado, en la papelera o ajeno", async () => {
    const me = await person("Europe/Madrid");
    const later = await assigned(me, { title: "Más adelante", dueDate: "2027-01-15" });
    const none = await assigned(me, { title: "Sin fecha" });
    await assigned(me, { title: "Hija", parentId: later.id, dueDate: "2026-12-23" });
    const { columns: c, boardId } = world.work.boards.tablero;
    await assigned(me, { title: "Hecha", columnId: c.done, dueDate: "2026-12-01" });
    await assigned(me, { title: "Cerrada", columnId: c.closed });
    const gone = await assigned(me, { title: "Tirada" });
    await trashTask(db, { actor: session(world.people.owner), taskId: gone.id });
    // Un proyecto archivado no cuenta.
    const archivedId = await addProject(db, {
      workspaceId: world.workspaces.foc,
      name: "Archivado",
    });
    const archived = { id: archivedId };
    const old = await addBoard(db, { workspaceId: world.workspaces.foc, projectId: archived.id });
    const oldTask = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: old.boardId,
      columnId: old.columns.not_started,
      title: "Archivada",
    });
    await db.insert(taskAssignees).values({ taskId: oldTask.id, userId: me });
    await db
      .update(projects)
      .set({ archivedAt: "2026-12-01T00:00:00Z" })
      .where(eq(projects.id, archived.id));
    void boardId;

    const mine = await myTasks(db, {
      actor: session(me),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(titles(mine.groups.week)).toEqual(["Hija"]);
    expect(mine.groups.week[0]!.parentTitle).toBe("Más adelante");
    expect(titles(mine.groups.later)).toEqual(["Más adelante"]);
    expect(titles(mine.groups.none)).toEqual(["Sin fecha"]);
    expect(mine.groups.later[0]!.subtasks).toEqual({ done: 0, total: 1 });
    expect(mine.groups.overdue).toEqual([]);
    expect(none.id).toBe(mine.groups.none[0]!.id);
    expect(mine.groups.none[0]!.key).toBe(`FOC-${none.number}`);
  });

  test("un guest solo ve lo que hoy puede leer; alguien de fuera, nada", async () => {
    const guest = await newAccount(db, "asignada");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: guest.id, role: "guest" });
    const kept = await assigned(guest.id, { title: "Con grant" });
    await assigned(guest.id, { title: "Sin grant" });
    await db.insert(grants).values({
      userId: guest.id,
      workspaceId: world.workspaces.foc,
      resourceType: "task",
      resourceId: kept.id,
      level: "view",
      grantedBy: world.people.owner,
    });
    const mine = await myTasks(db, {
      actor: session(guest.id),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(titles(mine.groups.none)).toEqual(["Con grant"]);
    await expect(
      myTasks(db, { actor: session(world.people.outsider), workspaceId: world.workspaces.foc }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  test("del padre de una subtarea, un guest solo ve el título si puede leerlo", async () => {
    const guest = await newAccount(db, "solo_hija");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: guest.id, role: "guest" });
    const secret = await assigned(world.people.member, { title: "Padre secreto" });
    const child = await assigned(guest.id, { title: "Hija visible", parentId: secret.id });
    await db.insert(grants).values({
      userId: guest.id,
      workspaceId: world.workspaces.foc,
      resourceType: "task",
      resourceId: child.id,
      level: "view",
      grantedBy: world.people.owner,
    });
    const mine = await myTasks(db, {
      actor: session(guest.id),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(titles(mine.groups.none)).toEqual(["Hija visible"]);
    expect(mine.groups.none[0]!.parentTitle).toBeNull();
    expect(mine.groups.none[0]!.parentId).toBeNull();
    expect(JSON.stringify(mine)).not.toContain("Padre secreto");
    // Ni su tablero ni su proyecto: con un grant de tarea no los ve.
    expect(mine.groups.none[0]!.boardId).toBeNull();
    expect(mine.groups.none[0]!.projectId).toBeNull();
    expect(JSON.stringify(mine)).not.toContain(world.work.boards.tablero.boardId);
  });

  test("lo que un guest no puede leer no ocupa sitio en el límite del grupo", async () => {
    const guest = await newAccount(db, "muchas");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: guest.id, role: "guest" });
    // Un tablero propio, para no tocar las posiciones de los demás tests.
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const positions = generateNKeysBetween(null, null, GROUP_LIMIT);
    // Asignaciones sin grant que en el orden van antes que la legible, en su mismo grupo (sin fecha).
    const [counter] = await db
      .update(organization)
      .set({ nextTaskNumber: sql`${organization.nextTaskNumber} + ${GROUP_LIMIT}` })
      .where(eq(organization.id, world.workspaces.foc))
      .returning({ next: organization.nextTaskNumber });
    const first = counter!.next - GROUP_LIMIT;
    const hidden = await db
      .insert(tasks)
      .values(
        Array.from({ length: GROUP_LIMIT }, (_, i) => ({
          workspaceId: world.workspaces.foc,
          boardId,
          columnId: c.not_started,
          number: first + i,
          title: `Oculta ${i}`,
          position: positions[i]!,
        })),
      )
      .returning({ id: tasks.id });
    await db.insert(taskAssignees).values(hidden.map((t) => ({ taskId: t.id, userId: guest.id })));
    const kept = await assigned(guest.id, { title: "La legible" });
    await db.insert(grants).values({
      userId: guest.id,
      workspaceId: world.workspaces.foc,
      resourceType: "task",
      resourceId: kept.id,
      level: "view",
      grantedBy: world.people.owner,
    });
    const mine = await myTasks(db, {
      actor: session(guest.id),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(titles(mine.groups.none)).toEqual(["La legible"]);
    expect(mine.more.none).toBe(false);
  }, 60_000);

  test("cada grupo trae hasta GROUP_LIMIT y el resto se pide por grupo: ninguno tapa a otro", async () => {
    const me = await person("UTC");
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const total = GROUP_LIMIT + 5;
    const [counter] = await db
      .update(organization)
      .set({ nextTaskNumber: sql`${organization.nextTaskNumber} + ${total}` })
      .where(eq(organization.id, world.workspaces.foc))
      .returning({ next: organization.nextTaskNumber });
    const positions = generateNKeysBetween(null, null, total);
    const overdue = await db
      .insert(tasks)
      .values(
        Array.from({ length: total }, (_, i) => ({
          workspaceId: world.workspaces.foc,
          boardId,
          columnId: c.not_started,
          number: counter!.next - total + i,
          title: `Vencida ${i}`,
          position: positions[i]!,
          dueDate: "2026-01-01",
        })),
      )
      .returning({ id: tasks.id });
    await db.insert(taskAssignees).values(overdue.map((t) => ({ taskId: t.id, userId: me })));
    await assigned(me, { title: "Sin fecha tras muchas vencidas" });
    const first = await myTasks(db, {
      actor: session(me),
      workspaceId: world.workspaces.foc,
      now: NOW,
    });
    expect(first.groups.overdue).toHaveLength(GROUP_LIMIT);
    expect(first.more.overdue).toBe(true);
    expect(titles(first.groups.none)).toEqual(["Sin fecha tras muchas vencidas"]);
    const rest = await myTasks(db, {
      actor: session(me),
      workspaceId: world.workspaces.foc,
      group: "overdue",
      offset: GROUP_LIMIT,
      now: NOW,
    });
    expect(rest.groups.overdue).toHaveLength(5);
    expect(rest.more.overdue).toBe(false);
    expect(rest.groups.none).toEqual([]);
  }, 60_000);

  test("un workspace mal formado o inexistente no existe", async () => {
    for (const workspaceId of ["no-uuid", crypto.randomUUID()]) {
      await expect(
        myTasks(db, { actor: session(world.people.member), workspaceId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
  });
});
