// i18n.no-literal-text-in-components: el comprobador de texto visible detecta texto que no sale de
// es.json, también el que llega por una variable o en una etiqueta accesible, y admite los datos
// marcados con data-user-content.
import { expect, test } from "@playwright/test";
import { fromCatalog, textOutsideCatalog } from "./support/visible-text";

test("detecta texto suelto en el contenido y en las etiquetas accesibles", async ({ page }) => {
  await page.goto("/verificar");
  await page.evaluate(() => {
    const label = "Guardar"; // como si llegara por una variable
    document.body.insertAdjacentHTML(
      "beforeend",
      `<p>${label}</p><button type="button" aria-label="Cerrar"></button>` +
        `<p data-user-content>Angel Martín</p><p>No encontramos esto</p>` +
        `<p hidden>Oculto</p><p style="visibility:hidden">Invisible</p>` +
        `<div style="display:contents"><span style="display:contents">Siguiente</span></div>` +
        `<input type="submit" value="Enviar">`,
    );
  });
  expect(await textOutsideCatalog(page)).toEqual(["Guardar", "Siguiente", "Cerrar", "Enviar"]);
});

test("los mensajes con argumentos y la plantilla del título se reconocen", () => {
  expect(fromCatalog("Confirma tu email · Foco")).toBe(true);
  expect(fromCatalog("Hola · Foco")).toBe(false);
  expect(fromCatalog("No encontramos esto")).toBe(true);
  expect(fromCatalog("No encontramos esto ni aquello")).toBe(false);
});
