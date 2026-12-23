// Servicio `migrate` contra el Postgres de compose (D29), cada caso sobre una base vacía propia:
// migra y repite sin cambios; con otro esquema delante en `search_path` las tablas van a `public`,
// también si la URL trae sus propias `options` (fila 22); si el servidor rechaza el `BEGIN` sin
// cerrar la conexión (un proxy de prueba), falla, devuelve el control y no deja la conexión abierta
// (fila 21); y no da por buena una base con un workspace sin owner (fila 45).
import { afterAll, expect, test } from "bun:test";
import { Pool } from "pg";
import { createLogger } from "../log";
import { runMigrations } from "./migrations";

const base = process.env["DATABASE_URL"];
if (base === undefined || base === "") throw new Error("hace falta DATABASE_URL (dev o CI)");
const admin = new Pool({ connectionString: base, max: 1, connectionTimeoutMillis: 10_000 });
const created: string[] = [];
afterAll(async () => {
  for (const name of created) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
});

async function emptyDb() {
  const name = `foco_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  await admin.query(`CREATE DATABASE ${name}`);
  created.push(name);
  const url = new URL(base!);
  url.pathname = `/${name}`;
  return { name, url: url.toString() };
}

function capture() {
  const lines: string[] = [];
  const log = createLogger(
    { service: "migrate", level: "info" },
    { write: (line: string) => lines.push(line) },
  );
  return { log, text: () => lines.join("") };
}

async function withDb<T>(url: string, run: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    return await run(pool);
  } finally {
    await pool.end();
  }
}

test("migra una base vacía y una segunda pasada no cambia nada", async () => {
  const { url } = await emptyDb();
  const { log } = capture();
  expect(await runMigrations(url, { log })).toBe(true);
  expect(await runMigrations(url, { log })).toBe(true);
});

test("fila 22: con otro esquema delante en search_path, las tablas van a public", async () => {
  const { name, url } = await emptyDb();
  await withDb(url, (pool) => pool.query("CREATE SCHEMA app"));
  await admin.query(`ALTER DATABASE ${name} SET search_path = app, public`);
  const { log, text } = capture();
  // Unas `options` propias en la URL (mandan sobre las del cliente) no cambian el resultado.
  const withOptions = new URL(url);
  withOptions.searchParams.set("options", "-c statement_timeout=600000");
  expect(await runMigrations(withOptions.toString(), { log })).toBe(true);
  const found = await withDb(url, (pool) =>
    pool.query<{ pub: string | null; app: string | null }>(
      "SELECT to_regclass('public.events')::text AS pub, to_regclass('app.events')::text AS app",
    ),
  );
  expect(found.rows[0]).toEqual({ pub: "events", app: null });
  expect(text()).toContain("migraciones aplicadas");
});

test("migra con btree_gist ya instalada en otro esquema", async () => {
  const { url } = await emptyDb();
  await withDb(url, async (pool) => {
    await pool.query("CREATE SCHEMA extensiones");
    await pool.query("CREATE EXTENSION btree_gist SCHEMA extensiones");
  });
  expect(await runMigrations(url, { log: capture().log })).toBe(true);
  const found = await withDb(url, (pool) =>
    pool.query("SELECT 1 FROM pg_constraint WHERE conname = 'pomodoro_pauses_no_overlap'"),
  );
  expect(found.rowCount).toBe(1);
});

/**
 * Proxy TCP hacia el Postgres de compose que contesta con un error a cada `BEGIN` (consulta simple)
 * sin cerrar la conexión, y deja pasar todo lo demás. Cuenta los `BEGIN` rechazados y las
 * conexiones abiertas.
 */
function rejectingBeginProxy() {
  const target = new URL(base!);
  const state = { rejected: 0, open: 0 };
  const message = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(5 + body.length);
    out[0] = type.charCodeAt(0);
    new DataView(out.buffer).setInt32(1, 4 + body.length);
    out.set(body, 5);
    return out;
  };
  const text = new TextEncoder();
  const error = message(
    "E",
    text.encode("SERROR\0VERROR\0C0A000\0MBEGIN rechazado por el proxy de prueba\0\0"),
  );
  const ready = message("Z", text.encode("I"));
  interface Link {
    buffer: Uint8Array;
    startup: boolean;
    upstream: { write(data: Uint8Array): number; end(): void } | null;
    pending: Uint8Array[];
  }
  const server = Bun.listen<Link>({
    hostname: "0.0.0.0",
    port: 0,
    socket: {
      open(client) {
        state.open++;
        client.data = { buffer: new Uint8Array(0), startup: false, upstream: null, pending: [] };
        void Bun.connect({
          hostname: target.hostname,
          port: Number(target.port || 5432),
          socket: {
            data: (_upstream, chunk) => void client.write(chunk),
            close: () => void client.end(),
            error: () => void client.end(),
          },
        }).then((upstream) => {
          client.data.upstream = upstream;
          for (const chunk of client.data.pending.splice(0)) upstream.write(chunk);
        });
      },
      data(client, chunk) {
        const link = client.data;
        const merged = new Uint8Array(link.buffer.length + chunk.length);
        merged.set(link.buffer);
        merged.set(chunk, link.buffer.length);
        link.buffer = merged;
        for (;;) {
          const view = new DataView(link.buffer.buffer, link.buffer.byteOffset);
          // El mensaje de arranque no lleva byte de tipo; los demás, sí.
          const header = link.startup ? 5 : 4;
          if (link.buffer.length < header) break;
          const size = link.startup ? 1 + view.getInt32(1) : view.getInt32(0);
          if (link.buffer.length < size) break;
          const piece = link.buffer.slice(0, size);
          link.buffer = link.buffer.slice(size);
          const isBegin =
            link.startup &&
            piece[0] === "Q".charCodeAt(0) &&
            /^\s*begin\b/i.test(new TextDecoder().decode(piece.slice(5)));
          link.startup = true;
          if (isBegin) {
            state.rejected++;
            client.write(error);
            client.write(ready);
          } else if (link.upstream === null) {
            link.pending.push(piece);
          } else {
            link.upstream.write(piece);
          }
        }
      },
      close(client) {
        state.open--;
        client.data.upstream?.end();
      },
    },
  });
  return { port: server.port, state, stop: () => server.stop(true) };
}

test("fila 21: si el servidor rechaza el BEGIN sin cerrar la conexión, falla y la cierra", async () => {
  const { url } = await emptyDb();
  const proxy = rejectingBeginProxy();
  try {
    const through = new URL(url);
    through.hostname = "127.0.0.1";
    through.port = String(proxy.port);
    const { log, text } = capture();
    const started = performance.now();
    expect(await runMigrations(through.toString(), { log })).toBe(false);
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(proxy.state.rejected).toBeGreaterThan(0);
    expect(text()).toContain("las migraciones fallaron");
    for (let i = 0; i < 100 && proxy.state.open > 0; i++) await Bun.sleep(20);
    expect(proxy.state.open).toBe(0);
  } finally {
    proxy.stop();
  }
});

test("una URL que no se puede usar (certificado inexistente) falla con diagnóstico", async () => {
  const url = new URL(base);
  url.searchParams.set("sslmode", "verify-full");
  url.searchParams.set("sslrootcert", "/no/existe/ca.pem");
  const { log, text } = capture();
  expect(await runMigrations(url.toString(), { log })).toBe(false);
  expect(text()).toContain("las migraciones fallaron");
});

test("fila 45: una base con un workspace sin owner no se da por migrada", async () => {
  const { url } = await emptyDb();
  const { log } = capture();
  expect(await runMigrations(url, { log })).toBe(true);
  // Una fila anterior al trigger de la 0006: se inserta con los triggers desactivados.
  const orphan = crypto.randomUUID();
  await withDb(url, async (pool) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "INSERT INTO organization (id, name, slug, key) VALUES ($1, 'Huérfano', 'huerfano', 'HUE')",
        [orphan],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  });
  const second = capture();
  expect(await runMigrations(url, { log: second.log })).toBe(false);
  expect(second.text()).toContain("sin owner");
  expect(second.text()).toContain(orphan);
});

test("un destino que no existe falla con diagnóstico", async () => {
  const url = new URL(base);
  url.pathname = "/foco_no_existe_migrate";
  const { log, text } = capture();
  expect(await runMigrations(url.toString(), { log })).toBe(false);
  expect(text()).toContain("las migraciones fallaron");
});
