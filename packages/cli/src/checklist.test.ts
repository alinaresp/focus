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

test("renombrar y borrar: ítems y checklists, por su texto o su id", async () => {
  const { foco } = await s.loggedIn("member");
  const shown = async () => (await foco("task", "show", "FOC-4")).out;
  await foco("checklist", "add", "FOC-4", "Borrador");
  await foco("checklist", "item", "add", "FOC-4", "Borrador", "Uno");
  await foco("checklist", "item", "add", "FOC-4", "Borrador", "Dos");
  await foco("checklist", "item", "toggle", "FOC-4", "Dos");

  expect((await foco("checklist", "rename", "FOC-4", "borrador", "Definitiva")).out).toBe(
    "✔ FOC-4: checklist «Definitiva»\n",
  );
  // Cambiar el texto no lo desmarca.
  expect((await foco("checklist", "item", "rename", "FOC-4", "dos", "Segundo")).out).toBe(
    "✔ FOC-4: [x] Segundo\n",
  );
  expect(await shown()).toContain("Definitiva (1/2)\n  [ ] Uno\n  [x] Segundo\n");
  expect((await foco("checklist", "item", "delete", "FOC-4", "Uno")).out).toBe(
    "✔ FOC-4: ítem «Uno» borrado\n",
  );
  expect(await shown()).toContain("Definitiva (1/1)\n  [x] Segundo\n");
  for (const argv of [
    ["rename", "FOC-4", "Otra", "x"],
    ["delete", "FOC-4", "Otra"],
    ["item", "rename", "FOC-4", "Uno", "x"],
    ["item", "delete", "FOC-4", "Uno"],
  ]) {
    expect([argv, (await foco("checklist", ...argv)).code]).toEqual([argv, 5]);
  }
  expect((await foco("checklist", "rename", "FOC-4", "Definitiva", " ")).code).toBe(2);
});

test("borrar una checklist con ítems se confirma; sin nadie a quien preguntar, con --yes", async () => {
  const { foco } = await s.loggedIn("member");
  const make = async () => {
    await foco("checklist", "add", "FOC-5", "Vieja");
    await foco("checklist", "item", "add", "FOC-5", "Vieja", "Uno");
  };
  const there = async () => (await foco("task", "show", "FOC-5")).out.includes("Vieja");
  await make();
  const refused = await foco("checklist", "delete", "FOC-5", "Vieja");
  expect([refused.code, refused.err]).toEqual([2, expect.stringContaining("«Vieja», con su ítem")]);
  expect(await there()).toBe(true);

  let answer = false;
  const asked: string[] = [];
  const person = await s.loggedIn("member");
  person.io.interactive = true;
  person.io.confirm = async (message) => {
    asked.push(message);
    return answer;
  };
  expect((await person.foco("checklist", "delete", "FOC-5", "Vieja")).out).toBe(
    "No se ha borrado nada.\n",
  );
  expect(await there()).toBe(true);
  answer = true;
  expect((await person.foco("checklist", "delete", "FOC-5", "Vieja")).code).toBe(0);
  expect(asked).toEqual(["¿Borrar «Vieja», con su ítem?", "¿Borrar «Vieja», con su ítem?"]);
  expect(await there()).toBe(false);

  await make();
  expect((await foco("checklist", "delete", "FOC-5", "Vieja", "--yes")).out).toBe(
    "✔ FOC-5: checklist «Vieja» borrada\n",
  );
  expect(await there()).toBe(false);
  // Vacía, no hay nada que perder.
  await foco("checklist", "add", "FOC-5", "Vacía");
  expect((await foco("checklist", "delete", "FOC-5", "Vacía")).code).toBe(0);
});

test("un ítem añadido mientras se borra la checklist no se va con ella sin confirmarlo", async () => {
  const { foco } = await s.loggedIn("member");
  const person = await s.loggedIn("member");
  /** Otra persona añade un ítem cuando el borrado ya ha leído la tarea. */
  let typed = "";
  const send = person.io.fetch;
  person.io.fetch = async (request) => {
    if (request.url.includes("checklists.delete") && typed !== "") {
      await foco("checklist", "item", "add", "FOC-5", "Compartida", typed);
      typed = "";
    }
    return send(request);
  };
  await foco("checklist", "add", "FOC-5", "Compartida");

  typed = "Recién escrito";
  const empty = await person.foco("checklist", "delete", "FOC-5", "Compartida");
  expect([empty.code, empty.err]).toEqual([
    1,
    "✘ La checklist tiene ítems nuevos desde que la leíste. No se ha borrado: vuelve a intentarlo.\n",
  ]);
  person.io.interactive = true;
  person.io.confirm = async () => true;
  typed = "Otro más";
  expect((await person.foco("checklist", "delete", "FOC-5", "Compartida")).code).toBe(1);
  expect((await foco("task", "show", "FOC-5")).out).toContain("Compartida (0/2)");
  // Con --yes ya se ha dicho que con lo que tenga.
  typed = "Y otro";
  expect((await person.foco("checklist", "delete", "FOC-5", "Compartida", "--yes")).code).toBe(0);
  // También si estaba vacía al leerla.
  await foco("checklist", "add", "FOC-5", "Compartida");
  typed = "Al final";
  expect((await person.foco("checklist", "delete", "FOC-5", "Compartida", "--yes")).code).toBe(0);
});
