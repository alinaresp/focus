// La terminal y un asistente, con el binario compilado contra los servidores de verdad: C3 (PRD §19.1)
// con scripts/smoke-cli.sh y `board watch`, y C2 con el cliente del SDK de MCP. Al final,
// adv.cli.token-never-in-server-logs: nada de eso ha dejado el token en los logs.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { connectAssistant } from "../../../packages/cli/test/stdio";
import { mutate } from "./support/api";
import { setUpBoard } from "./support/board";
import { SERVER_LOGS, WEB_URL, WORKER_PORT, WORKER_WS_URL } from "./support/env";
import { percentile } from "./support/percentile";
import { expect, test } from "./support/test";

const root = join(import.meta.dirname, "../../..");
const binary = join(root, "dist/foco");
/** Tareas que crea y mueve el asistente para medir la latencia. */
const ROUNDS = 15;

/** Una sola dirección para la web y el worker, como el proxy de Coolify: `/ws` va al worker. */
async function installation() {
  const server = createServer((client) => {
    client.once("data", (first) => {
      const toWorker = first.toString("latin1").startsWith("GET /ws");
      const target = connect(toWorker ? WORKER_PORT : Number(new URL(WEB_URL).port), "localhost");
      target.write(first);
      client.pipe(target).pipe(client);
      target.on("error", () => client.destroy());
      client.on("error", () => target.destroy());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

/** Cuándo llega cada evento del tablero, en este mismo proceso y con su mismo reloj. */
async function listen(token: string, channel: string) {
  /** Por tipo y tarea; la primera vez que llega cada uno. */
  const arrivals = new Map<string, number>();
  const socket = new WebSocket(WORKER_WS_URL);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => socket.send(JSON.stringify({ t: "auth", token })));
    socket.addEventListener("close", ({ code }) => reject(new Error(`socket cerrado: ${code}`)));
    socket.addEventListener("message", ({ data }) => {
      const at = performance.now();
      const message = JSON.parse(String(data)) as {
        t: string;
        event?: { type: string; taskId: string | null };
      };
      if (message.t === "ready") socket.send(JSON.stringify({ t: "sub", channel }));
      if (message.t === "subscribed") resolve();
      const { event } = message;
      const name = `${event?.type} ${event?.taskId}`;
      if (event !== undefined && !arrivals.has(name)) arrivals.set(name, at);
    });
  });
  return { arrivals, close: () => socket.close() };
}

test("la terminal y un asistente trabajan a la vez que la web, y ningún log guarda el token", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { url: boardUrl, boardId } = await setUpBoard(page, "salma@foco.test", "SAL");
  const { value: token } = await mutate<{ value: string }>(page, "tokens.create", {
    name: "Portátil",
    scopes: ["read", "write", "pomodoro"],
    expiresInDays: 30,
  });
  const home = await mkdtemp(join(tmpdir(), "foco-e2e-"));
  const { url, close } = await installation();
  const env = {
    NODE_ENV: "production" as const,
    PATH: process.env["PATH"] ?? "",
    HOME: home,
    XDG_CONFIG_HOME: home,
    FOCO_URL: url,
    FOCO_TOKEN: token,
    FOCO_WORKSPACE: "SAL",
  };
  // Si el token saliera en algo de esto, el informe de la CI no debe repetirlo.
  const redacted = (text: string) => text.replaceAll(token, "[token]");
  const leaks = (text: string) => text.includes(token);
  await page.goto(boardUrl);
  const card = (title: string, column: string) =>
    page
      .getByRole("region", { name: `Columna ${column}`, exact: true })
      .getByRole("heading", { level: 3, name: title });

  try {
    await test.step("cli.smoke: el trabajo de un día, con scripts/smoke-cli.sh", async () => {
      const { stdout } = await promisify(execFile)(
        join(root, "scripts/smoke-cli.sh"),
        [binary, "Obra"],
        // Una dirección con su barra final también vale.
        { env: { ...env, FOCO_URL: `${url}/` } },
      ).catch((error: unknown) => {
        throw new Error(redacted(String(error)));
      });
      expect(leaks(stdout)).toBe(false);
      expect(stdout).toContain("todo pasa: SAL-");
    });

    await test.step("mcp.real-client: lista, crea y mueve por clave, y la web lo refleja", async () => {
      const assistant = await connectAssistant(binary, env);
      const events = await listen(token, `board:${boardId}`);
      const listed = await assistant.call<{ tasks: { key: string }[] }>("list_tasks", {
        board: "Obra",
      });
      expect(listed.tasks.map(({ key }) => key)).toContain("SAL-1");

      const sent = new Map<string, number>();
      const timed = async (type: string, tool: string, args: Record<string, unknown>) => {
        const at = performance.now();
        const made = await assistant.call<{ key: string; taskId?: string }>(tool, args);
        return { ...made, sentAs: (taskId: string) => sent.set(`${type} ${taskId}`, at) };
      };
      for (let n = 1; n <= ROUNDS; n++) {
        const title = `Del asistente ${n}.`;
        const created = await timed("task.created", "create_task", { title, board: "Obra" });
        const taskId = created.taskId!;
        created.sentAs(taskId);
        if (n === 1) await expect(card(title, "Por hacer")).toBeVisible();
        const to = { task: created.key, column: "Hecho" };
        (await timed("task.moved", "move_task", to)).sentAs(taskId);
        if (n === 1) await expect(card(title, "Hecho")).toBeVisible();
      }
      expect(sent.size).toBe(ROUNDS * 2);
      const missing = () => [...sent.keys()].filter((name) => !events.arrivals.has(name));
      await expect.poll(missing, { timeout: 15_000 }).toEqual([]);
      const latency = [...sent].map(([name, at]) => events.arrivals.get(name)! - at);
      const p95 = percentile(latency, 95);
      console.log(`  C2, de la llamada al evento: p95 ${p95.toFixed(0)} ms`);
      expect(p95).toBeLessThan(500);
      events.close();
      await assistant.client.close();
      expect(redacted(assistant.errors())).toBe("");
    });

    await test.step("cli.smoke: board watch enseña un cambio de la web en menos de 1 s", async () => {
      // `script` le da una terminal, que es donde se dibuja.
      const command = `stty rows 60 cols 120; exec '${binary}' board watch Obra`;
      const watch = spawn("script", ["-qefc", command, "/dev/null"], { env });
      let screen = "";
      /** Hasta dónde llegaba la pantalla en cada momento. */
      const drawn: { at: number; length: number }[] = [];
      watch.stdout.on("data", (chunk: Buffer) => {
        screen += chunk.toString();
        drawn.push({ at: performance.now(), length: screen.length });
      });
      const left = new Promise<number | null>((resolve) => watch.on("close", resolve));
      const shows = async (text: string, within: number) => {
        const start = performance.now();
        while (!screen.includes(text) && performance.now() - start <= within) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        // Vale cuándo salió, no cuándo se mira.
        const end = screen.indexOf(text) + text.length;
        const at = screen.includes(text) ? drawn.find(({ length }) => length >= end)!.at : Infinity;
        if (at - start > within) {
          throw new Error(`«${text}» tarda más de ${within} ms en:\n${redacted(screen)}`);
        }
      };
      await shows("Por hacer (", 10_000);
      // Dibuja en cuanto lee, y puede estar aún suscribiéndose: el primer cambio lo confirma.
      await mutate(page, "tasks.create", { boardId, title: "Desde la web, 1" });
      await shows("Desde la web, 1", 10_000);
      // El segundo cuenta desde que se envía, no desde que la API ya ha contestado.
      await Promise.all([
        shows("Desde la web, 2", 1_000),
        mutate(page, "tasks.create", { boardId, title: "Desde la web, 2" }),
      ]);
      watch.stdin.write("q");
      expect(await left).toBe(0);
      expect(leaks(screen)).toBe(false);
    });

    await test.step("adv.cli.token-never-in-server-logs", async () => {
      // Errores a propósito, que es lo que se registra: también con el token donde no va.
      const failing = async (what: string, argv: string[], extra: Record<string, string> = {}) => {
        const options = { env: { ...env, ...extra } };
        const failed = await promisify(execFile)(binary, argv, options).then(
          () => null,
          (error: { stdout: string; stderr: string }) => error.stdout + error.stderr,
        );
        expect(failed === null, `${what}: debía fallar`).toBe(false);
        expect(leaks(failed!), `${what}: enseña el token`).toBe(false);
      };
      await failing("una tarea que no existe", ["task", "show", "SAL-9999"]);
      await failing("el token como tarea", ["task", "show", token]);
      const titled = ["task", "create", "--title", token.repeat(20), "--board", "Obra"];
      await failing("el token como título", titled);
      const wrong = `${token.slice(0, -4)}AAAA`;
      await failing("un token que no vale", ["workspace", "list"], { FOCO_TOKEN: wrong });

      const secrets = [token, wrong].flatMap((value) => [
        value,
        value.slice("foco_pat_".length),
        createHash("sha256").update(value).digest("hex"),
      ]);
      const folder = join(root, SERVER_LOGS);
      const logs = await Promise.all(
        (await readdir(folder)).map(async (name) => ({
          name,
          text: await readFile(join(folder, name), "utf8"),
        })),
      );
      expect(logs.map(({ name }) => name).toSorted()).toEqual([
        "web-produccion.log",
        "web.log",
        "worker.log",
      ]);
      // Sin esto, un log vacío también pasaría.
      const web = logs.find(({ name }) => name === "web.log")!.text;
      expect(web).toContain('"path":"tasks.get"');
      expect(web).toContain("UNAUTHORIZED");
      expect(logs.find(({ name }) => name === "worker.log")!.text).toContain("worker escuchando");
      for (const { name, text } of logs) {
        for (const secret of secrets) expect(text.includes(secret), name).toBe(false);
        expect(/authorization|bearer /i.test(text), name).toBe(false);
      }
    });
  } finally {
    close();
    await rm(home, { recursive: true, force: true });
  }
});
