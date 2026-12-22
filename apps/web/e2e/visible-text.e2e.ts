// i18n.no-literal-text-in-components: el comprobador de texto visible detecta texto que no sale de
// es.json, también el que llega por una variable o en una etiqueta accesible, y admite los datos
// marcados con data-user-content.
import { expect, test } from "./support/test";
import { fromCatalog, textOutsideCatalog } from "./support/visible-text";

test("detecta texto suelto en el contenido y en las etiquetas accesibles", async ({ page }) => {
  await page.goto("/verificar");
  await page.evaluate(() => {
    const label = "Pulsa aquí"; // como si llegara por una variable
    document.body.insertAdjacentHTML(
      "beforeend",
      `<p>${label}</p><button type="button" aria-label="Pulsar esto"></button>` +
        `<p data-user-content>Angel Martín</p><p>No encontramos esto</p>` +
        `<p hidden>Oculto</p><p style="visibility:hidden">Invisible</p>` +
        `<div style="display:contents"><span style="display:contents">Siguiente</span></div>` +
        `<input type="submit" value="Enviar">` +
        `<span id="oculta" hidden>Borrar todo</span><button type="button" aria-labelledby="oculta">x</button>` +
        `<span id="dato" data-user-content hidden>Ada</span><p aria-describedby="dato">No encontramos esto</p>`,
    );
  });
  expect(await textOutsideCatalog(page)).toEqual([
    "Pulsa aquí",
    "Siguiente",
    "x",
    "Pulsar esto",
    "Borrar todo",
    "Enviar",
  ]);
});

test("los mensajes con argumentos y la plantilla del título se reconocen", () => {
  expect(fromCatalog("Confirma tu email · Foco")).toBe(true);
  expect(fromCatalog("Hola · Foco")).toBe(false);
  expect(fromCatalog("No encontramos esto")).toBe(true);
  expect(fromCatalog("No encontramos esto ni aquello")).toBe(false);
});
