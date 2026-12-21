// a11y.axe-pages: las pantallas de cuenta sin violaciones de axe (WCAG 2.2 AA), en claro y en
// oscuro, también con errores a la vista.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { expect, test } from "./support/test";

async function violations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
}

const PAGES: { name: string; open: (page: Page) => Promise<void> }[] = [
  { name: "registro", open: async (page) => void (await page.goto("/registro")) },
  {
    name: "registro con errores",
    open: async (page) => {
      await page.goto("/registro");
      await page.getByRole("button", { name: "Crear cuenta" }).click();
      await expect(page.getByText("Escribe un email válido.")).toBeVisible();
    },
  },
  { name: "entrar", open: async (page) => void (await page.goto("/entrar")) },
  {
    name: "entrar con error",
    open: async (page) => {
      await page.goto("/entrar");
      await page.getByLabel("Email").fill("nadie@foco.test");
      await page.getByLabel("Contraseña").fill("no-es-esta-contraseña");
      await page.getByRole("button", { name: "Entrar" }).click();
      await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    },
  },
  { name: "verificar sin token", open: async (page) => void (await page.goto("/verificar")) },
  { name: "verificar", open: async (page) => void (await page.goto("/verificar?token=x.y.z")) },
  { name: "recuperar", open: async (page) => void (await page.goto("/recuperar")) },
  {
    name: "recuperar: contraseña nueva",
    open: async (page) => void (await page.goto("/recuperar?token=x")),
  },
  { name: "404", open: async (page) => void (await page.goto("/invitacion/no/existe")) },
];

for (const scheme of ["light", "dark"] as const) {
  test.describe(`a11y.axe-pages (${scheme})`, () => {
    test.use({ colorScheme: scheme });
    for (const { name, open } of PAGES) {
      test(name, async ({ page }) => {
        await open(page);
        await expect(page.locator("html")).toHaveClass(new RegExp(scheme));
        expect(await violations(page)).toEqual([]);
      });
    }
  });
}

/** Mismas comprobaciones en las pantallas con sesión: una cuenta nueva por tema. */
const SIGNED_IN = { light: "luz@foco.test", dark: "noche@foco.test" } as const;

for (const scheme of ["light", "dark"] as const) {
  test.describe(`a11y.axe-pages con sesión (${scheme})`, () => {
    test.use({ colorScheme: scheme });
    test("crear workspace, Mis tareas y Compartido conmigo", async ({ page }) => {
      const check = async (where: string) => {
        await expect(page.locator("html")).toHaveClass(new RegExp(scheme));
        expect(await violations(page), where).toEqual([]);
      };
      const email = SIGNED_IN[scheme];
      await signUp(page, email);
      await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
      await page.getByRole("button", { name: "Confirmar mi email" }).click();
      await page.waitForURL("**/w/nuevo");
      await check("/w/nuevo");
      await page.getByRole("button", { name: "Crear workspace" }).click();
      await expect(
        page.getByText("Escribe un nombre de 1 a 80 caracteres, en una línea."),
      ).toBeVisible();
      await check("/w/nuevo con errores");
      await page.getByLabel("Nombre").fill(scheme === "light" ? "Taller Luz" : "Taller Noche");
      await expect(page.getByRole("status").filter({ hasText: "/w/taller" })).toBeVisible();
      await check("/w/nuevo con sugerencia");
      await page.getByRole("button", { name: "Crear workspace" }).click();
      await page.waitForURL("**/ajustes/personas?nuevo=1");
      await check("personas tras crear");
      await page.getByRole("button", { name: "Enviar invitación" }).click();
      await expect(page.getByText("Escribe un email válido.")).toBeVisible();
      await check("personas con error");
      await page.getByLabel("Email", { exact: true }).fill(`invitada-${scheme}@foco.test`);
      await page.getByRole("button", { name: "Enviar invitación" }).click();
      await expect(page.getByText("Pendientes · 1")).toBeVisible();
      await check("personas con una invitación");
      await page.getByRole("link", { name: "General" }).click();
      await page.waitForURL("**/ajustes/general");
      await check("general");
      await page.getByRole("link", { name: "Propiedad" }).click();
      await page.waitForURL("**/ajustes/propiedad");
      await check("propiedad sin admins");
      await page.goto("/me");
      await check("/me");
      await page.goto("/compartido");
      await check("/compartido");
      await page.goto("/w/nuevo");
      await check("/w/nuevo con vuelta");
    });
  });
}

test.describe("a11y.touch-targets", () => {
  for (const width of [375, 1024]) {
    test(`botones e inputs de las pantallas de cuenta: al menos 44 px de alto a ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [
        "/registro",
        "/entrar",
        "/verificar",
        "/verificar?token=x.y.z",
        "/recuperar",
        "/recuperar?token=x",
      ]) {
        await page.goto(path);
        // Botones, inputs y enlaces sueltos (los que van dentro de una frase quedan exentos).
        const controls = page.locator("main button, main input, main a:not(p a)");
        expect(await controls.count()).toBeGreaterThan(0);
        for (const control of await controls.all()) {
          const box = await control.boundingBox();
          expect(
            box?.height,
            `${path}: ${await control.evaluate((e) => e.outerHTML)}`,
          ).toBeGreaterThanOrEqual(44);
        }
      }
    });
  }
});
