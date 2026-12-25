// Número de tareas que enseñan `board show` y `board watch` en cada columna.
import { expect, test } from "bun:test";
import { countOf, fitTasks } from "./board";

const column = (shown: number, hidden: number) => ({
  columnId: crypto.randomUUID(),
  name: "Hecho",
  category: "done",
  hidden,
  tasks: Array.from({ length: shown }, (_, i) => ({
    taskId: crypto.randomUUID(),
    key: `FOC-${i + 1}`,
    title: "Una",
    priority: "none",
    dueDate: null,
    dueTime: null,
    dueGroup: "none" as const,
    assignees: [],
  })),
});

test("dice cuántas hay de verdad, también las que no se muestran", () => {
  expect(countOf(column(3, 0))).toBe("3");
  expect(countOf(column(0, 0))).toBe("0");
  expect(countOf(column(400, 800))).toBe("400 de 1200");
});

test("lo que cabe se reparte entre las columnas, y lo que no, se cuenta", () => {
  const board = [column(10, 0), column(1, 0), column(0, 0), column(10, 5)];
  const counts = (room: number) => fitTasks(board, room).map(countOf);
  expect(counts(100)).toEqual(["10", "1", "0", "10 de 15"]);
  expect(counts(7)).toEqual(["3 de 10", "1", "0", "3 de 15"]);
  expect(counts(2)).toEqual(["1 de 10", "1", "0", "0 de 15"]);
  for (const none of [0, -5]) {
    expect(counts(none)).toEqual(["0 de 10", "0 de 1", "0", "0 de 15"]);
  }
  // Las primeras de cada una.
  expect(fitTasks(board, 3)[0]!.tasks.map(({ key }) => key)).toEqual(["FOC-1"]);
});
