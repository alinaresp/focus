// ws.latency-p95-under-500ms (criterio C1, PRD §19.1): dos sesiones de verdad, una cambia el tablero
// por HTTP contra la web y la otra escucha el WebSocket del worker. Se mide cada operación desde que
// se envía hasta que llega su evento y, de paso, su ida y vuelta en la web (PRD §18, 200 ms).
import type { Page } from "@playwright/test";
import { linkFromMailbox, signIn, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { WORKER_WS_URL } from "./support/env";
import { expect, test } from "./support/test";

const EMAIL = "celia@foco.test";
const OPERATIONS = 100;
const START = "Empieza la medida";

interface Received {
  type: string;
  title: string | undefined;
  at: number;
}
type Heard = typeof globalThis & { focoHeard?: Received[] };

/** Escucha un canal desde la página y anota cuándo llega cada evento. El instante es el de un reloj que
 * no salta aunque se corrija la hora, y vale entre páginas. */
const listen = (page: Page, channel: string) =>
  page.evaluate(
    ({ url, name }) =>
      new Promise<void>((resolve) => {
        const heard: Received[] = [];
        // Un evento puede reentregarse (TRD §7): cuenta la primera vez.
        const seen = new Set<string>();
        (globalThis as Heard).focoHeard = heard;
        const socket = new WebSocket(url);
        socket.addEventListener("message", ({ data }) => {
          const at = performance.timeOrigin + performance.now();
          const message = JSON.parse(String(data)) as {
            t: string;
            event?: { id: string; type: string; payload: { title?: string } };
          };
          if (message.t === "ready") socket.send(JSON.stringify({ t: "sub", channel: name }));
          if (message.t === "ready") setInterval(() => socket.send('{"t":"ping"}'), 25_000);
          if (message.t === "subscribed") resolve();
          const { event } = message;
          if (event === undefined || seen.has(event.id)) return;
          seen.add(event.id);
          heard.push({ type: event.type, title: event.payload.title, at });
        });
      }),
    { url: WORKER_WS_URL, name: channel },
  );
/** Lo recibido después del cambio que marca el comienzo: los eventos de la preparación pueden llegar
 * ya suscritos. */
const heard = async (page: Page) => {
  const all = await page.evaluate(() => (globalThis as Heard).focoHeard!);
  const start = all.findIndex(({ type, title }) => type === "task.updated" && title === START);
  return start === -1 ? null : all.slice(start + 1);
};

/** Una mutación con el `fetch` de la página: cuándo salió y cuánto tardó la respuesta. */
const send = (page: Page, path: string, input: object) =>
  page.evaluate(
    async ({ url, body }) => {
      const at = performance.timeOrigin + performance.now();
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      const text = await response.text();
      return {
        at,
        took: performance.timeOrigin + performance.now() - at,
        status: response.status,
        text,
      };
    },
    { url: `/api/trpc/${path}`, body: JSON.stringify(input) },
  );

/** Percentil por rango más cercano: el valor que no superan el `p` % de las medidas. */
const percentile = (values: readonly number[], p: number) =>
  values.toSorted((a, b) => a - b)[Math.ceil((values.length * p) / 100) - 1]!;

test("ws.latency-p95-under-500ms: un cambio llega a otra sesión", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await signUp(page, EMAIL);
  await page.goto(await linkFromMailbox(page, EMAIL, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Prisa", key: "PRI" });
  const [workspace] = await query<{ workspaceId: string }[]>(page, "workspaces.list");
  const { projectId } = await mutate<{ projectId: string }>(page, "projects.create", {
    workspaceId: workspace!.workspaceId,
    name: "Obra",
  });
  const { boardId } = await mutate<{ boardId: string }>(page, "boards.create", {
    projectId,
    name: "Tablero",
  });
  const { columns } = await query<{ columns: { id: string }[] }>(page, "tasks.list", { boardId });
  const { taskId } = await mutate<{ taskId: string }>(page, "tasks.create", {
    boardId,
    title: "La que se mueve",
  });

  // Otra sesión de la cuenta, en otro navegador.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/entrar");
  expect(await signIn(other, EMAIL)).toBe(200);
  await listen(other, `board:${boardId}`);
  await mutate(page, "tasks.update", { taskId, changes: { title: START } });
  await expect.poll(() => heard(other), { timeout: 15_000 }).toEqual([]);

  // Las tres operaciones de tablero más comunes, una detrás de otra.
  const kinds = [
    { path: "tasks.create", type: "task.created" },
    { path: "tasks.move", type: "task.moved" },
    { path: "tasks.update", type: "task.updated" },
  ] as const;
  const inputs = [
    (n: number) => ({ boardId, title: `Tarea ${n}` }),
    (n: number) => ({ taskId, columnId: columns[1 + (n % 2)]!.id }),
    (n: number) => ({ taskId, changes: { title: `Título ${n}` } }),
  ];
  const sent: { type: string; at: number; took: number }[] = [];
  for (let n = 0; n < OPERATIONS; n++) {
    const { path, type } = kinds[n % 3]!;
    const { at, took, status, text } = await send(page, path, inputs[n % 3]!(n));
    expect(status, `${path}: ${text}`).toBe(200);
    sent.push({ type, at, took });
  }
  // Con margen: si van tarde, que lo diga la medida y no esta espera.
  await expect.poll(async () => (await heard(other))?.length, { timeout: 30_000 }).toBe(OPERATIONS);

  // Cada operación emite un evento y se confirman en orden: el n-ésimo es de la n-ésima.
  const received = (await heard(other)) ?? [];
  expect(received.map((event) => event.type)).toEqual(sent.map(({ type }) => type));
  const latency = received.map((event, n) => event.at - sent[n]!.at);
  const roundTrip = sent.map(({ took }) => took);
  const summary = (values: number[]) =>
    [percentile(values, 50), percentile(values, 95), Math.max(...values)]
      .map((ms, n) => `${["p50", "p95", "máx."][n]} ${ms.toFixed(0)} ms`)
      .join(", ");
  console.log(`  C1, de la mutación al evento: ${summary(latency)}`);
  console.log(`  Ida y vuelta de la mutación: ${summary(roundTrip)}`);
  expect(percentile(latency, 95)).toBeLessThan(500);
  expect(percentile(roundTrip, 95)).toBeLessThan(200);
});
