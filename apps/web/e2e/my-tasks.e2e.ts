// Mis tareas (FLUJO §6): grupos por vencimiento, plegables, con las subtareas y su padre.
// dates.today-uses-account-timezone: la misma tarea es de hoy para una cuenta y ya venció para otra,
// según la zona de cada una. trash.hidden-everywhere (web): lo que va a la papelera desaparece de Mis
// tareas, del tablero y de la lista.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

// Entre las dos hay 25 horas: nunca están en el mismo día, sea la hora que sea.
const EARLY = "Pacific/Pago_Pago";
const LATE = "Pacific/Kiritimati";
const todayIn = (timeZone: string, plus = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(Date.now() + plus * 86_400_000);

async function confirmed(page: Page, email: string, timezone: string) {
  await signUp(page, email, timezone);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
}

const group = (page: Page, name: string) =>
  page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }).locator("..");

test("dates.today-uses-account-timezone y trash.hidden-everywhere en Mis tareas", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await confirmed(page, "noa@foco.test", EARLY);
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Husos", key: "HUS" });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Casa",
  });
  const made = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Reforma",
  });
  const boardUrl = `/w/${slug}/p/${project.slug}/b/${made.slug}`;

  // Sin tareas: se dice, con el camino al tablero.
  await page.goto("/me");
  await expect(page.getByText("No tienes tareas asignadas.")).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("link", { name: "Abrir el tablero Reforma" }).click();
  await page.waitForURL(`**${boardUrl}`);

  // La segunda persona, al otro lado de la línea de cambio de fecha.
  const other = await (await browser.newContext()).newPage();
  const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
    workspaceId,
    email: "oriol@foco.test",
    role: "member",
  });
  await confirmed(other, "oriol@foco.test", LATE);
  await expect
    .poll(async () => (await other.request.get("/api/auth/get-session")).text())
    .toContain("oriol");
  await mutate(other, "invitations.accept", { invitationId });
  const people = await query<{ people: { userId: string; handle: string }[] }>(
    page,
    "people.list",
    { workspaceId },
  );
  const userIds = people.people.map((person) => person.userId);
  expect(userIds).toHaveLength(2);

  const create = async (title: string, more: object = {}) => {
    const task = await mutate<{ taskId: string; key: string }>(page, "tasks.create", {
      boardId: made.boardId,
      title,
      ...more,
    });
    await mutate(page, "tasks.setAssignees", { taskId: task.taskId, userIds });
    return task;
  };
  const edge = await create("Al filo", { dueDate: todayIn(EARLY) });
  await create("Lejana", { dueDate: todayIn(EARLY, 30) });
  const parent = await create("Pintar");
  await create("Lijar", { parentId: parent.taskId });

  await page.goto("/me");
  await expect(group(page, "Hoy").getByRole("link", { name: "Al filo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Vencidas/ })).toHaveCount(0);
  await other.goto("/me");
  await expect(group(other, "Vencidas").getByRole("link", { name: "Al filo" })).toBeVisible();
  await expect(other.getByRole("heading", { name: /^Hoy/ })).toHaveCount(0);

  await expect(group(page, "Más adelante").getByRole("link", { name: "Lejana" })).toBeVisible();
  const undated = group(page, "Sin fecha");
  await expect(
    undated.getByRole("article").filter({ hasText: "Lijar" }).getByText("Subtarea de"),
  ).toBeVisible();
  expect(await textOutsideCatalog(page)).toEqual([]);
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
    expect(await violations(page), colorScheme).toEqual([]);
  }

  // Plegar esconde el grupo y su contador sigue.
  const toggle = undated.getByRole("button", { name: /^Sin fecha/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("link", { name: "Lijar" })).toBeHidden();
  await toggle.click();

  // Terminar una tarea desde aquí la saca de la lista, y el foco pasa a la siguiente que se vea.
  const later = page.getByRole("button", { name: /^Más adelante/ });
  await later.click();
  await page.getByRole("button", { name: `Mover ${edge.key}` }).click();
  const dialog = page.getByRole("dialog", { name: `Mover ${edge.key}` });
  await dialog.getByRole("radio", { name: "Hecho" }).check();
  await dialog.getByRole("button", { name: "Mover" }).click();
  await expect(page.getByRole("link", { name: "Al filo" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Hoy/ })).toHaveCount(0);
  await expect(undated.getByRole("button", { name: /^Mover HUS/ }).first()).toBeFocused();
  await later.click();

  // A la papelera va con sus subtareas, y no sale en ninguna vista.
  await mutate(page, "tasks.trash", { taskId: parent.taskId });
  for (const view of ["/me", boardUrl, `${boardUrl}?vista=lista&subtareas=si`]) {
    await page.goto(view);
    await expect(page.getByRole("link", { name: "Lejana" }), view).toBeVisible();
    await expect(page.getByText("Pintar"), view).toHaveCount(0);
    await expect(page.getByText("Lijar"), view).toHaveCount(0);
  }

  // En móvil, sin desplazamiento a lo ancho.
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/me");
  await expect(page.getByRole("link", { name: "Lejana" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await other.context().close();
});

test("un grupo con más de 200 tareas se completa con «Ver más»", async ({ page }) => {
  test.setTimeout(90_000);
  await confirmed(page, "paz@foco.test", "Europe/Madrid");
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Muchas", key: "MUC" });
  const [workspace] = await query<{ workspaceId: string }[]>(page, "workspaces.list");
  const { workspaceId } = workspace!;
  const project = await mutate<{ projectId: string }>(page, "projects.create", {
    workspaceId,
    name: "Casa",
  });
  const { boardId } = await mutate<{ boardId: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Reforma",
  });
  const { people } = await query<{ people: { userId: string }[] }>(page, "people.list", {
    workspaceId,
  });
  for (let from = 0; from < 210; from += 15) {
    await Promise.all(
      Array.from({ length: 15 }, async (_, i) => {
        const { taskId } = await mutate<{ taskId: string }>(page, "tasks.create", {
          boardId,
          title: `Tarea ${from + i}`,
        });
        await mutate(page, "tasks.setAssignees", { taskId, userIds: [people[0]!.userId] });
      }),
    );
  }
  await page.goto("/me");
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(200);
  await expect(page.getByRole("button", { name: "Más de 200 tareas" })).toBeVisible();
  await page.getByRole("button", { name: "Ver más" }).click();
  await expect(cards).toHaveCount(210);
  await expect(page.getByRole("button", { name: "Ver más" })).toHaveCount(0);
  // El foco va a la primera de las nuevas.
  await expect(cards.nth(200).getByRole("link")).toBeFocused();
  // Terminar una de esa página también deja el foco en la siguiente.
  const mover = (index: number) => cards.nth(index).getByRole("button", { name: /^Mover/ });
  const following = (await mover(205).getAttribute("aria-label"))!;
  await mover(204).click();
  const dialog = page.getByRole("dialog", { name: /^Mover/ });
  await dialog.getByRole("radio", { name: "Hecho" }).check();
  await dialog.getByRole("button", { name: "Mover" }).click();
  await expect(cards).toHaveCount(209);
  await expect(page.getByRole("button", { name: following, exact: true })).toBeFocused();
});
