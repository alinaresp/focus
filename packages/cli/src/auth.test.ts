import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { revokeToken } from "@foco/core";
import { chmod, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { session } from "../../core/test/invitations";
import { setUp, URL_FOCO } from "../test/support";
import { credentialsPath, loadCredentials } from "./credentials";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp();
});
afterAll(() => s.tearDown());

const modeOf = async (path: string) => (await stat(path)).mode & 0o777;

describe("entrar y salir", () => {
  test("login por la entrada estándar guarda la credencial, privada, y elige workspace", async () => {
    const { value } = await s.issue("member");
    const { io, foco, seen } = s.machine({ stdin: `  ${value}\n` });
    const { code, out } = await foco("auth", "login", "--url", `${URL_FOCO}/`);
    expect(code).toBe(0);
    expect(out).toContain("workspace activo: FOC");
    expect(await loadCredentials(io)).toEqual({ url: URL_FOCO, token: value, workspace: "FOC" });
    expect(await modeOf(credentialsPath(io))).toBe(0o600);
    expect(await modeOf(io.configDir)).toBe(0o700);
    for (const request of seen.requests) {
      expect(request.headers.get("x-foco-client")).toBe("cli");
      expect(request.redirect).toBe("error");
    }
  });

  test("con terminal pregunta la dirección y el token; cancelar no guarda nada", async () => {
    const { value } = await s.issue("member");
    const asked: string[] = [];
    const answers = {
      interactive: true,
      askText: async (message: string) => (asked.push(message), URL_FOCO),
      askSecret: async (message: string) => (asked.push(message), value as string | null),
    };
    const { foco, io } = s.machine(answers);
    expect((await foco("auth", "login")).code).toBe(0);
    expect(asked[1]).toContain(`${URL_FOCO}/ajustes/tokens`);
    expect(await loadCredentials(io)).toMatchObject({ token: value });

    const other = s.machine({ ...answers, askSecret: async () => null });
    expect(await other.foco("auth", "login")).toMatchObject({ code: 1, err: "✘ Cancelado.\n" });
    expect(await loadCredentials(other.io)).toBeNull();
  });

  test("un token que no vale sale con 3 y no se guarda ni pisa el que había", async () => {
    const { io, foco, value } = await s.loggedIn("member");
    for (const stdin of ["", "hola", `foco_pat_${"A".repeat(43)}`]) {
      const again = s.machine({ stdin, configDir: io.configDir });
      expect((await again.foco("auth", "login", "--url", URL_FOCO)).code).toBe(3);
    }
    expect(await loadCredentials(io)).toMatchObject({ token: value });
    expect((await foco("auth", "whoami")).code).toBe(0);
  });

  test("whoami dice la cuenta, el workspace y los scopes, también a un token solo de foco", async () => {
    const { foco } = await s.loggedIn("member", ["pomodoro"]);
    const { code, out } = await foco("auth", "whoami", "--json");
    expect(code).toBe(0);
    expect(JSON.parse(out)).toMatchObject({
      url: URL_FOCO,
      workspace: null,
      token: { name: "CLI", scopes: ["pomodoro"] },
    });
    expect((await foco("auth", "whoami")).out).toContain("Scopes      pomodoro");
  });

  test("revocado: salida 3 y dónde crear otro; logout borra el archivo", async () => {
    const { foco, io, tokenId } = await s.loggedIn("member");
    await revokeToken(s.db, { actor: session(s.world.people.member), tokenId });
    const { code, err } = await foco("workspace", "list");
    expect([code, err]).toEqual([3, expect.stringContaining(`${URL_FOCO}/ajustes/tokens`)]);
    expect((await foco("auth", "logout")).code).toBe(0);
    expect(await loadCredentials(io)).toBeNull();
    expect((await foco("auth", "logout")).out).toContain("No había");
    expect((await foco("auth", "whoami")).code).toBe(3);
  });
});

test("con teclado pero sin dónde preguntar, no lee el token a la vista", async () => {
  let read = false;
  const { foco } = s.machine({
    inTty: true,
    readStdin: async () => ((read = true), ""),
  });
  expect((await foco("auth", "login", "--url", URL_FOCO)).code).toBe(2);
  expect(read).toBe(false);
});

describe("adónde va el token", () => {
  test("sin cifrar, solo a este equipo", async () => {
    const { value } = await s.issue("member");
    for (const url of ["http://foco.test", "ftp://foco.test", "foco.test", ""]) {
      const { foco, seen } = s.machine({ stdin: value });
      expect((await foco("auth", "login", "--url", url)).code).toBe(2);
      expect(seen.requests).toEqual([]);
    }
    const { foco } = s.machine({ stdin: value });
    expect((await foco("auth", "login", "--url", "http://localhost:3000")).code).toBe(0);
  });

  test("con otra FOCO_URL, el token guardado no se envía", async () => {
    const { io } = await s.loggedIn("member");
    const other = s.machine({
      configDir: io.configDir,
      env: { FOCO_URL: "https://otro.test" },
    });
    expect((await other.foco("auth", "whoami")).code).toBe(3);
    expect(other.seen.requests).toEqual([]);
  });

  test("FOCO_TOKEN y FOCO_WORKSPACE mandan sobre lo guardado", async () => {
    const { io } = await s.loggedIn("member");
    const { value } = await s.issue("owner");
    const { foco, seen } = s.machine({
      configDir: io.configDir,
      env: { FOCO_TOKEN: value, FOCO_WORKSPACE: "foc" },
    });
    expect((await foco("auth", "whoami")).code).toBe(0);
    expect(seen.requests[0]!.headers.get("authorization")).toBe(`Bearer ${value}`);
    expect(seen.requests[0]!.headers.get("x-foco-workspace")).toBe("FOC");
  });
});

describe("adv.cli.config-world-readable", () => {
  test("un archivo que otros podían leer se corrige a 0600 y se avisa", async () => {
    const { io, foco } = await s.loggedIn("member");
    const path = credentialsPath(io);
    for (const mode of [0o644, 0o640, 0o604]) {
      await chmod(path, mode);
      const { code, err } = await foco("auth", "whoami");
      expect([code, err]).toEqual([0, expect.stringContaining("Aviso")]);
      expect(await modeOf(path)).toBe(0o600);
    }
    expect((await foco("auth", "whoami")).err).toBe("");
  });

  test("uno estropeado sale con 2, sin citar lo que tiene, y se puede volver a entrar", async () => {
    const { value } = await s.issue("member");
    const { io, foco } = s.machine({ stdin: value });
    const path = credentialsPath(io);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `{"token":"${value}"`, { mode: 0o600 });
    const { code, err } = await foco("auth", "whoami");
    expect(code).toBe(2);
    expect(err).not.toContain("token");
    // Con todo en variables, el archivo ni se mira.
    const env = { FOCO_URL: URL_FOCO, FOCO_TOKEN: value, FOCO_WORKSPACE: "FOC" };
    const script = s.machine({ configDir: io.configDir, env });
    expect((await script.foco("auth", "whoami")).code).toBe(0);
    expect((await foco("auth", "login", "--url", URL_FOCO)).code).toBe(0);
  });
});
