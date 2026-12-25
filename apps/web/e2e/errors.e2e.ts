// web.error-pages (F2-T14k, FLUJO «Estados comunes»): una página que falla lo dice en español, con
// «Reintentar» y salida; si solo falla la página, la barra lateral sigue; y si tarda, «Cargando…».
import type { Page } from "@playwright/test";
import { violations } from "./support/axe";
import { setUpBoard } from "./support/board";
import { withoutTable } from "./support/sql";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function check(page: Page, where: string) {
  await expect(page).toHaveTitle(/./);
  expect(await violations(page), where).toEqual([]);
  expect(await textOutsideCatalog(page), where).toEqual([]);
}

test("web.error-pages: si falla, se dice y se puede reintentar o salir", async ({ page }) => {
  const { url, project } = await setUpBoard(page, "ainara@foco.test", "AIN");
  const heading = page.getByRole("heading", { name: "Algo ha fallado" });
  const retry = page.getByRole("button", { name: "Reintentar" });

  await withoutTable("api_tokens", async () => {
    const response = await page.goto("/ajustes/tokens");
    expect(response?.status()).toBe(500);
    await expect(heading).toBeVisible();
    await expect(page.getByText(/^Código del error: \d+/)).toBeVisible();
    // Nada de lo que pasó por dentro.
    expect(await page.content()).not.toMatch(/api_tokens|relation|select /i);
    await check(page, "página que falla");
    // Sigue fallando: se queda aquí, sin perder el botón.
    await retry.click();
    await expect(heading).toBeVisible();
    await expect(retry).toBeEnabled();
  });
  await retry.click();
  await expect(page.getByRole("heading", { name: "Tokens personales" })).toBeVisible();

  // En el workspace, lo demás sigue en su sitio.
  await withoutTable("checklists", async () => {
    await page.goto(url);
    await expect(heading).toBeVisible();
    await check(page, "tablero que falla");
    const nav = page.getByRole("navigation", { name: "Navegación principal" });
    await nav.getByRole("link", { name: "Reforma" }).click();
    await page.waitForURL(`**/p/${project.slug}`);
    await expect(heading).toBeHidden();
  });

  // La página siguiente tarda: la actual sigue a la vista y se avisa.
  const release = Promise.withResolvers<void>();
  await page.route("**/papelera?**", async (route) => {
    await release.promise;
    await route.continue();
  });
  const loading = page.getByText("Cargando…", { exact: true });
  await expect(loading).toBeHidden();
  await page.getByRole("link", { name: "Papelera" }).click();
  await expect(loading).toBeVisible();
  expect(page.url()).toContain(`/p/${project.slug}`);
  release.resolve();
  await page.waitForURL("**/papelera");
  await expect(loading).toBeHidden();
});

test("web.error-pages: con un límite agotado, pide esperar y luego deja seguir", async ({
  page,
}) => {
  // Más de 60 vistas previas en un minuto desde la misma IP (fila 29).
  const missing = `/invitacion/${crypto.randomUUID()}`;
  const input = encodeURIComponent(JSON.stringify({ invitationId: crypto.randomUUID() }));
  const answers = await Promise.all(
    Array.from({ length: 61 }, () =>
      page.request.get(`/api/trpc/invitations.preview?input=${input}`),
    ),
  );
  expect(answers.map((one) => one.status()).filter((status) => status === 429)).toHaveLength(1);
  await page.goto(missing);
  await expect(page.getByRole("heading", { name: "Demasiadas peticiones seguidas" })).toBeVisible();
  await expect(page.getByText("Código del error")).toHaveCount(0);
  await check(page, "límite agotado");
  // Desde otra IP el cupo está entero, como al pasar el minuto.
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": "10.250.250.250" });
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: "Demasiadas peticiones seguidas" })).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("web.error-pages: si lo que falla es el marco, sale el último recurso, con su enlace", async ({
  page,
}) => {
  // El tema lo pone el marco: sin esto, revienta al arrancar en el navegador.
  await page.addInitScript(() => {
    if (window.location.pathname !== "/registro") return;
    window.matchMedia = () => {
      throw new Error("roto a propósito");
    };
  });
  await page.goto("/registro");
  await expect(page.getByRole("heading", { name: "Algo ha fallado" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveCount(0);
  await check(page, "último recurso");
  await page.getByRole("link", { name: "Reintentar" }).click();
  await page.waitForURL("**/entrar?**");
  await expect(page.getByRole("button", { name: "Entrar" })).toBeEnabled();
});
