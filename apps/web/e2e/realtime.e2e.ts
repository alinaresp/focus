// Tiempo real desde un navegador de verdad (TRD §8): la página abre el socket del worker con su
// cookie de sesión y su Origin, se suscribe al canal de su workspace y recibe el renombrado hecho
// desde otra pestaña. Desde otro origen (la dirección del servidor de producción de los E2E), el
// worker no acepta el socket aunque el navegador mande la misma cookie
// (ws.cross-origin-upgrade-rejected).
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { PRODUCTION_URL, WORKER_WS_URL } from "./support/env";
import { expect, test } from "./support/test";

interface Probe {
  messages: { t: string; channel?: string; event?: { type: string; payload?: unknown } }[];
  closed: number | null;
  socket: WebSocket;
}
type ProbeWindow = typeof globalThis & { focoProbe?: Probe };

/** Abre un socket desde la página y guarda en `window` lo que recibe. */
async function openSocket(page: Page) {
  await page.evaluate((url) => {
    const socket = new WebSocket(url);
    const probe: Probe = { messages: [], closed: null, socket };
    socket.addEventListener("message", (e) => probe.messages.push(JSON.parse(String(e.data))));
    socket.addEventListener("close", (e) => (probe.closed = e.code));
    (globalThis as ProbeWindow).focoProbe = probe;
  }, WORKER_WS_URL);
}
const probe = (page: Page) =>
  page.evaluate(() => {
    const { messages, closed } = (globalThis as ProbeWindow).focoProbe!;
    return { messages, closed };
  });

test("el canal del workspace entrega el renombrado; desde otro origen no hay socket", async ({
  page,
  context,
}) => {
  await signUp(page, "marta@foco.test");
  await page.goto(await linkFromMailbox(page, "marta@foco.test", "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await page.getByLabel("Nombre").fill("Casa Marta");
  await expect(page.getByRole("button", { name: "Crear workspace" })).toBeEnabled();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");

  const workspaceId = await page.evaluate(async () => {
    const response = await fetch("/api/trpc/workspaces.list");
    const body = (await response.json()) as { result: { data: { workspaceId: string }[] } };
    return body.result.data[0]!.workspaceId;
  });
  const channel = `ws:${workspaceId}`;

  await openSocket(page);
  await expect.poll(async () => (await probe(page)).messages.map((m) => m.t)).toEqual(["ready"]);
  await page.evaluate(
    (name) =>
      (globalThis as ProbeWindow).focoProbe!.socket.send(
        JSON.stringify({ t: "sub", channel: name }),
      ),
    channel,
  );
  await expect
    .poll(async () =>
      (await probe(page)).messages.some((m) => m.t === "subscribed" && m.channel === channel),
    )
    .toBe(true);

  // Otra pestaña renombra el workspace en Ajustes.
  const other = await context.newPage();
  await other.goto("/w/casa-marta/ajustes/general");
  await other.getByLabel("Nombre").fill("Casa de Marta");
  await other.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(other.getByText("Nombre guardado.")).toBeVisible();

  await expect
    .poll(async () =>
      (await probe(page)).messages.find(
        (m) => m.t === "event" && m.event?.type === "workspace.renamed",
      ),
    )
    .toMatchObject({
      channel,
      event: { type: "workspace.renamed", payload: { name: "Casa de Marta" } },
    });

  // Misma cookie (localhost), otro Origin: el worker rechaza el handshake. La página no es de Foco: su
  // política de contenido frenaría el socket antes de que saliera.
  const foreign = await context.newPage();
  const elsewhere = `${PRODUCTION_URL}/otro-sitio`;
  await foreign.route(elsewhere, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Otro sitio</title>" }),
  );
  await foreign.goto(elsewhere);
  await openSocket(foreign);
  await expect.poll(async () => (await probe(foreign)).closed).not.toBeNull();
  expect((await probe(foreign)).messages).toEqual([]);
});
