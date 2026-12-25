import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp();
});
afterAll(() => s.tearDown());

type Foco = Awaited<ReturnType<typeof s.loggedIn>>["foco"];

/** Lo que responde en JSON un comando que debe salir bien. */
async function data<T>(foco: Foco, ...argv: string[]): Promise<T> {
  const { code, out, err } = await foco("--json", ...argv);
  if (code !== 0) throw new Error(`${argv.join(" ")} → ${code}: ${err}`);
  return JSON.parse(out) as T;
}

interface Shown {
  key: string;
  title: string;
  column: { name: string };
  [field: string]: unknown;
}
const show = (foco: Foco, key: string) => data<Shown>(foco, "task", "show", key);
const create = async (foco: Foco, title: string, ...argv: string[]) =>
  (await data<{ key: string }>(foco, "task", "create", "--title", title, ...argv)).key;
const eventCount = async () =>
  ((await s.db.execute("SELECT count(*)::int AS n FROM events")).rows[0] as { n: number }).n;

describe("proyectos, carpetas y tableros", () => {
  test("se listan los del workspace activo, y los archivados no", async () => {
    const { foco } = await s.loggedIn("member");
    expect((await foco("project", "list")).out).toBe(
      "PROYECTO   TABLEROS\nInterno    1\nProducto   2\n",
    );
    expect((await foco("folder", "list", "--project", "producto")).out).toContain("Lanzamiento");
    expect((await foco("board", "list")).out).toContain("Campaña   Producto   Lanzamiento");
    const only = await data<{ name: string }[]>(foco, "board", "list", "--project", "Interno");
    expect(only.map(({ name }) => name)).toEqual(["General"]);

    await s.db.execute("UPDATE projects SET archived_at = now() WHERE slug = 'interno'");
    try {
      for (const argv of [
        ["project", "list"],
        ["board", "list"],
        ["task", "list"],
      ]) {
        const found = await data<unknown[] | { tasks: unknown[] }>(foco, ...argv);
        expect(Array.isArray(found) ? found : found.tasks).not.toContainEqual(
          expect.objectContaining({ project: "Interno" }),
        );
      }
      expect((await foco("project", "list")).out).not.toContain("Interno");
      const denied = await foco("task", "move", "FOC-5", "--to", "Hecho");
      expect([denied.code, denied.err]).toEqual([1, expect.stringContaining("archivado")]);
    } finally {
      await s.db.execute("UPDATE projects SET archived_at = NULL WHERE slug = 'interno'");
    }
  });

  test("project create, y un nombre que vale para dos tableros no se adivina", async () => {
    const { foco } = await s.loggedIn("member");
    expect((await foco("project", "create", "Otro sitio")).out).toBe(
      "✔ Proyecto «Otro sitio» creado\n",
    );
    expect((await foco("project", "create", "  ")).code).toBe(2);
    await s.db.execute("UPDATE boards SET name = 'General' WHERE slug = 'tablero'");
    try {
      const { code, err } = await foco("board", "show", "General");
      expect([code, err]).toEqual([2, expect.stringContaining("«Producto/General»")]);
      expect((await foco("board", "show", "producto / general")).out).toContain("Portada");
    } finally {
      await s.db.execute("UPDATE boards SET name = 'Tablero' WHERE slug = 'tablero'");
    }
  });

  test("board show dibuja las columnas con sus tareas", async () => {
    const { foco } = await s.loggedIn("member");
    const { out } = await foco("board", "show", "campana");
    expect(out).toContain(
      "Producto / Campaña\n\nPor hacer (1)\n FOC-4   Anuncio\n\nEn curso (0)\n",
    );
    const { code, err } = await foco("board", "show", "No está");
    expect([code, err]).toEqual([5, "✘ No existe el tablero «No está» o no tienes acceso.\n"]);
  });
});

describe("crear carpetas y tableros (DP-22)", () => {
  test("un proyecto nuevo se llena desde la terminal", async () => {
    const { foco } = await s.loggedIn("member");
    await foco("project", "create", "Obra");
    expect((await foco("folder", "create", "Planos", "--project", "obra")).out).toBe(
      "✔ Carpeta «Planos» creada en «Obra»\n",
    );
    const argv = ["Cocina", "--project", "Obra", "--folder", "planos"];
    expect((await foco("board", "create", ...argv)).out).toBe(
      "✔ Tablero «Cocina» creado en «Obra»\n",
    );
    const { boardId } = await data<{ boardId: string }>(
      foco,
      ...["board", "create", "Baño", "--project", "Obra"],
    );
    expect(boardId).toMatch(/^[\da-f-]{36}$/);
    expect(await data(foco, "board", "list", "--project", "Obra")).toEqual([
      expect.objectContaining({ name: "Baño", folder: null }),
      expect.objectContaining({ name: "Cocina", folder: "Planos" }),
    ]);
    // Nace con columnas: se puede usar ya.
    const key = await create(foco, "Azulejos", "--board", "Obra/Cocina");
    expect((await show(foco, key)).column.name).not.toBe("");
  });

  test("sin proyecto, con uno que no está o sin permiso, no se crea nada", async () => {
    const { foco } = await s.loggedIn("member");
    const before = await eventCount();
    for (const [code, argv] of [
      [2, ["folder", "create", "Suelta"]],
      [2, ["board", "create", "Suelto"]],
      [5, ["folder", "create", "Suelta", "--project", "Nada"]],
      [5, ["board", "create", "Suelto", "--project", "Producto", "--folder", "Nada"]],
      // La carpeta es de otro proyecto.
      [5, ["board", "create", "Suelto", "--project", "Interno", "--folder", "Lanzamiento"]],
      [2, ["folder", "create", " ", "--project", "Producto"]],
    ] as const) {
      expect([argv, (await foco(...argv)).code]).toEqual([argv, code]);
    }
    const reader = await s.loggedIn("member", ["read"]);
    const refused = await reader.foco("board", "create", "Suelto", "--project", "Producto");
    expect(refused.code).toBe(4);
    expect(await eventCount()).toBe(before);
  });
});

describe("papelera", () => {
  test("task list --trashed enseña lo que se puede restaurar, y solo eso", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Sin querer", "--board", "Tablero");
    await create(foco, "Con ella", "--parent", key);
    await foco("task", "trash", key);
    const { out } = await foco("task", "list", "--trashed");
    expect(out).toMatch(/^CLAVE +TÍTULO +PROYECTO +ENVIADA\n/);
    expect(out).toMatch(new RegExp(`${key} +Sin querer +Producto +\\d{4}-\\d\\d-\\d\\d\n`));
    expect(out).not.toContain("Con ella");
    const trashed = await data<{ tasks: unknown[] }>(foco, "task", "list", "--trashed");
    expect(trashed).toMatchObject({ truncated: false });
    expect(trashed.tasks).toContainEqual(
      expect.objectContaining({ key, subtasks: 1, restore: "yes" }),
    );
    expect((await foco("task", "list", "--trashed", "--mine")).code).toBe(2);
    await foco("task", "restore", key);
    expect((await foco("task", "list", "--trashed")).out).not.toContain("Sin querer");
  });

  test("llega entera aunque no quepa en una página", async () => {
    const { foco } = await s.loggedIn("member");
    const { boardId, columns } = s.world.work.boards.tablero;
    await s.db.execute(`INSERT INTO tasks
        (workspace_id, number, board_id, column_id, title, position, deleted_at)
      SELECT '${s.world.workspaces.foc}', 4000 + n, '${boardId}', '${columns.active}',
        'Tirada ' || n, 'b' || lpad(n::text, 5, '0'), now() FROM generate_series(1, 120) n`);
    try {
      const { tasks } = await data<{ tasks: { title: string }[] }>(
        foco,
        ...["task", "list", "--trashed"],
      );
      const found = tasks.filter(({ title }) => title.startsWith("Tirada "));
      expect(new Set(found.map(({ title }) => title)).size).toBe(120);
    } finally {
      await s.db.execute("DELETE FROM tasks WHERE title LIKE 'Tirada %'");
    }
  });
});

describe("tareas", () => {
  test("crear con todo, ver, cambiar, mover y terminar", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(
      foco,
      "Configurar; $(id) 'despliegue'",
      ...["--board", "Tablero", "--column", "en curso", "--priority", "high"],
      ...["--due", "2031-01-31T17:00", "--start", "2031-01-01", "--estimate", "90"],
      ...["--assign", "@owner", "--assign", "member", "--tag", "infra", "--tag", "Nuevo tag"],
      ...["--description", "Primera\nSegunda"],
    );
    expect(await show(foco, key)).toMatchObject({
      title: "Configurar; $(id) 'despliegue'",
      descriptionMd: "Primera\nSegunda",
      priority: "high",
      column: { name: "En curso" },
      startDate: "2031-01-01",
      startTime: null,
      dueDate: "2031-01-31",
      dueTime: "17:00",
      estimateMinutes: 90,
      assignees: [{ handle: "owner" }, { handle: "member" }],
      tags: [{ name: "infra" }, { name: "Nuevo tag" }],
    });
    const { out } = await foco("task", "show", key.toLowerCase());
    for (const line of ["Vence        2031-01-31 17:00", "Prioridad    alta", "  Segunda"]) {
      expect(out).toContain(line);
    }

    expect((await foco("task", "update", key, "--title", "-5 grados", "--due", "none")).code).toBe(
      0,
    );
    expect(await show(foco, key)).toMatchObject({
      title: "-5 grados",
      dueDate: null,
      dueTime: null,
      startDate: "2031-01-01",
    });
    expect((await foco("task", "move", key, "--to", "por hacer")).out).toBe(
      `✔ ${key} → Por hacer\n`,
    );
    expect((await foco("task", "done", key)).out).toBe(`✔ ${key} → Hecho\n`);
    expect((await foco("task", "done", key)).out).toBe("Ya estaba así.\n");
  });

  test("subtareas, personas y tags", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Padre", "--board", "Tablero");
    const child = await create(foco, "Hija", "--parent", key);
    expect(await show(foco, child)).toMatchObject({ parent: { key } });
    expect((await foco("task", "create", "--title", "Nieta", "--parent", child)).err).toContain(
      "no puede tener subtareas",
    );
    expect((await foco("task", "assign", key, "@owner")).out).toBe(`✔ ${key}: @owner\n`);
    expect((await foco("task", "assign", key, "@MEMBER")).out).toBe(`✔ ${key}: @owner @member\n`);
    expect((await foco("task", "assign", key, "@member")).out).toBe("Ya estaba así.\n");
    expect((await foco("task", "unassign", key, "@owner")).out).toBe(`✔ ${key}: @member\n`);
    expect((await foco("task", "unassign", key, "@owner")).code).toBe(5);
    // Quien no puede verla no se puede asignar, y no se dice si existe.
    expect((await foco("task", "assign", key, "@outsider")).code).toBe(5);

    const tagged = await foco("task", "tag", key, "--add", "uno", "--add", "Dos");
    expect(tagged.out).toBe(`✔ ${key}: Dos, uno\n`);
    expect((await foco("task", "tag", key, "--add", "UNO", "--remove", "dos")).out).toBe(
      `✔ ${key}: uno\n`,
    );
    expect((await foco("task", "tag", key, "--remove", "dos")).code).toBe(5);
  });

  test("transferir, papelera y vuelta", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Viajera", "--board", "Tablero", "--column", "En curso");
    const child = await create(foco, "Con ella", "--parent", key);
    expect((await foco("task", "transfer", child, "--board", "Campaña")).err).toContain("padre");
    expect((await foco("task", "transfer", key, "--board", "Producto/Campaña")).out).toBe(
      `✔ ${key} → Campaña · En curso\n`,
    );
    expect((await foco("task", "transfer", key, "--board", "Campaña")).code).toBe(5);
    expect((await foco("task", "trash", key)).out).toContain("con su subtarea");
    expect((await foco("task", "show", key)).out).toContain("(en la papelera)");
    const denied = await foco("task", "move", key, "--to", "Hecho");
    expect([denied.code, denied.err]).toEqual([1, expect.stringContaining("papelera")]);
    expect((await foco("task", "restore", key)).code).toBe(0);
    expect(await show(foco, child)).toMatchObject({ trashed: false });
  });

  test("list: por plazo, columna, tablero y proyecto; --mine, sin lo terminado", async () => {
    const { foco } = await s.loggedIn("admin");
    const board = ["--board", "General"];
    const mine = ["--assign", "@admin"];
    const zone = await s.db.execute(
      "SELECT (now() AT TIME ZONE timezone)::date::text AS today FROM \"user\" WHERE handle = 'admin'",
    );
    const { today } = zone.rows[0] as { today: string };
    const late = await create(foco, "Tarde", ...board, ...mine, "--due", "2020-01-01");
    const now = await create(foco, "Hoy mismo", ...board, ...mine, "--due", `${today}T23:59`);
    const other = await create(foco, "De nadie", ...board, "--due", today);
    const done = await create(foco, "Hecha", ...board, ...mine, "--column", "Hecho");
    const keys = async (...argv: string[]) =>
      (await data<{ tasks: { key: string }[] }>(foco, "task", "list", ...argv)).tasks.map(
        ({ key }) => key,
      );

    expect(await keys("--mine")).toEqual([late, now]);
    expect(await keys("--mine", "--due", "today")).toEqual([now]);
    expect(await keys("--mine", "--project", "Producto")).toEqual([]);
    expect(await keys("--mine", "--column", "por hacer", ...board)).toEqual([late, now]);
    expect(await keys("--due", "today")).toEqual([now, other]);
    expect(await keys("--due", "overdue", "--project", "Interno")).toEqual([late]);
    expect(await keys("--column", "Hecho", ...board)).toEqual([done]);
    // Todas las del workspace, también las subtareas.
    expect(await keys()).toEqual(expect.arrayContaining(["FOC-1", "FOC-3", "FOC-4", "FOC-5"]));
    const { out } = await foco("task", "list", "--mine");
    expect(out).toMatch(/^CLAVE +TÍTULO +COLUMNA +VENCE\n/);
    expect(out).toMatch(/Tarde +Por hacer +2020-01-01 \(vencida\)\n/);
    expect(out).toMatch(/Hoy mismo +Por hacer +hoy 23:59\n/);
    const { code, err } = await foco("task", "list", "--due", "ayer");
    expect([code, err]).toEqual([2, expect.stringContaining("Puede ser: overdue, today, week")]);
  });

  test("Mis tareas llega entera aunque un grupo no quepa en una página", async () => {
    const { foco } = await s.loggedIn("owner");
    const { boardId, columns } = s.world.work.boards.interno;
    await s.db.execute(`WITH made AS (
        INSERT INTO tasks (workspace_id, number, board_id, column_id, title, position)
        SELECT '${s.world.workspaces.foc}', 1000 + n, '${boardId}', '${columns.not_started}',
          'Lote ' || n, 'b' || lpad(n::text, 5, '0') FROM generate_series(1, 230) n
        RETURNING id)
      INSERT INTO task_assignees (task_id, user_id)
      SELECT id, '${s.world.people.owner}' FROM made`);
    const { tasks: rows } = await data<{ tasks: { key: string; title: string }[] }>(
      foco,
      ...["task", "list", "--mine"],
    );
    const lot = rows.filter(({ title }) => title.startsWith("Lote "));
    expect(new Set(lot.map(({ key }) => key)).size).toBe(230);
    expect(lot).toHaveLength(230);
    await s.db.execute("DELETE FROM tasks WHERE title LIKE 'Lote %'");
  });

  test("la clave dice el workspace; lo ajeno no existe, se escriba como se escriba", async () => {
    const { foco } = await s.loggedIn("member");
    for (const ref of ["OTR-1", "FOC-9999", "nada", "FOC-1; DROP", s.world.work.tasks.factura.id]) {
      for (const argv of [
        ["show", ref],
        ["update", ref, "--title", "x"],
        ["move", ref, "--to", "Hecho"],
        ["trash", ref],
        ["restore", ref],
      ]) {
        const { code, err } = await foco("task", ...argv);
        expect([argv, code, err]).toEqual([
          argv,
          5,
          `✘ No existe la tarea ${ref} o no tienes acceso.\n`,
        ]);
      }
    }
    // Con otro workspace activo, la clave sigue siendo suficiente.
    const { value } = await s.issue("member");
    const other = s.machine({
      env: { FOCO_URL: "https://foco.test", FOCO_TOKEN: value, FOCO_WORKSPACE: "OTR" },
    });
    expect((await other.foco("task", "show", "FOC-1")).code).toBe(0);
    expect((await other.foco("task", "list")).code).toBe(5);
  });

  test("lo mal escrito sale con 2 y dice qué falta, sin crear nada", async () => {
    const { foco } = await s.loggedIn("member");
    const before = await eventCount();
    const board = ["--board", "Tablero"];
    for (const [argv, said, code] of [
      [["create", ...board], "--title", 2],
      [["create", "--title", "x"], "--board", 2],
      [["create", "--title", " ", ...board], "el título", 2],
      [["create", "--title", "x", ...board, "--due", "mañana"], "2027-01-31", 2],
      [["create", "--title", "x", ...board, "--due", "2027-02-30"], "vencimiento", 2],
      [["create", "--title", "x", ...board, "--estimate", "1h"], "minutos", 2],
      [["create", "--title", "x", ...board, "--priority", "alta"], "urgent", 2],
      [
        ["create", "--title", "x", ...board, "--start", "2027-02-02", "--due", "2027-02-01"],
        "vencer",
        2,
      ],
      [["create", "--title", "x", ...board, "--column", "Nada"], "Hay: Por hacer, En curso", 5],
      [["create", "--title", "x", ...board, "--assign", "@nadie"], "la persona «nadie»", 5],
      [["update", "FOC-1"], "--title", 2],
      [["tag", "FOC-1"], "--add", 2],
    ] as const) {
      const result = await foco("task", ...argv);
      expect([argv, result.code, result.err]).toEqual([argv, code, expect.stringContaining(said)]);
    }
    expect(await eventCount()).toBe(before);
  });

  test("si algo falla tras crearla, dice qué clave tiene", async () => {
    const { foco } = await s.loggedIn("member");
    const { code, err } = await foco(
      ...["task", "create", "--title", "A medias", "--board", "Tablero", "--tag", "x".repeat(60)],
    );
    expect([code, err]).toEqual([2, expect.stringMatching(/^✘ FOC-\d+ se ha creado, pero/)]);
  });

  test("la descripción puede llegar por la entrada", async () => {
    const { io, foco } = await s.loggedIn("member");
    const piped = s.machine({ configDir: io.configDir, stdin: "# Hola\n\n- uno\n" });
    const key = await create(piped.foco, "Larga", "--board", "Tablero", "--description", "-");
    expect(await show(foco, key)).toMatchObject({ descriptionMd: "# Hola\n\n- uno" });
  });

  test("un guest con una sola tarea la ve sin sus contenedores", async () => {
    const { foco } = await s.loggedIn("guestComment");
    expect((await foco("task", "show", "FOC-1")).out).not.toContain("Producto");
    expect((await foco("task", "show", "FOC-2")).code).toBe(5);
    expect((await foco("task", "list")).out).toBe("No hay tareas.\n");
    const { code, err } = await foco("task", "move", "FOC-1", "--to", "Hecho");
    expect([code, err]).toEqual([4, "✘ No tienes permiso para hacer esto.\n"]);
  });
});

describe("adv.token.read-scope-writes-cli", () => {
  test("con solo `read`, todo lo que escribe sale con 4 y no cambia nada", async () => {
    const { foco } = await s.loggedIn("member", ["read"]);
    const before = await eventCount();
    for (const argv of [
      ["project", "create", "Colado"],
      ["task", "create", "--title", "x", "--board", "Tablero"],
      ["task", "create", "--title", "x", "--parent", "FOC-1"],
      ["task", "update", "FOC-1", "--title", "x"],
      ["task", "move", "FOC-1", "--to", "Hecho"],
      ["task", "done", "FOC-1"],
      ["task", "transfer", "FOC-1", "--board", "Campaña"],
      ["task", "assign", "FOC-1", "@member"],
      ["task", "unassign", "FOC-1", "@member"],
      ["task", "tag", "FOC-1", "--add", "x"],
      ["task", "trash", "FOC-1"],
      ["task", "restore", "FOC-1"],
    ]) {
      const { code, err } = await foco(...argv);
      expect([argv, code, err]).toEqual([argv, 4, "✘ Tu token no tiene el scope write.\n"]);
    }
    expect(await eventCount()).toBe(before);
    expect((await foco("task", "show", "FOC-1")).code).toBe(0);
  });

  test("con solo `write`, lo que necesita leer lo dice", async () => {
    const { foco } = await s.loggedIn("member", ["write"]);
    for (const argv of [
      ["show", "FOC-1"],
      ["move", "FOC-1", "--to", "Hecho"],
    ]) {
      const { code, err } = await foco("task", ...argv);
      expect([code, err]).toEqual([4, "✘ Tu token no tiene el scope read.\n"]);
    }
    expect((await foco("task", "update", "FOC-2", "--priority", "low")).code).toBe(0);
  });
});

describe("lo que se nombra", () => {
  test("por id, cada llamada va al workspace de la tarea aunque el activo sea otro", async () => {
    const { value } = await s.issue("member");
    const env = { FOCO_URL: "https://foco.test", FOCO_TOKEN: value, FOCO_WORKSPACE: "FOC" };
    await s.db.execute(`INSERT INTO member (organization_id, user_id, role)
      VALUES ('${s.world.workspaces.otr}', '${s.world.people.member}', 'member')`);
    try {
      const { foco } = s.machine({ env });
      const { id } = s.world.work.tasks.factura;
      expect((await foco("task", "tag", id, "--add", "ajeno")).out).toBe("✔ OTR-1: ajeno\n");
      const child = await create(foco, "Parte", "--parent", id, "--tag", "otro más");
      expect(await show(foco, child)).toMatchObject({ tags: [{ name: "otro más" }] });
    } finally {
      await s.db.execute(`DELETE FROM member WHERE user_id = '${s.world.people.member}'
        AND organization_id = '${s.world.workspaces.otr}'`);
    }
  });

  test("crea en el workspace activo: el id de un tablero de otro no existe, ni deja un tag suelto", async () => {
    const { value } = await s.issue("member");
    const env = { FOCO_URL: "https://foco.test", FOCO_TOKEN: value, FOCO_WORKSPACE: "FOC" };
    await s.db.execute(`INSERT INTO member (organization_id, user_id, role)
      VALUES ('${s.world.workspaces.otr}', '${s.world.people.member}', 'member')`);
    try {
      const before = await eventCount();
      const { foco } = s.machine({ env });
      const { boardId } = s.world.work.boards.ajeno;
      const argv = ["task", "create", "--title", "x", "--board", boardId];
      expect((await foco(...argv)).code).toBe(5);
      expect(await eventCount()).toBe(before);
      expect((await s.machine({ env: { ...env, FOCO_WORKSPACE: "OTR" } }).foco(...argv)).code).toBe(
        0,
      );
    } finally {
      await s.db.execute(`DELETE FROM member WHERE user_id = '${s.world.people.member}'
        AND organization_id = '${s.world.workspaces.otr}'`);
    }
  });

  test("por id se encuentra aunque el workspace activo ya no valga", async () => {
    const { value } = await s.issue("member");
    const env = { FOCO_URL: "https://foco.test", FOCO_TOKEN: value, FOCO_WORKSPACE: "OTR" };
    const { foco } = s.machine({ env });
    const { id } = s.world.work.tasks.texto;
    expect((await foco("task", "show", id)).code).toBe(0);
    expect((await foco("task", "update", id, "--priority", "medium")).code).toBe(0);
  });

  test("a quien solo ve otra tarea del tablero no se le asigna una nueva, y no se crea", async () => {
    const { foco } = await s.loggedIn("member");
    await foco("task", "assign", "FOC-1", "@guest_comment");
    const before = await eventCount();
    const argv = ["task", "create", "--title", "x", "--board", "Tablero"];
    expect((await foco(...argv, "--assign", "@guest_comment")).code).toBe(5);
    expect(await eventCount()).toBe(before);
  });

  test("un tag por su id es ese, y uno que no está no se crea", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Con ids", "--board", "Tablero", "--tag", "por id");
    const { tags } = (await show(foco, key)) as unknown as { tags: { tagId: string }[] };
    const other = await create(foco, "Otra", "--board", "Tablero");
    expect((await foco("task", "tag", other, "--add", tags[0]!.tagId)).out).toContain("por id");
    expect((await foco("task", "tag", other, "--add", crypto.randomUUID())).code).toBe(5);
  });

  test("con solo `write` se crean proyectos, y tareas por el id del tablero", async () => {
    const { value } = await s.issue("member", ["write"]);
    const env = { FOCO_URL: "https://foco.test", FOCO_TOKEN: value, FOCO_WORKSPACE: "FOC" };
    const { foco } = s.machine({ env });
    expect((await foco("project", "create", "Solo escribe")).code).toBe(0);
    const { boardId, columns } = s.world.work.boards.tablero;
    const key = await create(foco, "A ciegas", "--board", boardId, "--column", columns.active);
    const reader = await s.loggedIn("member");
    expect(await show(reader.foco, key)).toMatchObject({ column: { name: "En curso" } });
    const homeless = s.machine({ env: { ...env, FOCO_WORKSPACE: "" } });
    expect((await homeless.foco("project", "create", "Sin sitio")).code).toBe(2);
  });

  test("--column no pierde tareas de un tablero con más de las que caben, y admite su id", async () => {
    const { foco } = await s.loggedIn("member");
    const { boardId, columns } = s.world.work.boards.interno;
    await s.db
      .execute(`INSERT INTO tasks (workspace_id, number, board_id, column_id, title, position)
      SELECT '${s.world.workspaces.foc}', 2000 + n, '${boardId}', '${columns.not_started}',
        'Bulto ' || n, 'b' || lpad(n::text, 5, '0') FROM generate_series(1, 1001) n`);
    try {
      const last = await create(foco, "La última", "--board", "General", "--column", "Cerrada");
      for (const column of ["cerrada", columns.closed]) {
        const { out, err } = await foco("task", "list", "--board", "General", "--column", column);
        expect([out, err]).toEqual([expect.stringContaining(last), ""]);
      }
      expect((await foco("task", "list", "--board", "General")).err).toContain("Aviso");
      // Un script no lee los avisos: en JSON va con los datos.
      const cut = await foco("--json", "task", "list", "--board", "General");
      expect([JSON.parse(cut.out).truncated, cut.err]).toEqual([true, ""]);
      const whole = await data(foco, "task", "list", "--board", "General", "--column", "cerrada");
      expect(whole).toMatchObject({ truncated: false });
      expect((await foco("board", "show", "General")).out).toMatch(/Por hacer \(\d+ de \d{4}\)/);
    } finally {
      await s.db.execute("DELETE FROM tasks WHERE title LIKE 'Bulto %'");
    }
  });

  test("a una subtarea se asigna a quien ve a su padre, aunque sea lo único que vea", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Compartida", "--parent", "FOC-1", "--assign", "@guest_comment");
    expect(await show(foco, key)).toMatchObject({ assignees: [{ handle: "guest_comment" }] });
  });

  test("un tag nuevo repetido se crea una vez", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(
      foco,
      "Doble",
      "--board",
      "Tablero",
      "--tag",
      "Nuevo",
      "--tag",
      "nuevo",
    );
    expect(await show(foco, key)).toMatchObject({ tags: [{ name: "Nuevo" }] });
    const again = await foco("task", "tag", key, "--add", "Recién", "--add", "RECIÉN");
    expect(again.out).toBe(`✔ ${key}: Nuevo, Recién\n`);
  });

  test("lo archivado no sale en un listado aunque se nombre, y se dice por qué", async () => {
    const { foco } = await s.loggedIn("member");
    await s.db.execute("UPDATE projects SET archived_at = now() WHERE slug = 'interno'");
    try {
      for (const argv of [
        ["board", "list", "--project", "Interno"],
        ["folder", "list", "--project", "Interno"],
        ["task", "list", "--project", "Interno"],
        ["task", "list", "--board", "General"],
        ["task", "list", "--mine", "--board", "General"],
      ]) {
        const { code, err } = await foco(...argv);
        expect([argv, code, err]).toEqual([argv, 5, expect.stringContaining("archivado")]);
      }
      expect((await foco("board", "show", "General")).code).toBe(0);
    } finally {
      await s.db.execute("UPDATE projects SET archived_at = NULL WHERE slug = 'interno'");
    }
  });

  test("transferir admite la dirección del tablero", async () => {
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Por su dirección", "--board", "tablero");
    expect((await foco("task", "transfer", key, "--board", "campana")).code).toBe(0);
  });
});

describe("adv.cli.terminal-escapes", () => {
  test("nada de lo que escribió alguien manda en la terminal ni finge ser del CLI", async () => {
    // Por la API no entrarían: se escriben en la base, como si un fallo los hubiera dejado pasar.
    const evil = "\u001b[2J\u001b]0;roto\u0007\u009b31m\u202eroto\r✘ falso\nFOC-666";
    const { foco } = await s.loggedIn("member");
    const key = await create(foco, "Trampa", "--board", "Tablero", "--assign", "@member");
    await foco("task", "tag", key, "--add", "trampa");
    const child = await create(foco, "Hija trampa", "--parent", key);
    const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;
    const where = `number IN (${key.slice(4)}, ${child.slice(4)})`;
    await s.db.execute(
      `UPDATE tasks SET title = ${quote(evil)}, description_md = ${quote(evil)} WHERE ${where}`,
    );
    await s.db.execute(`UPDATE boards SET name = ${quote(evil)} WHERE slug = 'campana'`);
    await s.db.execute(`UPDATE tags SET name = ${quote(evil)} WHERE name = 'trampa'`);
    await s.db.execute(`UPDATE columns SET name = ${quote(evil)} WHERE name = 'Cerrada'`);
    await s.db.execute(`UPDATE folders SET name = ${quote(evil)}`);
    for (const argv of [
      ["task", "show", key],
      ["task", "list"],
      ["task", "list", "--mine"],
      ["board", "show", "Tablero"],
      ["board", "list"],
      ["folder", "list"],
      ["task", "move", key, "--to", "no existe"],
      ["task", "transfer", key, "--board", "no existe"],
      ["task", "tag", key, "--add", "otro"],
      ["task", "done", evil],
    ]) {
      for (const mode of [[], ["--json"]]) {
        const { out, err } = await foco(...mode, ...argv);
        expect(out + err).not.toBe("");
        expect(out + err).not.toMatch(/[^\P{Cc}\n]|\p{Bidi_Control}/u);
        // Una línea suya no empieza como las del CLI.
        expect(out).not.toMatch(/^(✘ falso|FOC-666)/m);
      }
    }
  });
});
