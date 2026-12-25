// web.error-pages: el último recurso no depende del marco que falló (ni traductor ni tema).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import messages from "../../messages/es.json";
import GlobalError from "./global-error";

test("web.error-pages: si falla el marco entero, sale en español y con salida", () => {
  const html = renderToStaticMarkup(<GlobalError />);
  expect(html).toContain('<html lang="es">');
  expect(html).toContain(`<h1 class="text-2xl font-semibold">${messages.pageError.title}</h1>`);
  expect(html).toContain('href="/"');
});
