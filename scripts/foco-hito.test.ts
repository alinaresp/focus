// repo.task-gate, del lado del workflow: .claude/workflows/foco-hito.js se detiene donde debe y no pide
// subir nada sin permiso. Los agentes son dobles que responden según su etiqueta.
import { expect, test } from "bun:test";
import { join } from "node:path";

const source = await Bun.file(join(import.meta.dir, "../.claude/workflows/foco-hito.js")).text();
type Reply = Record<string, unknown> | null;
type Options = { label: string; agentType: string; schema: object };

/** Ejecuta el workflow; `replies` cambia la respuesta de los agentes cuya etiqueta empieza así. */
async function run(
  args: unknown,
  replies: Record<string, Reply | Reply[]> = {},
  tasks = ["F2-T13", "F2-T14"],
) {
  const calls: (Options & { prompt: string })[] = [];
  const pending = [...tasks];
  const read = { exitCode: 0, text: "", authorOnly: "", productDoubt: "" };
  const work = { outcome: "ok", summary: "", testChanges: "", productDoubt: "", ref: "" };
  const usual: Record<string, () => Reply> = {
    estado: () => ({
      ...read,
      text: JSON.stringify({ branch: "fase-2/hito-3", clean: true, pending, prAllowed: true }),
    }),
    leer: () => read,
    codex: () => read,
    CI: () => read,
    commit: () => {
      pending.shift();
      return { ...work, ref: "abc" };
    },
    abrir: () => ({ ...work, ref: "https://example.invalid/1" }),
  };
  let spent = 0;
  const budget = { spent: () => spent };
  const agent = async (prompt: string, options: Options) => {
    calls.push({ ...options, prompt });
    spent += 1000;
    const step = options.label.split(" ")[0]!;
    const base = usual[step]?.() ?? work;
    if (!(step in replies)) return base;
    const reply = replies[step];
    const chosen = Array.isArray(reply) ? (reply.length > 1 ? reply.shift() : reply[0]) : reply;
    return chosen ? { ...base, ...chosen } : null;
  };
  const body = source.replace("export const meta", "const meta");
  const workflow = new Function(
    "args",
    "agent",
    "budget",
    "log",
    "phase",
    `return (async () => {${body}})()`,
  );
  const result = (await workflow(
    args,
    agent,
    budget,
    () => {},
    () => {},
  )) as Record<string, unknown>;
  return { result, steps: calls.map(({ label }) => label.split(" ")[0]), calls };
}

test("sin argumentos hace una tarea y no sube nada", async () => {
  const { result, steps, calls } = await run(undefined);
  expect(result["result"]).toBe("hecho");
  expect(result["done"]).toHaveLength(1);
  expect(steps).not.toContain("abrir");
  expect(new Set(calls.map(({ agentType }) => agentType))).toEqual(new Set(["Explore", "coder"]));
});

test("solo `pr: true` abre el PR, después de todo el hito", async () => {
  for (const pr of ["true", 1, "sí"])
    expect((await run({ todas: true, pr })).steps).not.toContain("abrir");
  const { result, steps } = await run('{"pr":true}');
  expect(steps.filter((step) => step === "commit")).toHaveLength(2);
  expect(steps.slice(-2)).toEqual(["abrir", "CI"]);
  expect(result["url"]).toBe("https://example.invalid/1");
});

test("sin el permiso del autor, `pr: true` no empieza nada", async () => {
  const text = JSON.stringify({ branch: "b", clean: true, pending: ["F2-T13"], prAllowed: false });
  const { result, steps } = await run({ pr: true }, { estado: { text } });
  expect(result["why"]).toContain("allow-pr");
  expect(steps).toEqual(["estado"]);
});

test("con P0 o P1 no hay commit: cuatro rondas y se detiene", async () => {
  const codex = [1, 2, 3, 4].map((n) => ({ exitCode: 10, text: `- [P1] Falla ${n} — a.ts:${n}` }));
  const { result, steps } = await run({}, { codex });
  expect(result["result"]).toBe("detenido");
  expect(steps.filter((step) => step === "codex")).toHaveLength(4);
  expect(steps).not.toContain("commit");
});

test("si Codex repite el mismo P1, no gasta más rondas", async () => {
  const codex = [7, 9].map((n) => ({ exitCode: 10, text: `- [P1] Igual — a.ts:${n}-${n + 2}` }));
  const { result, steps } = await run({}, { codex });
  expect(result["why"]).toContain("repite");
  expect(steps.filter((step) => step === "codex")).toHaveLength(2);
});

test("una tarea limpia usa seis agentes más el estado inicial, con un esquema por agente", async () => {
  const { steps, calls } = await run({});
  expect(steps).toEqual(["estado", "leer", "rojo", "verde", "codex", "commit", "estado"]);
  expect(new Set(calls.map(({ schema }) => schema)).size).toBe(2);
});

test.each(['""', "''", " ", "—"])(
  "un campo que dice %p está vacío: no detiene nada",
  async (empty) => {
    const { result } = await run({}, { leer: { authorOnly: empty, productDoubt: empty } });
    expect(result["result"]).toBe("hecho");
  },
);

test("quien prepara la tarea sabe que una decisión técnica no es del autor", async () => {
  const { calls } = await run({});
  const leer = calls.find(({ label }) => label.startsWith("leer"))!;
  expect(JSON.stringify(leer.schema)).toContain("Una decisión técnica no lo es");
});

test("la nota de quien lo lanza llega a quien lee, escribe los tests y escribe el código", async () => {
  const { calls } = await run({ nota: "Compila en runners" });
  for (const step of ["leer", "rojo", "verde"]) {
    expect(calls.find(({ label }) => label.startsWith(step))!.prompt).toContain(
      "Compila en runners",
    );
  }
});

test("con tope de tokens, se para entre tareas y lo dice", async () => {
  const { result, steps } = await run({ todas: true, tope: 2000 });
  expect(result["why"]).toContain("tope");
  expect(steps.filter((step) => step === "commit")).toHaveLength(1);
});

test("tests cambiados: los juzga otro agente y solo entonces revisa Codex", async () => {
  const codex = [{ exitCode: 20, text: "-expect" }, { exitCode: 0 }];
  expect((await run({}, { codex })).steps.slice(4, 8)).toEqual([
    "codex",
    "vigilar",
    "codex",
    "commit",
  ]);
  const weakened = await run({}, { codex: { exitCode: 20 }, vigilar: { outcome: "failed" } });
  expect(weakened.result["why"]).toContain("debilitado");
  expect(weakened.steps).not.toContain("commit");
});

test.each([
  ["árbol con cambios", "estado", { text: '{"branch":"b","clean":false,"pending":["F2-T13"]}' }],
  ["estado ilegible", "estado", { text: "no sé" }],
  ["duda de producto", "leer", { productDoubt: "¿?" }],
  ["tarea del autor", "leer", { authorOnly: "un teléfono" }],
  ["tests que no fallan", "rojo", { outcome: "failed" }],
  ["comprobaciones en rojo", "verde", { outcome: "failed" }],
  ["Codex no disponible", "codex", { exitCode: 1, text: "sin sesión" }],
  ["un agente que cae", "verde", null],
])("se detiene sin commit: %s", async (_name, step, reply) => {
  const { result, steps } = await run({ pr: true }, { [step]: reply });
  expect(result["result"]).toBe("detenido");
  expect(steps).not.toContain("commit");
  expect(steps).not.toContain("abrir");
});
