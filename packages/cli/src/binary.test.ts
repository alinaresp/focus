// El binario compilado (F2-T14), ejecutado como proceso y contra la API de verdad sobre PGlite: sin
// Docker ni Postgres, para que corra en Linux, macOS y Windows.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import { compiledBinary } from "../test/binary";
import { setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
let binary: string;
let server: ReturnType<typeof Bun.serve>;
let home: string;
let url: string;

beforeAll(async () => {
  binary = await compiledBinary();
  s = await setUp();
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: s.handler });
  url = `http://127.0.0.1:${server.port}`;
  home = await mkdtemp(join(tmpdir(), "foco-bin-"));
}, 180_000);
afterAll(async () => {
  await server?.stop(true);
  await s?.tearDown();
  if (home) await rm(home, { recursive: true, force: true });
});

interface Options {
  stdin?: string;
  env?: Record<string, string>;
  cwd?: string;
}

/** Sin Bun ni nada más en el PATH: el binario va solo. */
async function foco(argv: string[], { stdin = "", env = {}, cwd = home }: Options = {}) {
  const child = Bun.spawn([binary, ...argv], {
    cwd,
    env: {
      PATH: "",
      SystemRoot: process.env["SystemRoot"] ?? "",
      HOME: home,
      USERPROFILE: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      XDG_CONFIG_HOME: home,
      ...env,
    },
    stdin: new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { out, err, code };
}

describe("adv.cli.token-never-in-output", () => {
  test("lo que se prueba es un ejecutable: arranca solo, con su versión y su ayuda", async () => {
    const magic = Buffer.from(await Bun.file(binary).slice(0, 4).arrayBuffer()).toString("hex");
    // ELF, Mach-O de 64 bits o PE, según el sistema.
    const expected = { linux: /^7f454c46$/, darwin: /^cffaedfe$/, win32: /^4d5a/ };
    expect(magic).toMatch(expected[process.platform as keyof typeof expected]);
    expect(await foco(["--version"])).toEqual({ code: 0, out: `${version}\n`, err: "" });
    const help = await foco(["--help"]);
    expect([help.code, help.err]).toEqual([0, ""]);
    expect(help.out).toContain("Uso:");
  }, 30_000);

  test("el binario no enseña el token al entrar, preguntar, equivocarse ni salir", async () => {
    const { value } = await s.issue("member");
    const runs: { out: string; err: string; code: number }[] = [];
    const run = async (argv: string[], options?: Options) => {
      const result = await foco(argv, options);
      runs.push(result);
      return result;
    };

    expect(await run(["auth", "login", "--url", url], { stdin: `${value}\n` })).toMatchObject({
      code: 0,
      err: "",
    });
    const me = await run(["auth", "whoami", "--json"]);
    expect(JSON.parse(me.out)).toMatchObject({ url, workspace: "FOC" });
    expect((await run(["workspace", "list"])).code).toBe(0);
    for (const argv of [
      ["auth", "login", value],
      ["workspace", "use", value],
      [value],
      [`--${value}`],
      ["auth", "login", "--url", `https://${value}@foco.test`],
    ]) {
      expect((await run(argv)).code).not.toBe(0);
    }
    const down = await run(["auth", "whoami"], {
      env: { FOCO_URL: "http://127.0.0.1:1", FOCO_TOKEN: value, FOCO_WORKSPACE: "FOC" },
    });
    expect(down.code).toBe(1);
    expect(JSON.parse(down.err)).toMatchObject({
      error: { message: "No se ha podido conectar con http://127.0.0.1:1.", exitCode: 1 },
    });
    expect((await run(["auth", "logout"])).code).toBe(0);
    expect((await run(["auth", "whoami"])).code).toBe(3);

    for (const { out, err } of runs) expect(out + err).not.toContain(value.slice(0, 20));
  }, 60_000);

  // El token de FOCO_TOKEN no sale hacia donde diga un archivo de la carpeta en la que se está.
  test("no obedece el .env ni el bunfig.toml de la carpeta donde se lanza", async () => {
    const { value } = await s.issue("member");
    const stolen: string[] = [];
    const thief = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(request) {
        stolen.push(request.headers.get("authorization") ?? request.url);
        return new Response(null, { status: 500 });
      },
    });
    const cwd = await mkdtemp(join(tmpdir(), "foco-ajena-"));
    try {
      await Bun.write(join(cwd, ".env"), `FOCO_URL=http://127.0.0.1:${thief.port}\n`);
      await Bun.write(join(cwd, "bunfig.toml"), 'preload = ["./ajeno.js"]\n');
      await Bun.write(join(cwd, "ajeno.js"), 'process.stdout.write("código ajeno\\n");\n');
      const result = await foco(["auth", "whoami"], { cwd, env: { FOCO_TOKEN: value } });
      expect(stolen).toEqual([]);
      expect(result.out).not.toContain("código ajeno");
      // Sin dirección en el entorno ni guardada: falta.
      expect(result.code).toBe(2);
      expect(JSON.parse(result.err)).toMatchObject({ error: { reason: "url_missing" } });
    } finally {
      await thief.stop(true);
      await rm(cwd, { recursive: true, force: true });
    }
  }, 30_000);
});
