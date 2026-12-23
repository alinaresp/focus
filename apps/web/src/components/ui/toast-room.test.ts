import { expect, test } from "bun:test";
import { addToast } from "./toast-room";

const toast = (id: number, leaving = false) => ({ id, leaving });
const ids = (items: readonly { id: number }[]) => items.map((item) => item.id);

test("con tres avisos a la vista, uno nuevo quita el más antiguo", () => {
  expect(ids(addToast([toast(1), toast(2)], toast(3)))).toEqual([1, 2, 3]);
  expect(ids(addToast([toast(1), toast(2), toast(3)], toast(4)))).toEqual([2, 3, 4]);
});

test("el que se está yendo no quita su sitio a uno que aún ofrece «Deshacer»", () => {
  expect(ids(addToast([toast(1), toast(2), toast(3, true)], toast(4)))).toEqual([1, 2, 3, 4]);
});
