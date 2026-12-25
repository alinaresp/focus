// Un workspace con un tablero listo para probar pantallas: cuenta nueva, una tarea con de todo y otra en
// la papelera.
import { expect, type Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./account";
import { mutate, query } from "./api";

/** Un workspace con un tablero, una tarea completa y otra en la papelera. */
export async function setUpBoard(page: Page, email: string, key: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Taller de bolsillo", key });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Reforma",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Obra",
  });
  const { boardId } = board;
  const add = (title: string, extra: object = {}) =>
    mutate<{ taskId: string; key: string }>(page, "tasks.create", { boardId, title, ...extra });
  const { people } = await query<{ people: { userId: string }[] }>(page, "people.list", {
    workspaceId,
  });
  const task = await add("Un título largo que ocupa más de una línea en un teléfono estrecho");
  await mutate(page, "tasks.setAssignees", {
    taskId: task.taskId,
    userIds: [people[0]!.userId],
  });
  const { tagId } = await mutate<{ tagId: string }>(page, "tags.create", {
    workspaceId,
    name: "urgente",
  });
  await mutate(page, "tasks.addTag", { taskId: task.taskId, tagId });
  await mutate(page, "tasks.update", {
    taskId: task.taskId,
    changes: {
      priority: "high",
      descriptionMd: "## Medidas\n\nCon [un enlace](https://example.com) y `código`.",
    },
  });
  await add("Hija", { parentId: task.taskId });
  const { checklistId } = await mutate<{ checklistId: string }>(page, "checklists.create", {
    taskId: task.taskId,
    name: "Materiales",
  });
  await mutate(page, "checklists.addItem", { taskId: task.taskId, checklistId, text: "Cemento" });
  const gone = await add("Descartada");
  await mutate(page, "tasks.trash", { taskId: gone.taskId });
  return {
    slug,
    workspaceId,
    board,
    boardId,
    project,
    task,
    add,
    url: `/w/${slug}/p/${project.slug}/b/${board.slug}`,
  };
}

/** Abre un tablero y espera a que atienda el teclado: lo que se pulse antes se pierde. Sus tarjetas se
 * pueden arrastrar desde ese mismo momento. */
export async function openBoard(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('main [draggable="true"]').first()).toBeAttached();
}
