// trash.hidden-everywhere (API): hoy ningún procedimiento lista ni devuelve tareas. Este test es la
// alarma: cuando aparezca un router nuevo, falla hasta que se añada aquí la comprobación de que no
// muestra tareas en la papelera (TESTING-ADVERSARIAL §4.11, el test crece con cada cliente).
import { expect, test } from "bun:test";
import { appRouter } from "./router";

/** Routers comprobados: ninguno lee tareas. */
const CHECKED = ["invitations", "people", "session", "workspaces"];

test("trash.hidden-everywhere: todo router de la API está revisado", () => {
  expect(Object.keys(appRouter._def.record).sort()).toEqual(CHECKED);
});
