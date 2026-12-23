// trash.view-lists-only-readable y trash.hidden-everywhere: la vista de papelera es el único listado
// que muestra lo que está en ella, y solo lo que quien mira puede leer hoy.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNotNull, like, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session } from "../../../test/invitations";
import { addTask } from "../../../test/work";
import { member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { projects, tasks } from "../../db/schema/work";
import { Invalid, NotFound } from "../../errors";
import { TRASH_LIMIT } from "../../schemas/task-list";
import { restoreTask } from "../tasks/restore";
import { trashTask } from "../tasks/trash";
import { listTrash } from "./list";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const view = async (userId: string, cursor?: string) =>
  listTrash(db, {
    actor: session(userId),
    workspaceId: world.workspaces.foc,
    ...(cursor === undefined ? {} : { cursor }),
  });
const titles = async (userId: string) => (await view(userId)).tasks.map((task) => task.title);

const put = (title: string, more: { parentId?: string; board?: "tablero" | "interno" } = {}) => {
  const board = world.work.boards[more.board ?? "tablero"];
  return addTask(db, {
    workspaceId: world.workspaces.foc,
    boardId: board.boardId,
    columnId: board.columns.active,
    title,
    ...(more.parentId === undefined ? {} : { parentId: more.parentId }),
  });
};
const trash = (taskId: string) => trashTask(db, { actor: session(world.people.member), taskId });

async function guestWith(resourceType: "project" | "task", resourceId: string, level: string) {
  const account = await newAccount(db, "guest");
  await db
    .insert(member)
    .values({ organizationId: world.workspaces.foc, userId: account.id, role: "guest" });
  await db.insert(grants).values({
    workspaceId: world.workspaces.foc,
    userId: account.id,
    resourceType,
    resourceId,
    level,
    createdBy: world.people.owner,
  } as typeof grants.$inferInsert);
  return account.id;
}

describe("vista de papelera", () => {
  test("vacía al principio; luego, lo enviado, lo más reciente primero y con lo que vuelve con ello", async () => {
    expect(await view(world.people.member)).toMatchObject({ tasks: [], next: null });
    const parent = await put("Con dos");
    const one = await put("Suelta", { parentId: parent.id });
    await put("Con su padre", { parentId: parent.id });
    const last = await put("Última");
    await put("Viva");
    await trash(one.id);
    await trash(parent.id);
    await trash(last.id);
    const { tasks: listed } = await view(world.people.member);
    // La que se fue con su padre vuelve con él: no tiene fila propia.
    expect(listed.map((task) => [task.title, task.subtasks, task.restore])).toEqual([
      ["Última", 0, "yes"],
      ["Con dos", 1, "yes"],
      ["Suelta", 0, "parent_trashed"],
    ]);
    expect(listed[0]).toMatchObject({ taskId: last.id, project: "Producto" });
    expect(listed[0]!.key).toMatch(/^FOC-\d+$/);
    const sent = Temporal.Instant.from(listed[0]!.trashedAt);
    expect(Math.abs(sent.until(Temporal.Now.instant()).total("minutes"))).toBeLessThan(5);

    await restoreTask(db, { actor: session(world.people.member), taskId: parent.id });
    expect((await view(world.people.member)).tasks.map((t) => [t.title, t.restore])).toEqual([
      ["Última", "yes"],
      ["Suelta", "yes"],
    ]);
  });

  test("trash.view-lists-only-readable: cada cual, lo que hoy puede leer", async () => {
    const shared = await put("Compartida");
    const child = await put("Hija compartida", { parentId: shared.id });
    const secret = await put("Interna", { board: "interno" });
    await trash(shared.id);
    await trash(secret.id);

    expect(await titles(world.people.admin)).toEqual(
      expect.arrayContaining(["Interna", "Compartida"]),
    );
    // Con un grant de proyecto, solo lo de ese proyecto; «Restaurar», solo si puede escribir.
    for (const [who, restore] of [
      [world.people.guestView, "no"],
      [await guestWith("project", world.resources.project, "comment"), "no"],
      [world.people.guestEdit, "yes"],
    ] as const) {
      const { tasks: listed } = await view(who);
      expect(listed.map((task) => task.title)).not.toContain("Interna");
      expect(listed.find((task) => task.title === "Compartida")).toMatchObject({
        restore,
        project: "Producto",
        subtasks: 1,
      });
    }
    // Con un grant de tarea, solo esa, y no se dice en qué proyecto está.
    const byTask = await guestWith("task", shared.id, "edit");
    expect((await view(byTask)).tasks).toMatchObject([
      { title: "Compartida", project: null, restore: "yes" },
    ]);
    // Con el de la subtarea sola, la ve aunque se fuera con su padre, que no conoce; no vuelve sola.
    const byChild = await guestWith("task", child.id, "edit");
    expect((await view(byChild)).tasks).toMatchObject([
      { title: "Hija compartida", project: null, restore: "parent_trashed" },
    ]);

    // Lo que no está en la papelera no sale, tampoco con un grant directo.
    const alive = await put("Sigue viva");
    expect(await titles(await guestWith("task", alive.id, "edit"))).toEqual([]);

    // Tras perder el grant, la siguiente lectura ya no la trae.
    await db.delete(grants).where(eq(grants.userId, byTask));
    expect(await titles(byTask)).toEqual([]);
    // Quien no es del workspace no sabe que existe.
    await expect(view(world.people.outsider)).rejects.toBeInstanceOf(NotFound);
    await expect(
      listTrash(db, { actor: session(world.people.member), workspaceId: world.workspaces.otr }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  test("solo las del workspace pedido, también para quien es de los dos", async () => {
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(eq(tasks.id, world.work.tasks.factura.id));
    await db.insert(member).values({
      organizationId: world.workspaces.otr,
      userId: world.people.admin,
      role: "member",
    });
    const own = await titles(world.people.admin);
    const inOwn = async () => (await view(world.people.admin)).tasks.map((task) => task.taskId);
    expect(own).toContain("Interna");
    expect(await inOwn()).not.toContain(world.work.tasks.factura.id);
    const other = await listTrash(db, {
      actor: session(world.people.admin),
      workspaceId: world.workspaces.otr,
    });
    expect(other.tasks.map((task) => task.taskId)).toEqual([world.work.tasks.factura.id]);
  });

  test("lo de un proyecto archivado se ve, pero no se restaura", async () => {
    const internal = eq(projects.name, "Interno");
    const here = and(internal, eq(projects.workspaceId, world.workspaces.foc));
    await db
      .update(projects)
      .set({ archivedAt: sql`now()` })
      .where(here);
    const { tasks: listed } = await view(world.people.member);
    expect(listed.find((task) => task.title === "Interna")?.restore).toBe("project_archived");
    await db.update(projects).set({ archivedAt: null }).where(here);
  });

  test("por páginas, sin repetir ni saltarse ninguna", async () => {
    const before = (await view(world.people.member)).tasks.length;
    for (let i = 0; i < TRASH_LIMIT; i += 1) await trash((await put(`Montón ${i}`)).id);
    const first = await view(world.people.member);
    expect(first.tasks).toHaveLength(TRASH_LIMIT);
    // Otra sesión restaura una de la primera página: la segunda sigue donde estaba.
    await restoreTask(db, {
      actor: session(world.people.member),
      taskId: first.tasks[0]!.taskId,
    });
    const second = await view(world.people.member, first.next!);
    expect([second.tasks.length, second.next]).toEqual([before, null]);
    const ids = [...first.tasks, ...second.tasks].map((task) => task.taskId);
    expect(new Set(ids).size).toBe(TRASH_LIMIT + before);
    // El mismo instante en varias: desempata el número, sin perder ninguna en el corte.
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(and(isNotNull(tasks.deletedAt), like(tasks.title, "Montón %")));
    await trash((await put("Una más")).id);
    await trash((await put("Y otra")).id);
    const tied = await view(world.people.member);
    const rest = await view(world.people.member, tied.next!);
    expect(new Set([...tied.tasks, ...rest.tasks].map((task) => task.taskId)).size).toBe(
      TRASH_LIMIT + 1 + before,
    );
    for (const cursor of ["", "1", "1_", "x_1", "1_1; DROP TABLE tasks", "1e9_1", "9".repeat(40)]) {
      await expect(view(world.people.member, cursor)).rejects.toBeInstanceOf(Invalid);
    }
  });
});
