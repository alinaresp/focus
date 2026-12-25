// web.account-settings: lo escrito mientras se guarda no se pierde ni se da por guardado.
import { expect, test } from "bun:test";
import { keepEdits } from "./keep-edits";

const sent = { name: " Ana ", handle: "Ana", timezone: "UTC" };
const saved = { name: "Ana", handle: "ana", timezone: "UTC" };

test("sin tocar nada, queda lo que se guardó, ya normalizado", () => {
  expect(keepEdits(saved, sent, { ...sent })).toEqual({ kept: saved, edited: false });
});

test("lo que cambió mientras se enviaba sigue ahí, y consta que falta guardarlo", () => {
  expect(keepEdits(saved, sent, { ...sent, name: "Ana Mar" })).toEqual({
    kept: { ...saved, name: "Ana Mar" },
    edited: true,
  });
});
