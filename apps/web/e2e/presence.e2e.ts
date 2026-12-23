// Presencia (PRD §9, DESIGN-SYSTEM §9) entre dos personas en navegadores distintos: quién más está
// viendo un tablero o una tarea, sin mover el resto de la pantalla y con un solo anuncio.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirmed(page: Page, email: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await expect
    .poll(async () => (await page.request.get("/api/auth/get-session")).text())
    .toContain(email);
}

/** La pestaña pasa a segundo plano, o vuelve (Playwright las mantiene todas visibles). */
const show = (page: Page, state: "visible" | "hidden") =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

test("quién más ve el tablero y la tarea", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await confirmed(page, "irene@foco.test");
  await mutate(page, "workspaces.create", { name: "Mirador", key: "MIR" });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Vistas",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Sierra",
  });
  const task = await mutate<{ key: string }>(page, "tasks.create", {
    boardId: board.boardId,
    title: "Cumbre",
  });
  const other = await (await browser.newContext()).newPage();
  await confirmed(other, "raul@foco.test");
  const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
    workspaceId,
    email: "raul@foco.test",
    role: "member",
  });
  await mutate(other, "invitations.accept", { invitationId });
  const url = `/w/${slug}/p/${project.slug}/b/${board.slug}`;
  const watching = (where: Page) => where.getByRole("list", { name: "Viéndolo ahora" });
  const status = (where: Page, text: string) => where.getByRole("status").filter({ hasText: text });

  await test.step("en el tablero: cada cual ve al otro, nunca a sí mismo", async () => {
    // La primera lista, aún sin nadie: a partir de ella, quien llega se anuncia.
    const first = page
      .waitForEvent("websocket")
      .then((socket) =>
        socket.waitForEvent("framereceived", (frame) => String(frame.payload).includes("users")),
      );
    await page.goto(url);
    await first;
    await expect(page.getByRole("heading", { name: "Sierra" })).toBeVisible();
    const shortcuts = page.getByRole("main").getByRole("link", { name: "Atajos" });
    const before = await shortcuts.boundingBox();
    await expect(watching(page)).toHaveCount(0);
    await other.goto(url);
    await expect(watching(page).getByRole("listitem")).toHaveCount(1);
    await expect(watching(page)).toContainText("raul");
    await expect(watching(other)).toContainText("irene");
    await expect(watching(other).getByRole("listitem")).toHaveCount(1);
    expect(await shortcuts.boundingBox()).toEqual(before);
    await expect(status(page, "Han entrado: raul")).toHaveCount(1);
    // Quien ya estaba al abrir no se anuncia.
    await expect(status(other, "Han entrado")).toHaveCount(0);
    expect(await textOutsideCatalog(page)).toEqual([]);
    expect(await violations(page)).toEqual([]);
  });

  await test.step("con la pestaña oculta no se está viendo; al volver, sí", async () => {
    await show(other, "hidden");
    await expect(watching(page)).toHaveCount(0);
    await show(other, "visible");
    await expect(watching(page)).toContainText("raul");
  });

  await test.step("recargar no anuncia que sale y vuelve", async () => {
    await other.reload();
    await expect(watching(other)).toContainText("irene");
    await page.waitForTimeout(2_500);
    await expect(watching(page)).toContainText("raul");
    await expect(status(page, "Han salido")).toHaveCount(0);
  });

  await test.step("en la tarea: una en su panel, el otro en su página", async () => {
    await other.goto(`/t/${task.key}`);
    await expect(watching(other)).toHaveCount(0);
    await page.getByRole("link", { name: "Cumbre" }).click();
    const panel = page.getByRole("dialog", { name: `Tarea ${task.key}` });
    const inPanel = panel.getByRole("list", { name: "Viéndolo ahora" });
    await expect(inPanel).toContainText("raul");
    await expect(watching(other)).toContainText("irene");
    expect(await textOutsideCatalog(page)).toEqual([]);
    expect(await violations(page)).toEqual([]);
    expect(await violations(other)).toEqual([]);
    await other.close();
    await expect(inPanel).toHaveCount(0);
    await expect(panel.getByRole("status").filter({ hasText: "Han salido: raul" })).toHaveCount(1);
  });
});
