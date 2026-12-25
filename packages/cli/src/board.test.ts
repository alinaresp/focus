// Número de tareas que enseñan `board show` y `board watch` en cada columna.
import { expect, test } from "bun:test";
import { countOf } from "./board";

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
