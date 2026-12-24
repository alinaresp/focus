// trash.hidden-everywhere (API): es la alarma de los routers. Cuando aparece uno nuevo, falla hasta
// que se revisa si lista o devuelve tareas y se cubre su caso (TESTING-ADVERSARIAL §4.11, el test
// crece con cada cliente). `tasks.get` sí alcanza una tarea en la papelera, para `/t/<clave>`, y la da
// de solo lectura (get.test.ts). Los listados `tasks.list` y `tasks.mine` nunca: los cubren
// work.test.ts por HTTP y list.test.ts y mine.test.ts en el núcleo. Los demás no leen tareas o, al
// escribir, devuelven solo ids y contadores.
// `focus` cuenta sus minutos sin clave ni título (focus/stats.test.ts y focus/status.test.ts).
// `tasks.destinations` da un conflicto con una de la papelera (destinations.test.ts).
// `trash.list` es la vista de papelera, el único listado que la muestra (trash/list.test.ts).
import { expect, test } from "bun:test";
import { appRouter } from "./router";

/** Routers revisados. */
const CHECKED = [
  "boards",
  "checklists",
  "columns",
  "focus",
  "folders",
  "invitations",
  "people",
  "projects",
  "session",
  "tags",
  "tasks",
  "tokens",
  "trash",
  "workspaces",
];

test("trash.hidden-everywhere: todo router de la API está revisado", () => {
  expect(Object.keys(appRouter._def.record).sort()).toEqual(CHECKED);
});
