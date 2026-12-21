// i18n.no-literal-text-in-components: todo texto visible de una página (y sus etiquetas
// accesibles) sale de messages/es.json. Lo que es dato (de una persona, de un email, una fecha
// formateada) va dentro de un elemento con `data-user-content`. Mira el resultado renderizado,
// así que también ve el texto que llega por una variable.
import type { Page } from "@playwright/test";
import messages from "../../messages/es.json" with { type: "json" };

function flatten(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(flatten);
  return [];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Un mensaje como patrón: `{arg}` y los bloques ICU valen cualquier texto; `%s` (plantilla del
 * título) vale otro mensaje del catálogo. */
function pattern(message: string): RegExp {
  let source = "";
  let depth = 0;
  for (const part of message.split(/([{}])/)) {
    if (part === "{") {
      if (depth === 0) source += "(?:.+?)";
      depth += 1;
    } else if (part === "}") {
      depth -= 1;
    } else if (depth === 0) {
      source += escape(part).replace("%s", "(?<inner>.+)");
    }
  }
  return new RegExp(`^${source}$`, "s");
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const PATTERNS = flatten(messages).map((message) => pattern(normalize(message)));

export function fromCatalog(text: string): boolean {
  return PATTERNS.some((regex) => {
    const match = regex.exec(text);
    if (match === null) return false;
    const inner = match.groups?.["inner"];
    return inner === undefined || fromCatalog(inner);
  });
}

/** Textos visibles de la página que no salen del catálogo. */
export async function textOutsideCatalog(page: Page): Promise<string[]> {
  const texts = await page.evaluate(() => {
    const found: string[] = [];
    const isData = (element: Element) =>
      element.closest("[data-user-content], script, style, noscript, template") !== null;
    // Visible = el propio texto ocupa sitio en pantalla y no está oculto por `visibility`. Se mide
    // el texto y no su elemento: un envoltorio con `display: contents` no tiene caja pero su texto
    // sí se ve.
    const range = document.createRange();
    const rendered = (node: Node, element: Element) => {
      range.selectNodeContents(node);
      return (
        range.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible"
      );
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const element = node.parentElement;
      const text = node.textContent?.replace(/\s+/g, " ").trim() ?? "";
      if (text === "" || element === null || isData(element) || !rendered(node, element)) continue;
      found.push(text);
    }
    for (const element of document.querySelectorAll(
      "[aria-label], [title], [placeholder], [alt]",
    )) {
      if (isData(element)) continue;
      for (const name of ["aria-label", "title", "placeholder", "alt"]) {
        const value = element.getAttribute(name)?.trim();
        if (value) found.push(value);
      }
    }
    // Nombres y descripciones accesibles por referencia: cuentan aunque el elemento citado esté
    // oculto, porque el lector de pantalla los lee igual.
    for (const element of document.querySelectorAll("[aria-labelledby], [aria-describedby]")) {
      if (isData(element)) continue;
      for (const name of ["aria-labelledby", "aria-describedby"]) {
        for (const id of element.getAttribute(name)?.split(/\s+/) ?? []) {
          const target = id === "" ? null : document.getElementById(id);
          if (target === null || isData(target)) continue;
          const text = target.textContent?.replace(/\s+/g, " ").trim() ?? "";
          if (text !== "") found.push(text);
        }
      }
    }
    // Botones hechos con <input>: su etiqueta visible es el atributo `value`.
    for (const input of document.querySelectorAll<HTMLInputElement>(
      "input[type=submit], input[type=button], input[type=reset]",
    )) {
      if (!isData(input) && input.checkVisibility() && input.value.trim() !== "") {
        found.push(input.value.trim());
      }
    }
    if (document.title !== "") found.push(document.title);
    return found;
  });
  return texts.map(normalize).filter((text) => !fromCatalog(text));
}
