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
  const arrivals: { type: string; at: number }[] = [];
  const seen = new Set<string>();
  const socket = new WebSocket(WORKER_WS_URL);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => socket.send(JSON.stringify({ t: "auth", token })));
    socket.addEventListener("close", ({ code }) => reject(new Error(`socket cerrado: ${code}`)));
    socket.addEventListener("message", ({ data }) => {
      const at = performance.now();
      const message = JSON.parse(String(data)) as {
        t: string;
        event?: { id: string; type: string };
      };
      if (message.t === "ready") socket.send(JSON.stringify({ t: "sub", channel }));
      if (message.t === "subscribed") resolve();
      const { event } = message;
      if (event === undefined || seen.has(event.id)) return;
      seen.add(event.id);
      arrivals.push({ type: event.type, at });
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
        { env },
      );
      expect(stdout).toContain("todo pasa: SAL-");
      expect(stdout).not.toContain(token);
    });

    await test.step("mcp.real-client: lista, crea y mueve por clave, y la web lo refleja", async () => {
      const assistant = await connectAssistant(binary, env);
      const events = await listen(token, `board:${boardId}`);
      const listed = await assistant.call<{ tasks: { key: string }[] }>("list_tasks", {
        board: "Obra",
      });
      expect(listed.tasks.map(({ key }) => key)).toContain("SAL-1");

      const sent: { type: string; at: number }[] = [];
      const timed = <T>(type: string, tool: string, args: Record<string, unknown>) => {
        sent.push({ type, at: performance.now() });
        return assistant.call<T>(tool, args);
      };
      for (let n = 1; n <= ROUNDS; n++) {
        const title = `Del asistente ${n}.`;
        const { key } = await timed<{ key: string }>("task.created", "create_task", {
          title,
          board: "Obra",
        });
        if (n === 1) await expect(card(title, "Por hacer")).toBeVisible();
        await timed("task.moved", "move_task", { task: key, column: "Hecho" });
        if (n === 1) await expect(card(title, "Hecho")).toBeVisible();
      }
      await expect.poll(() => events.arrivals.length, { timeout: 15_000 }).toBe(sent.length);
      expect(events.arrivals.map(({ type }) => type)).toEqual(sent.map(({ type }) => type));
      const latency = events.arrivals.map(({ at }, n) => at - sent[n]!.at);
      const p95 = percentile(latency, 95);
      console.log(`  C2, de la llamada al evento: p95 ${p95.toFixed(0)} ms`);
      expect(p95).toBeLessThan(500);
      events.close();
      await assistant.client.close();
      expect(assistant.errors()).toBe("");
    });

    await test.step("cli.smoke: board watch enseña un cambio de la web en menos de 1 s", async () => {
      // `script` le da una terminal, que es donde se dibuja.
      const command = `stty rows 60 cols 120; exec '${binary}' board watch Obra`;
      const watch = spawn("script", ["-qefc", command, "/dev/null"], { env });
      let screen = "";
      watch.stdout.on("data", (chunk: Buffer) => (screen += chunk.toString()));
      const left = new Promise<number | null>((resolve) => watch.on("close", resolve));
      const shows = async (text: string, within: number) => {
        const start = performance.now();
        while (!screen.includes(text)) {
          if (performance.now() - start > within) throw new Error(`sin «${text}» en:\n${screen}`);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      };
      await shows("Por hacer (", 10_000);
      // Dibuja en cuanto lee, y puede estar aún suscribiéndose: el primer cambio lo confirma.
      await mutate(page, "tasks.create", { boardId, title: "Desde la web, 1" });
      await shows("Desde la web, 1", 10_000);
      await mutate(page, "tasks.create", { boardId, title: "Desde la web, 2" });
      await shows("Desde la web, 2", 1_000);
      watch.stdin.write("q");
      expect(await left).toBe(0);
      expect(screen).not.toContain(token);
    });

    await test.step("adv.cli.token-never-in-server-logs", async () => {
      // Errores a propósito, que es lo que se registra: también con el token donde no va.
      const failing = async (argv: string[], extra: Record<string, string> = {}) => {
        const options = { env: { ...env, ...extra } };
        const failed = await promisify(execFile)(binary, argv, options).then(
          () => null,
          (error: { stdout: string; stderr: string }) => error.stdout + error.stderr,
        );
        expect(failed, argv.join(" ")).not.toBeNull();
        expect(failed).not.toContain(token);
      };
      await failing(["task", "show", "SAL-9999"]);
      await failing(["task", "show", token]);
      await failing(["task", "create", "--title", token.repeat(20), "--board", "Obra"]);
      const wrong = `${token.slice(0, -4)}AAAA`;
      await failing(["workspace", "list"], { FOCO_TOKEN: wrong });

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
        expect(text, name).not.toMatch(/authorization|bearer /i);
      }
    });
  } finally {
    close();
    await rm(home, { recursive: true, force: true });
  }
});
