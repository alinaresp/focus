import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setUp, URL_FOCO } from "../test/support";
import { loadCredentials } from "./credentials";
import { masked } from "./io";
import { block, guarded, json, plain, table } from "./output";
import { withoutTokens } from "./tokens";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp();
});
afterAll(() => s.tearDown());

describe("workspaces", () => {
  test("list marca el activo; use lo cambia solo si se tiene acceso", async () => {
    const { foco, io } = await s.loggedIn("member");
    const listed = await foco("workspace", "list");
    expect(listed.out).toMatch(/^\* +FOC /m);
    const rows = JSON.parse((await foco("workspace", "list", "--json")).out) as { key: string }[];
    expect(rows).toContainEqual(expect.objectContaining({ key: "FOC", active: true }));

    expect((await foco("workspace", "use", "OTR")).code).toBe(5);
    expect((await foco("workspace", "use", "ZZZZ")).code).toBe(5);
    expect(await loadCredentials(io)).toMatchObject({ workspace: "FOC" });
    expect((await foco("workspace", "use", "foc")).code).toBe(0);
  });

  test("use comprueba el workspace con la cuenta guardada, no con la de FOCO_TOKEN", async () => {
    const { io } = await s.loggedIn("member");
    const { value } = await s.issue("outsider");
    const other = s.machine({ configDir: io.configDir, env: { FOCO_TOKEN: value } });
    expect((await other.foco("workspace", "use", "OTR")).code).toBe(5);
    const { code, err } = await other.foco("workspace", "use", "FOC");
    expect([code, err]).toEqual([0, expect.stringContaining("Aviso")]);
    for (const request of other.seen.requests) {
      expect(request.headers.get("authorization")).not.toContain(value);
    }
  });

  test("un token sin `read` no los lista (4), pero sí puede elegir uno", async () => {
    const { foco, io } = await s.loggedIn("member", ["pomodoro"]);
    const { code, err } = await foco("workspace", "list");
    expect([code, err]).toEqual([4, "✘ Tu token no tiene el scope read.\n"]);
    expect((await foco("workspace", "use", "FOC")).code).toBe(0);
    expect(await loadCredentials(io)).toMatchObject({ workspace: "FOC" });
  });
});

describe("adv.cli.args-injection", () => {
  test("lo que se escribe es texto: ni se ejecuta ni llega a una cabecera", async () => {
    const { foco, seen, io } = await s.loggedIn("member");
    const before = seen.requests.length;
    for (const key of [
      "FOC; rm -rf /",
      "$(id)",
      "`id`",
      "FOC' OR '1'='1",
      'FOC"',
      "FOC\r\nX-Foco-Client: mcp",
      "../OTR",
    ]) {
      expect([key, (await foco("workspace", "use", key)).code]).toEqual([key, 2]);
      expect([key, (await foco("workspace", "use", "--", key)).code]).toEqual([key, 2]);
    }
    // Detrás de `--` ya no es la opción: el error sale como texto.
    const { code, err } = await foco("workspace", "use", "--", "--json");
    expect([code, err]).toEqual([2, expect.stringMatching(/^✘ La clave/)]);
    const extra = await foco("workspace", "use", "FOC", "--", "--json");
    expect([extra.code, extra.err]).toEqual([2, expect.stringMatching(/^✘ Sobran/)]);
    expect(seen.requests).toHaveLength(before);
    const hostile = s.machine({
      configDir: io.configDir,
      env: { FOCO_WORKSPACE: "FOC\r\nCookie: a=b" },
    });
    expect((await hostile.foco("auth", "whoami")).code).toBe(2);
    expect(hostile.seen.requests).toEqual([]);
  });

  test("un servidor que no es Foco, o que falla, no se confunde con uno al que no se llega", async () => {
    const { io } = await s.loggedIn("member");
    for (const [status, body] of [
      [200, "<html>"],
      [500, "<html>"],
      [502, ""],
      [200, "{}"],
    ] as const) {
      const other = s.machine({
        configDir: io.configDir,
        fetch: async () => new Response(body, { status }),
      });
      const { code, err } = await other.foco("auth", "whoami");
      expect([code, err]).toEqual([1, expect.stringContaining("no se entiende")]);
    }
  });

  test("lo mal escrito sale con 2 y se explica en español", async () => {
    const { foco } = s.machine();
    for (const [argv, said] of [
      [["nada"], "No existe el comando «nada»"],
      [["auth", "nada"], "No existe el comando «nada»"],
      [["workspace", "use"], "Falta el argumento «clave»"],
      [["workspace", "list", "--nada"], "No existe la opción «--nada»"],
      [["auth", "whoami", "de más"], "Sobran argumentos"],
    ] as const) {
      const { code, err, out } = await foco(...argv);
      expect([code, out]).toEqual([2, ""]);
      expect(err).toContain(said);
      expect(err).not.toMatch(/error:|unknown|missing/);
    }
    for (const argv of [[], ["auth"], ["workspace"]]) {
      const { code, err } = await foco(...argv);
      expect(code).toBe(2);
      expect(err).toContain("Uso:");
    }
    const bare = await foco("--json", "workspace");
    expect([bare.code, JSON.parse(bare.err)]).toEqual([
      2,
      { error: expect.objectContaining({ reason: "usage", exitCode: 2 }) },
    ]);
    const help = await foco("workspace", "--help");
    expect([help.code, help.err]).toEqual([0, ""]);
    const options = await foco("task", "create", "--help");
    expect(options.out).toContain("prioridad: none, low, medium, high,");
    expect(options.out).not.toMatch(/choices|default/);
    expect(help.out).not.toMatch(/Usage|Options|Commands|display help|\[options\]|\[command\]/);
  });
});

describe("adv.cli.token-never-in-output", () => {
  test("ni en el resultado, ni en los errores, ni si se pega donde no es", async () => {
    const { foco, value, io } = await s.loggedIn("member");
    const down = s.machine({
      configDir: io.configDir,
      fetch: async () => {
        throw new TypeError(`fetch failed: authorization Bearer ${value}`);
      },
    });
    const runs = [
      await foco("auth", "whoami"),
      await foco("auth", "whoami", "--json"),
      await foco("workspace", "list", "--json"),
      await foco("auth", "login", value),
      await foco("workspace", "use", value),
      await foco(value),
      await foco(`--${value}`),
      await foco("auth", "login", "--url", `https://${value}@foco.test`),
      await down.foco("auth", "whoami"),
      await down.foco("auth", "whoami", "--json"),
      await foco("auth", "logout"),
    ];
    for (const { out, err } of runs) {
      expect(out + err).not.toContain(value.slice(0, 20));
    }
    expect(runs[8]).toMatchObject({
      code: 1,
      err: `✘ No se ha podido conectar con ${URL_FOCO}.\n`,
    });
  });

  test("de punta a punta, con el proceso y la red de verdad: entrar, preguntar y salir", async () => {
    const { value } = await s.issue("member");
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: s.handler });
    const home = await mkdtemp(join(tmpdir(), "foco-home-"));
    const foco = async (argv: string[], stdin = "") => {
      const child = Bun.spawn(["bun", `${import.meta.dir}/main.ts`, ...argv], {
        env: { PATH: process.env["PATH"] ?? "", HOME: home, XDG_CONFIG_HOME: home },
        stdin: new Blob([stdin]),
        stdout: "pipe",
        stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      expect(out + err).not.toContain(value);
      return { out, err, code };
    };
    try {
      const url = `http://127.0.0.1:${server.port}`;
      expect(await foco(["auth", "login", "--url", url], value)).toMatchObject({
        code: 0,
        err: "",
      });
      const me = await foco(["auth", "whoami"]);
      expect(JSON.parse(me.out)).toMatchObject({ url, workspace: "FOC" });
      expect((await stat(join(home, "foco", "credentials.json"))).mode & 0o777).toBe(0o600);
      expect((await foco(["auth", "logout"])).code).toBe(0);
      expect((await foco(["auth", "whoami"])).code).toBe(3);
    } finally {
      await server.stop(true);
      await rm(home, { recursive: true, force: true });
    }
  });

  test("ni al pegarlo en la pregunta de la dirección, con el cursor donde esté", () => {
    const value = `foco_pat_${"Ab1-".repeat(10)}xyz`;
    let painted = "";
    const screen = masked({
      columns: 80,
      write: (text: string) => ((painted += text), true),
    } as unknown as NodeJS.WriteStream);
    screen.write(`│  ${value}█`);
    screen.write(`│  ${value.slice(0, 20)}\u001b[7m${value[20]}\u001b[27m${value.slice(21)}`);
    expect(painted).toBe("│  foco_pat_Ab1-…█│  foco_pat_Ab1-…");
    expect(screen.columns).toBe(80);
  });

  test("tampoco del proceso de verdad, que sin terminal responde en JSON", async () => {
    const value = `foco_pat_${"Z".repeat(43)}`;
    const child = Bun.spawn(["bun", `${import.meta.dir}/main.ts`, "auth", "whoami", value], {
      env: { ...process.env, FOCO_TOKEN: value, FOCO_URL: "http://127.0.0.1:1" },
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect([code, out]).toEqual([2, ""]);
    expect(JSON.parse(err)).toMatchObject({ error: { reason: "usage", exitCode: 2 } });
    expect(err).not.toContain(value);
  });
});

test("los textos de otros no mandan en la terminal", () => {
  const hostile = "Hola\u001b[31m\u001b]0;x\u0007\u202e\u009b2J\r\nadiós";
  expect(plain(hostile)).toBe("Hola[31m]0;x2J adiós");
  const encoded = json({ hostile });
  for (const char of "\u001b\u0007\u202e\u009b\r") expect(encoded).not.toContain(char);
  expect(JSON.parse(encoded)).toEqual({ hostile });
  expect(
    table(
      ["A", "B"],
      [
        ["日本", "x"],
        ["y", hostile],
      ],
    ),
  ).toBe("A      B\n日本   x\ny      Hola[31m]0;x2J adiós\n");
  const token = `foco_pat_${"b".repeat(43)}`;
  expect(withoutTokens(`a ${token}.`)).toBe("a foco_pat_bbbb….");
  const { io, seen } = s.machine();
  // Partido por un color en cualquier punto, tampoco: ni al quitarlo ni al escaparlo.
  for (let at = 1; at < token.length; at += 1) {
    const split = `${token.slice(0, at)}\u001b[31m${token.slice(at)}`;
    for (const shown of [withoutTokens(split), plain(split), block(split), json({ split })]) {
      expect(shown).toContain("foco_pat_bbbb…");
      expect(shown).not.toContain("bbbbb");
    }
    seen.err = "";
    guarded(io).err(split);
    expect(seen.err).toBe("foco_pat_bbbb…");
  }
  seen.err = "";
  guarded(io).out(token);
  guarded(io).err(token);
  expect([seen.out, seen.err]).toEqual(["foco_pat_bbbb…", "foco_pat_bbbb…"]);
});
