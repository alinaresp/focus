// `foco board watch` (F2-T13, FLUJO §14, TRD §8): la API, el worker y el socket de verdad.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { removeMember, renameBoard, renameProject, revokeToken } from "@foco/core";
import { fileURLToPath } from "node:url";
import { session } from "../../core/test/invitations";
import { compiledBinary } from "../test/binary";
import { sleep } from "./io";
import { setUpLive } from "../test/live";
import { fakeScreen } from "../test/screen";

let s: Awaited<ReturnType<typeof setUpLive>>;
beforeAll(async () => {
  s = await setUpLive();
});
afterAll(() => s.tearDown());

async function until(ready: () => boolean, what: string, ms = 5_000) {
  const deadline = performance.now() + ms;
  while (!ready()) {
    if (performance.now() > deadline) throw new Error(`no ha llegado: ${what}`);
    await Bun.sleep(10);
  }
}
const within = <T>(promise: Promise<T>, ms = 5_000) =>
  Promise.race([promise, Bun.sleep(ms).then(() => "sigue mirando" as const)]);

interface Shown {
  columns: { name: string; tasks: { key: string; title: string }[] }[];
}

/** Quien mira «Tablero» y, aparte, quien lo cambia desde otro equipo. */
async function watching(board = "Tablero", options: Parameters<typeof s.at>[1] = {}, width = 200) {
  const other = await s.at("member");
  const before = JSON.parse((await other.foco("board", "show", board, "--json")).out) as Shown;
  const terminal = fakeScreen(width);
  const me = await s.at("member", { screen: terminal.screen, ...options });
  const connected = s.connections.length;
  const done = me.foco("board", "watch", board);
  let finished = false;
  void done.then(() => (finished = true));
  const show = async () =>
    JSON.parse((await other.foco("board", "show", board, "--json")).out) as Shown;
  /** Lo último dibujado, desde la primera columna. */
  const frame = () => {
    const text = terminal.text();
    const at = text.lastIndexOf(`${before.columns[0]!.name} (`);
    return at === -1 ? "" : text.slice(at);
  };
  /** Espera a que se vean todas las columnas con las tareas que tienen ahora. */
  const upToDate = async (ms: number) => {
    const { columns } = await show();
    const wanted = columns.flatMap(({ name, tasks }) => [
      `${name} (${tasks.length})`,
      ...tasks.map(({ key }) => key),
    ]);
    await until(
      () => wanted.every((part) => frame().includes(part)),
      `${wanted.join(", ")} en:\n${frame()}${finished ? "(el comando ya ha salido)" : ""}`,
      ms,
    );
  };
  const create = async (title: string) => {
    const made = await other.foco("task", "create", "--title", title, "--board", board, "--json");
    expect(made.code).toBe(0);
    return (JSON.parse(made.out) as { key: string }).key;
  };
  const quit = async () => {
    terminal.press("q");
    return within(done);
  };
  const connection = () => s.connections[connected]!;
  return { terminal, me, other, done, frame, upToDate, create, quit, connection, connected };
}

describe("foco board watch", () => {
  test("dibuja las columnas, refleja cada cambio en menos de 1 s y sale con q", async () => {
    const w = await watching();
    await w.upToDate(5_000);
    expect(w.frame()).toContain("Portada");
    const key = await w.create("Recién creada");
    await w.upToDate(1_000);
    expect(w.frame()).toContain("Recién creada");
    expect((await w.other.foco("task", "move", key, "--to", "Cerrada")).code).toBe(0);
    await w.upToDate(1_000);
    expect(w.frame()).toContain("Cerrada (1)");

    expect(await w.quit()).toMatchObject({ code: 0, err: "" });
    // Al salir no queda ningún socket ni se vuelve a abrir.
    await Bun.sleep(1_500);
    expect(s.connections.length).toBe(w.connected + 1);
    expect(w.terminal.raw()).not.toContain(w.me.value);
  }, 30_000);

  test("un tablero más alto que la terminal se dibuja entero en ella, y al agrandarla se ve más", async () => {
    const { boardId, columns } = s.world.work.boards.campana;
    await s.db
      .execute(`INSERT INTO tasks (workspace_id, number, board_id, column_id, title, position)
      SELECT '${s.world.workspaces.foc}', 3000 + n, '${boardId}', '${columns.active}',
        'Alta ' || n, 'b' || lpad(n::text, 5, '0') FROM generate_series(1, 60) n`);
    const w = await watching("Campaña");
    const { stdout } = w.terminal.screen;
    try {
      await until(() => w.frame().includes("Alta 1"), "el tablero");
      // 30 líneas: menos nombre, avisos y las cuatro columnas con su hueco, 18 tareas.
      const lines = () => w.frame().split("\n").length;
      expect(w.frame()).toContain("Por hacer (1)");
      expect(w.frame()).toContain("En curso (17 de 60)");
      expect(w.frame()).toContain("Cerrada (0)");
      expect(lines()).toBeLessThan(stdout.rows);
      stdout.rows = 80;
      stdout.emit("resize");
      await until(() => w.frame().includes("En curso (60)"), "la terminal grande");
      // Al encogerla no se vuelve a pintar el cuadro de antes, que ya no cabe.
      const drawn = w.terminal.text().length;
      stdout.rows = 12;
      stdout.emit("resize");
      await until(() => /En curso \(\d de 60\)/.test(w.frame()), "la terminal pequeña");
      expect(w.terminal.text().slice(drawn)).not.toContain("En curso (60)");
      expect(lines()).toBeLessThanOrEqual(12);
      expect(w.frame()).toContain("Cerrada (0)");
      expect(w.frame()).not.toContain("más");
      // Y donde no caben ni las columnas, dice cuántas faltan.
      stdout.rows = 6;
      stdout.emit("resize");
      await until(() => w.frame().includes("Y 3 columnas más"), "la terminal enana");
      expect(w.frame()).toContain("Por hacer (");
      expect(w.frame()).not.toContain("Cerrada");
      expect(lines()).toBeLessThanOrEqual(6);
      await w.quit();
    } finally {
      await s.db.execute("DELETE FROM tasks WHERE title LIKE 'Alta %'");
    }
  }, 30_000);

  test("en una terminal estrecha, los avisos del pie no pasan de su línea", async () => {
    const w = await watching("Tablero", {}, 20);
    await until(() => w.frame().includes("[q] salir"), "el tablero");
    s.cut();
    try {
      await until(() => w.frame().includes("Sin conexión"), "el aviso");
      expect(w.frame()).toMatch(/\nSin conexión[^\n]*…\n\[q\] salir/);
    } finally {
      s.restore();
    }
    await w.quit();
  }, 30_000);

  test("Ctrl+C también sale", async () => {
    const w = await watching();
    await w.upToDate(5_000);
    w.terminal.press("\u0003");
    expect(await within(w.done)).toMatchObject({ code: 0 });
  }, 30_000);

  test("sin conexión sigue mirando y al volver se pone al día desde el último evento", async () => {
    const w = await watching();
    await w.upToDate(5_000);
    await w.create("Antes del corte");
    await w.upToDate(1_000);
    const first = w.connection();
    const channel = first.sent.find((m) => m.t === "sub")!;
    const { rows } = (await s.db.execute(
      `SELECT id FROM events WHERE board_id = '${channel.channel.slice("board:".length)}' ORDER BY id DESC LIMIT 1`,
    )) as { rows: { id: string }[] };
    const arrived = () =>
      first.received.findIndex((m) => m.t === "event" && m.event.id === rows[0]!.id);
    // La tarea pudo verse por la relectura del arranque: hasta que llega su evento y acaba la lectura
    // que pide, una en camino traería también lo creado durante el corte.
    await until(() => arrived() !== -1, "el último evento");
    await until(
      () => w.me.asked.some(({ at }) => at > first.receivedAt[arrived()]!) && w.me.quiet(300),
      "la lectura que pide el último evento",
    );
    const message = first.received[arrived()]!;
    if (message.t !== "event") throw new Error("no es un evento");
    const last = message.event;

    s.cut();
    try {
      await w.create("Durante el corte");
      await Bun.sleep(300);
      expect(w.frame()).not.toContain("Durante el corte");
    } finally {
      // Si falla, los tests siguientes no heredan el corte.
      s.restore();
    }
    await w.upToDate(15_000);
    expect(w.frame()).toContain("Durante el corte");

    const second = s.connections.at(-1)!;
    expect(second).not.toBe(first);
    expect(second.sent.slice(0, 2)).toEqual([
      { t: "auth", token: w.me.value },
      { t: "sub", channel: channel.channel, since: last.id, sinceAt: last.createdAt },
    ]);
    await w.create("Después del corte");
    await w.upToDate(1_000);
    expect(await w.quit()).toMatchObject({ code: 0 });
  }, 60_000);

  test("con el token revocado deja de mirar y sale con 3", async () => {
    const w = await watching();
    await w.upToDate(5_000);
    await revokeToken(s.db, {
      actor: session(s.world.people.member),
      tokenId: w.me.tokenId,
    });
    expect(await within(w.done)).toMatchObject({
      code: 3,
      err: expect.stringContaining("oken"),
    });
  }, 30_000);

  test("sin acceso al tablero deja de mirar y sale con 5", async () => {
    const terminal = fakeScreen(200);
    const guest = await s.at("guestView", { screen: terminal.screen });
    const done = guest.foco("board", "watch", "Tablero");
    await until(() => terminal.text().includes("Portada"), "el tablero del invitado");
    const { rows } = (await s.db.execute("SELECT id FROM organization WHERE key = 'FOC'")) as {
      rows: { id: string }[];
    };
    await removeMember(s.db, {
      actor: session(s.world.people.owner),
      workspaceId: rows[0]!.id,
      userId: s.world.people.guestView,
    });
    expect(await within(done)).toMatchObject({ code: 5 });
  }, 30_000);

  test("un tablero ajeno no existe: salida 5, sin abrir ningún socket", async () => {
    const me = await s.at("member", { screen: fakeScreen().screen });
    const { rows } = (await s.db.execute(
      `SELECT b.id FROM boards b JOIN organization o ON o.id = b.workspace_id WHERE o.key = 'OTR'`,
    )) as { rows: { id: string }[] };
    const connected = s.connections.length;
    const foreign = await within(me.foco("board", "watch", rows[0]!.id));
    const missing = await within(me.foco("board", "watch", crypto.randomUUID()));
    expect(foreign).toMatchObject({ code: 5 });
    expect(missing).toMatchObject({ code: 5 });
    expect(s.connections.length).toBe(connected);
  }, 30_000);
});

describe("ws.token-auth-first-message", () => {
  test("desde el binario: `auth` primero, sin cookie ni Origin, y el token solo ahí", async () => {
    const me = await s.at("member");
    const connected = s.connections.length;
    let screen = "";
    const decoder = new TextDecoder();
    const binary = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL("./main.ts", import.meta.url)),
        "board",
        "watch",
        "Tablero",
      ],
      {
        // Solo lo necesario: con `CI` en el entorno, Ink no redibuja.
        env: {
          ...me.env,
          PATH: process.env["PATH"] ?? "",
          HOME: me.io.configDir,
          XDG_CONFIG_HOME: me.io.configDir,
          TERM: "xterm-256color",
        },
        terminal: {
          cols: 200,
          rows: 40,
          data: (_, data) => void (screen += decoder.decode(data, { stream: true })),
        },
      },
    );
    try {
      let exited = false;
      void binary.exited.then(() => (exited = true));
      await until(
        () => exited || Bun.stripANSI(screen).includes("Portada"),
        `el tablero en:\n${screen}`,
        15_000,
      );
      expect(Bun.stripANSI(screen)).toContain("Portada");
      const connection = s.connections[connected]!;
      expect(connection.sent[0]).toEqual({ t: "auth", token: me.value });
      expect(connection.sent[1]).toMatchObject({ t: "sub" });
      expect(connection.received[0]).toEqual({ t: "ready" });
      expect(connection.headers.get("cookie")).toBeNull();
      expect(connection.headers.get("origin")).toBeNull();
      expect(connection.headers.get("authorization")).toBeNull();
      expect(connection.url).not.toContain(me.value);
      binary.terminal!.write("q");
      expect(await within(binary.exited)).toBe(0);
      expect(screen).not.toContain(me.value);
    } finally {
      binary.kill();
      await binary.exited;
      binary.terminal!.close();
    }
  }, 30_000);
});

describe("adv.cli.terminal-escapes", () => {
  test("eventos en vivo: nada de lo que escribió alguien manda en la terminal", async () => {
    const w = await watching();
    await w.upToDate(5_000);
    const key = await w.create("Trampa");
    await w.upToDate(1_000);
    const evil = "\u001b]0;roto\u0007\u001b[5;5H\u009b31m\u202e\r✘ falso\nFOC-666 " + w.me.value;
    const quote = `'${evil.replaceAll("'", "''")}'`;
    // Por la API no entrarían: se escriben en la base y los trae el evento siguiente.
    await s.db.execute(`UPDATE tasks SET title = ${quote} WHERE number = ${key.slice(4)}`);
    await s.db.execute(`UPDATE columns SET name = ${quote} WHERE name = 'En curso'`);
    try {
      expect((await w.other.foco("task", "move", key, "--to", "Cerrada")).code).toBe(0);
      await until(() => w.frame().includes("falso"), `el título nuevo en:\n${w.frame()}`, 1_000);
      const raw = w.terminal.raw();
      for (const hostile of ["\u001b]0;", "\u0007", "\u001b[5;5H", "\u009b", "\u202e", "\r✘"]) {
        expect([hostile, raw.includes(hostile)]).toEqual([hostile, false]);
      }
      expect(w.terminal.text()).not.toMatch(/^(✘ falso|FOC-666)/m);
      expect(raw).not.toContain(w.me.value);
    } finally {
      await s.db.execute(`UPDATE columns SET name = 'En curso' WHERE name = ${quote}`);
      await w.quit();
    }
  }, 30_000);
});

describe("foco board watch al día", () => {
  test("tras un `resync`, sigue sin conexión hasta que consigue leer el tablero", async () => {
    let failing = false;
    let failed = 0;
    const other = await s.at("member");
    const terminal = fakeScreen(200);
    const me = await s.at("member", {
      screen: terminal.screen,
      fetch: async (request) => {
        if (failing && request.url.includes("tasks.list")) {
          failed += 1;
          throw new TypeError("sin red");
        }
        return s.handler(request);
      },
    });
    const connected = s.connections.length;
    const done = me.foco("board", "watch", "Tablero");
    /** Lo último dibujado, desde la cabecera. */
    const frame = () => {
      const text = terminal.text();
      return text.slice(Math.max(0, text.lastIndexOf(" / Tablero")));
    };
    await until(() => frame().includes("[q] salir"), "el tablero");
    try {
      failing = true;
      s.cut();
      await until(() => frame().includes("Sin conexión"), `el aviso en:\n${frame()}`);
      const made = await other.foco("task", "create", "--title", "Sin leer", "--board", "Tablero");
      expect(made.code).toBe(0);
      s.restore();
      // Sin ningún evento recibido no hay desde dónde pedir: el worker contesta con `resync`.
      const second = () => s.connections.slice(connected + 1).at(-1);
      await until(
        () => second()?.received.some(({ t }) => t === "subscribed") === true && failed > 0,
        "la nueva suscripción y su lectura fallida",
        15_000,
      );
      expect(second()!.received.map(({ t }) => t)).toContain("resync");
      await Bun.sleep(500);
      expect(frame()).toContain("Sin conexión");
      expect(frame()).not.toContain("Sin leer");

      failing = false;
      await until(
        () => frame().includes("Sin leer") && !frame().includes("Sin conexión"),
        `el tablero al día en:\n${frame()}`,
        20_000,
      );
    } finally {
      failing = false;
      s.restore();
      terminal.press("q");
      expect(await within(done)).toMatchObject({ code: 0 });
    }
  }, 60_000);

  test("la cabecera sigue al tablero y a su proyecto cuando cambian de nombre", async () => {
    // El minuto entre lecturas acaba cuando lo dice el test.
    let minute = Promise.withResolvers<void>();
    const w = await watching("Tablero", {
      sleep: (ms, signal) =>
        ms === 60_000 ? Promise.race([minute.promise, sleep(ms, signal)]) : sleep(ms, signal),
    });
    await w.upToDate(5_000);
    const { rows } = (await s.db.execute(
      `SELECT b.id AS board, p.id AS project, p.name FROM boards b
       JOIN projects p ON p.id = b.project_id JOIN organization o ON o.id = b.workspace_id
       WHERE o.key = 'FOC' AND b.name = 'Tablero'`,
    )) as { rows: { board: string; project: string; name: string }[] };
    const { board, project, name } = rows[0]!;
    const actor = session(s.world.people.owner);
    /** La última cabecera dibujada es esta. */
    const headed = (header: string) => {
      const drawn = w.terminal.text();
      const last = drawn.slice(drawn.lastIndexOf(" / ") - header.indexOf(" / "));
      return last.startsWith(header);
    };
    expect(headed(`${name} / Tablero`)).toBe(true);
    try {
      await renameBoard(s.db, { actor, boardId: board, name: "Rebautizado" });
      await until(
        () => headed(`${name} / Rebautizado`),
        `la cabecera con el tablero nuevo en:\n${w.terminal.text().slice(-600)}`,
        2_000,
      );
      // El cambio de nombre del proyecto no llega al canal del tablero: se ve en la lectura de cada
      // minuto, sin que cambie nada más. Antes, que no quede ninguna otra lectura en camino.
      await until(() => w.me.quiet(300), "el final de las lecturas del cambio anterior");
      await renameProject(s.db, { actor, projectId: project, name: "Otro proyecto" });
      await Bun.sleep(300);
      expect(headed(`${name} / Rebautizado`)).toBe(true);
      const ended = minute;
      minute = Promise.withResolvers();
      ended.resolve();
      await until(
        () => headed("Otro proyecto / Rebautizado"),
        `la cabecera con el proyecto nuevo en:\n${w.terminal.text().slice(-600)}`,
        5_000,
      );
    } finally {
      await w.quit();
      await renameBoard(s.db, { actor, boardId: board, name: "Tablero" });
      await renameProject(s.db, { actor, projectId: project, name });
    }
  }, 30_000);

  // Con tres llamadas por lectura, un tablero movido agotaba en un minuto la cuota del token.
  test("cada lectura es una sola petición", async () => {
    const w = await watching();
    await w.upToDate(5_000);
    await until(() => w.me.quiet(300), "el final de las lecturas del arranque");
    const before = w.me.asked.length;
    for (const title of ["Uno", "Dos", "Tres"]) {
      await w.create(title);
      await w.upToDate(1_000);
    }
    await until(() => w.me.quiet(300), "el final de las lecturas");
    const read = w.me.asked.slice(before).map(({ path }) => path);
    expect(read.length).toBeGreaterThanOrEqual(3);
    expect(new Set(read)).toEqual(new Set(["/api/trpc/tasks.list"]));
    await w.quit();
  }, 30_000);
});

describe("ws.token-auth-first-message", () => {
  test("desde el binario compilado: dibuja el tablero, con `auth` primero y el token solo ahí", async () => {
    const compiled = await compiledBinary();
    const me = await s.at("member");
    const connected = s.connections.length;
    let screen = "";
    const decoder = new TextDecoder();
    const binary = Bun.spawn([compiled, "board", "watch", "Tablero"], {
      // Solo lo necesario, y sin Bun en el PATH.
      env: {
        ...me.env,
        PATH: "",
        HOME: me.io.configDir,
        XDG_CONFIG_HOME: me.io.configDir,
        TERM: "xterm-256color",
      },
      terminal: {
        cols: 200,
        rows: 40,
        data: (_, data) => void (screen += decoder.decode(data, { stream: true })),
      },
    });
    try {
      let exited = false;
      void binary.exited.then(() => (exited = true));
      await until(
        () => exited || Bun.stripANSI(screen).includes("Portada"),
        `el tablero en:\n${screen}`,
        15_000,
      );
      expect(Bun.stripANSI(screen)).toContain("Portada");
      expect(s.connections[connected]!.sent[0]).toEqual({ t: "auth", token: me.value });
      binary.terminal!.write("q");
      expect(await within(binary.exited)).toBe(0);
      expect(screen).not.toContain(me.value);
    } finally {
      binary.kill();
      await binary.exited;
      binary.terminal!.close();
    }
  }, 180_000);
});
