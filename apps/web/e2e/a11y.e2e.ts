// a11y.axe-pages: las pantallas de cuenta sin violaciones de axe (WCAG 2.2 AA), en claro y en
// oscuro, también con errores a la vista.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";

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
      // Más de veinte análisis seguidos: en una máquina cargada pasan de los 30 s de serie.
      test.setTimeout(90_000);
      const check = async (where: string) => {
        // Al cambiar de página React quita el título anterior unos milisegundos antes de poner el suyo.
        await expect(page).toHaveTitle(/./);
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
      // Barra lateral: crear un proyecto y un tablero, con formularios y acciones a la vista.
      const nav = page.getByRole("navigation", { name: "Navegación principal" });
      await nav.getByRole("button", { name: "Nuevo proyecto" }).click();
      await check("/me con el formulario de proyecto");
      await nav.getByLabel("Nombre del proyecto").fill("Web");
      await nav.getByRole("button", { name: "Crear", exact: true }).click();
      await page.waitForURL("**/p/web");
      await check("proyecto sin tableros");
      await nav.getByRole("button", { name: "Acciones de Web" }).click();
      await check("acciones de un proyecto");
      await nav.getByRole("button", { name: "Nuevo tablero" }).click();
      await nav.getByLabel("Nombre del tablero").fill("Sprint");
      await nav.getByRole("button", { name: "Crear", exact: true }).click();
      await page.waitForURL("**/p/web/b/sprint");
      await check("tablero vacío");
      const todo = page.getByRole("region", { name: /Por hacer/ });
      await todo.getByRole("button", { name: "Nueva tarea en Por hacer" }).click();
      await page.getByLabel("Título de la tarea").fill("Primera");
      await page.getByLabel("Título de la tarea").press("Enter");
      await expect(todo.getByRole("heading", { name: "Primera" })).toBeVisible();
      await check("tablero con una tarjeta y el alta abierta");
      await todo.getByRole("button", { name: "Acciones de la columna Por hacer" }).click();
      await check("tablero con las acciones de una columna");
      await page.keyboard.press("Escape");
      const card = todo.getByRole("button", { name: /^Acciones de [A-Z]+-1$/ });
      await card.click();
      await check("tablero con las acciones de una tarjeta");
      await page.getByRole("button", { name: "Mover a…" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await check("diálogo Mover a");
      await page.keyboard.press("Escape");
      await expect(card).toBeFocused();
      await page.goto("/ajustes/atajos");
      await check("/ajustes/atajos");
      await page.goBack();
      await nav.getByRole("link", { name: "Papelera" }).click();
      await page.waitForURL("**/papelera");
      await expect(page.getByText("La papelera está vacía")).toBeVisible();
      await check("papelera vacía");
      await page.goBack();
      // Tablet: barra de iconos y el árbol en un panel; móvil: barra superior.
      await page.setViewportSize({ width: 800, height: 900 });
      await page.getByRole("button", { name: "Proyectos", exact: true }).click();
      await expect(page.getByRole("link", { name: "Sprint" })).toBeVisible();
      await check("tablero en tablet con el panel de proyectos");
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto("/me");
      await page.getByRole("button", { name: "Mostrar proyectos" }).click();
      await check("/me en móvil con los proyectos");
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto("/ajustes/cuenta");
      await check("/ajustes/cuenta");
      await page.getByRole("button", { name: /^Tu cuenta, / }).click();
      await check("menú de la cuenta");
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
