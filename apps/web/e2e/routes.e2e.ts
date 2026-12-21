// auth.protected-route-redirects (E2E): sin sesión, una página protegida lleva a /entrar con la ruta
// en `volver`; la API no redirige, responde 401.
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

test("sin sesión, una página protegida lleva a /entrar?volver=<ruta con su consulta>", async ({
  page,
}) => {
  for (const path of ["/", "/me", "/w/estudio/ajustes/personas?pestana=invitaciones"]) {
    await page.goto(path);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/entrar");
    expect(url.searchParams.get("volver")).toBe(path);
  }
});

test("con una cookie de sesión que ya no vale, una página lleva a /entrar (no a un error)", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "better-auth.session_token", value: "caducada.firma", url: "http://localhost:3100" },
  ]);
  for (const path of ["/me?origen=correo", "/w/nuevo", "/compartido"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/entrar");
    expect(url.searchParams.get("volver")).toBe(path);
  }
});

test("la API sin sesión responde 401 en español, sin redirigir", async ({ request }) => {
  const response = await request.get("/api/trpc/workspaces.list", { maxRedirects: 0 });
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  const body = (await response.json()) as { error: { message: string } };
  expect(body.error.message).toBe("Inicia sesión para continuar.");
});

test("la página 404 solo muestra textos del catálogo", async ({ page }) => {
  const response = await page.goto("/invitacion/no-existe/ni-esto");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "No encontramos esto" })).toBeVisible();
  expect(await textOutsideCatalog(page)).toEqual([]);
});
