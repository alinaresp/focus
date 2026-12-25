import { afterAll, beforeAll, expect, test } from "bun:test";
import { setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp();
});
afterAll(() => s.tearDown());

test("checklists: crear, añadir, marcar y desmarcar por el texto", async () => {
  const { foco } = await s.loggedIn("member");
  expect((await foco("checklist", "add", "FOC-1", "Antes de publicar")).out).toBe(
    "✔ FOC-1: checklist «Antes de publicar»\n",
  );
  for (const text of ["Revisar textos", "--json", "Probar; rm -rf /"]) {
    const { code } = await foco(
      ...["checklist", "item", "add", "FOC-1", "antes de publicar", "--", text],
    );
    expect(code).toBe(0);
  }
  expect((await foco("checklist", "item", "toggle", "FOC-1", "revisar textos")).out).toBe(
    "✔ FOC-1: [x] Revisar textos\n",
  );
  const { out } = await foco("task", "show", "FOC-1");
  expect(out).toContain(
    "Antes de publicar (1/3)\n  [x] Revisar textos\n  [ ] --json\n  [ ] Probar; rm -rf /\n",
  );
  expect((await foco("checklist", "item", "toggle", "FOC-1", "Revisar textos")).out).toContain(
    "[ ]",
  );
  expect((await foco("task", "show", "FOC-1")).out).toContain("Antes de publicar (0/3)");
});

test("lo que no está, lo repetido y lo que no se puede escribir", async () => {
  const { foco } = await s.loggedIn("member");
  await foco("checklist", "add", "FOC-2", "Lista");
  for (let i = 0; i < 2; i += 1) await foco("checklist", "item", "add", "FOC-2", "Lista", "Igual");
  const twice = await foco("checklist", "item", "toggle", "FOC-2", "Igual");
  expect([twice.code, twice.err]).toEqual([2, expect.stringMatching(/«[\da-f-]{36}», «/)]);
  const id = /«([\da-f-]{36})»/.exec(twice.err)![1]!;
  expect((await foco("checklist", "item", "toggle", "FOC-2", id)).code).toBe(0);
  const missing = await foco("checklist", "item", "add", "FOC-2", "Otra", "x");
  expect([missing.code, missing.err]).toEqual([5, expect.stringContaining("Hay: Lista.")]);
  expect((await foco("checklist", "add", "FOC-2", " ")).code).toBe(2);
  expect((await foco("checklist", "add", "OTR-1", "x")).code).toBe(5);
  const reader = await s.loggedIn("member", ["read"]);
  for (const argv of [
    ["add", "FOC-2", "x"],
    ["item", "add", "FOC-2", "Lista", "x"],
    ["item", "toggle", "FOC-2", id],
  ]) {
    expect((await reader.foco("checklist", ...argv)).code).toBe(4);
  }
});
