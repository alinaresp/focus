// Un tablero con más tareas de las que se enseñan (F2-T14p): con teclado, una tarjeta también pasa de
// lo que se ve, y el foco no se pierde con ella (DESIGN-SYSTEM §7).
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { setUpBoard } from "./support/board";
import { sql } from "./support/sql";
import { expect, test } from "./support/test";

interface Board {
  columns: { id: string; name: string; hidden: number }[];
  tasks: { id: string; key: string; title: string; columnId: string }[];
}

test("task.list-large-board: Alt+↓ y «Mover a» pasan del borde de lo que se enseña", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { url, boardId, workspaceId } = await setUpBoard(page, "nagore@foco.test", "NAG");
  const read = () => query<Board>(page, "tasks.list", { boardId });
  const { id: columnId, name } = (await read()).columns[0]!;
  // Más de mil, detrás de las del tablero de partida.
  sql(`
    INSERT INTO tasks (workspace_id, number, board_id, column_id, title, position)
    SELECT '${workspaceId}', 1000 + n, '${boardId}', '${columnId}', 'Fila ' || n,
      'b00' || lpad(n::text, 4, '0') || '1' FROM generate_series(1, 1100) n;
    UPDATE organization SET next_task_number = 3000 WHERE id = '${workspaceId}';`);
  await page.goto(url);
  const column = page.getByRole("region", { name: `Columna ${name}`, exact: true });
  const cards = column.getByRole("heading", { level: 3 });
  const status = page.locator("output").filter({ has: page.locator("ul") });
  const add = column.getByRole("button", { name: `Nueva tarea en ${name}` });
  await expect(column).toContainText("Se muestran 1000 de");
  const { tasks } = await read();
  const shown = tasks.filter((task) => task.columnId === columnId);
  const [last, middle] = [shown.at(-1)!, shown.at(-3)!];
  const menuOf = (task: { id: string }) =>
    page.locator(`[data-task-id="${task.id}"]`).getByRole("button");

  await menuOf(last).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(status).toContainText(`${last.key} movida a ${name}`);
  // Baja un sitio: la que no se enseñaba ocupa el último que se ve.
  const next = `Fila ${Number(last.title.slice("Fila ".length)) + 1}`;
  await expect(cards.last()).toHaveText(next);
  await expect(menuOf(last)).toHaveCount(0);
  await expect(add).toBeFocused();

  // Repetido desde ahí no se lleva otra tarjeta.
  await page.keyboard.press("Alt+ArrowDown");
  await expect(cards.last()).toHaveText(next);

  await menuOf(middle).focus();
  await page.keyboard.press("m");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Abajo" }).check();
  await dialog.getByRole("button", { name: "Mover", exact: true }).click();
  await expect(status).toContainText(`${middle.key} movida a ${name}`);
  await expect(menuOf(middle)).toHaveCount(0);
  await expect(add).toBeFocused();

  // Se mueve, pero la relectura falla: la tarjeta sigue pintada. Al volver la red se va, y el foco no.
  const edge = (await read()).tasks.filter((task) => task.columnId === columnId).at(-1)!;
  await page.route(/tasks\.list/, (route) => route.abort());
  await menuOf(edge).focus();
  const sent = page.waitForResponse(/tasks\.move/);
  const failed = page.waitForEvent("requestfailed", (request) => /tasks\.list/.test(request.url()));
  await page.keyboard.press("Alt+ArrowDown");
  await sent;
  await failed;
  await expect(menuOf(edge)).toBeFocused();
  await page.unroute(/tasks\.list/);
  await mutate(page, "tasks.update", { taskId: shown[0]!.id, changes: { title: "Primera" } });
  // Tras un fallo, la siguiente lectura espera unos segundos.
  await expect(menuOf(edge)).toHaveCount(0, { timeout: 20_000 });
  await expect(add).toBeFocused();
  expect(await violations(page)).toEqual([]);
});
