// Tokens personales desde la web (FLUJO §13): el valor se ve una vez y, al revocarlo,
// adv.token.revoked-reuse: deja de autenticar en la API y pierde al momento el socket que tenía
// abierto, como los del CLI (sin cookie ni `Origin`, desde Node).
import type { Page } from "@playwright/test";
import { violations } from "./support/axe";
import { mutate, query } from "./support/api";
import { setUpBoard } from "./support/board";
import { WEB_URL, WORKER_WS_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function check(page: Page, where: string) {
  expect(await violations(page), where).toEqual([]);
  expect(await textOutsideCatalog(page), where).toEqual([]);
}

/** Estado con que responde la API a ese token, sin cookies. */
const statusOf = async (value: string) =>
  (
    await fetch(`${WEB_URL}/api/trpc/workspaces.list`, {
      headers: { authorization: `Bearer ${value}`, "x-foco-client": "cli" },
    })
  ).status;

function socketWith(value: string) {
  const seen: string[] = [];
  const socket = new WebSocket(WORKER_WS_URL);
  const closed = new Promise<number>((resolve) =>
    socket.addEventListener("close", (event) => resolve(event.code)),
  );
  socket.addEventListener("open", () => socket.send(JSON.stringify({ t: "auth", token: value })));
  socket.addEventListener("message", (event) => {
    seen.push((JSON.parse(String(event.data)) as { t: string }).t);
  });
  return { seen, closed };
}

test("crear un token, copiarlo la única vez que se ve y revocarlo cierra su socket", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: WEB_URL });
  await setUpBoard(page, "julia@foco.test", "JUL");
  await page.goto("/ajustes/foco");
  await page.getByRole("link", { name: "Tokens" }).click();
  await page.waitForURL("**/ajustes/tokens");
  await expect(page.getByText("Aún no tienes tokens.")).toBeVisible();
  await check(page, "/ajustes/tokens vacía");

  const field = page.getByLabel("Valor del token");
  const value = await test.step("crear y copiar", async () => {
    const create = page.getByRole("button", { name: "Crear token" });
    await create.click();
    await expect(page.getByLabel("Nombre")).toBeFocused();
    await expect(page.getByText("Escribe un nombre de 1 a 60 caracteres")).toBeVisible();
    await page.getByLabel("Nombre").fill("Portátil");
    await page.getByLabel("Leer tareas").uncheck();
    await create.click();
    await expect(page.getByText("Marca al menos un permiso.")).toBeVisible();
    await page.getByLabel("Leer tareas").check();
    await create.click();
    await expect(page.getByRole("heading", { name: "Token «Portátil» creado" })).toBeFocused();
    const shown = await field.inputValue();
    expect(shown).toMatch(/^foco_pat_[\w-]{43}$/);
    await page.getByRole("button", { name: "Copiar" }).click();
    await expect(page.getByText("Copiado.")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown);
    await check(page, "/ajustes/tokens recién creado");
    return shown;
  });

  await test.step("no se vuelve a ver", async () => {
    await page.getByRole("button", { name: "Ya lo he guardado" }).click();
    await expect(field).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(`${value.slice(0, 13)}…`)).toBeVisible();
    await expect(page.getByText("Sin usar")).toBeVisible();
    expect(await page.content()).not.toContain(value);
  });

  await test.step("al volver a la página, la lista está al día", async () => {
    await page.getByRole("link", { name: "Atajos" }).click();
    await page.waitForURL("**/ajustes/atajos");
    const fields = { name: "Desde otra pestaña", scopes: ["read"], expiresInDays: 30 };
    await mutate(page, "tokens.create", fields);
    await page.getByRole("link", { name: "Tokens" }).click();
    await expect(page.getByText("Desde otra pestaña")).toBeVisible();
    const { tokens } = await query<{ tokens: { tokenId: string; name: string }[] }>(
      page,
      "tokens.list",
    );
    const { tokenId } = tokens.find((token) => token.name === fields.name)!;
    await mutate(page, "tokens.revoke", { tokenId });
    await page.getByRole("link", { name: "Atajos" }).click();
    await page.waitForURL("**/ajustes/atajos");
    await page.getByRole("link", { name: "Tokens" }).click();
    await expect(page.getByText("Portátil", { exact: true })).toBeVisible();
    await expect(page.getByText("Desde otra pestaña")).toHaveCount(0);
  });

  await test.step("revocarlo", async () => {
    expect(await statusOf(value)).toBe(200);
    const { seen, closed } = socketWith(value);
    await expect.poll(() => seen).toEqual(["ready"]);
    const revoke = page.getByRole("button", { name: "Revocar «Portátil»" });
    await revoke.click();
    await expect(page.getByRole("button", { name: "No, mantener" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(revoke).toBeFocused();
    expect(await statusOf(value)).toBe(200);
    await revoke.click();
    await check(page, "/ajustes/tokens confirmando");
    // Con la respuesta retenida: el socket se cierra igual y la revocación ya no se puede cancelar.
    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/trpc/tokens.revoke**", async (route) => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await page.getByRole("button", { name: "Sí, revocar" }).click();
    await expect(page.getByRole("button", { name: "No, mantener" })).toBeDisabled();
    // Sin el aviso lo cerraría el repaso de cada 30 s, que solo por azar cae aquí; el aviso a solas lo
    // prueba el test del worker.
    const code = await Promise.race([
      closed,
      new Promise((resolve) => setTimeout(resolve, 2_000, "sigue abierto")),
    ]);
    expect(code).toBe(4001);
    release();
    await expect(page.getByText("Token «Portátil» revocado.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tus tokens" })).toBeFocused();
    await expect(page.getByText("Aún no tienes tokens.")).toBeVisible();
    expect(await statusOf(value)).toBe(401);
    const again = socketWith(value);
    expect(await again.closed).toBe(4001);
    expect(again.seen).toEqual([]);
  });
});
