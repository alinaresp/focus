// Una conexión inactiva que Postgres corta no tumba el proceso: el pool avisa por `onIdleError`
// (una sola vez), la descarta y la siguiente consulta abre otra. Tampoco una prestada (una
// transacción que espera a otra cosa, como el consumidor del outbox): falla esa transacción y el
// proceso sigue. Contra el Postgres real del contenedor (solo SELECT).
import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { freezingProxy } from "../../test/freezing-proxy";
import { connectDb } from "./connect";

const url = process.env["DATABASE_URL"];

test("una conexión inactiva cortada se avisa y el pool sigue sirviendo", async () => {
  if (url === undefined || url === "")
    throw new Error("hace falta DATABASE_URL (contenedor dev o CI)");
  const errors: Error[] = [];
  const victim = connectDb(url, { max: 1, onIdleError: (error) => errors.push(error) });
  const admin = connectDb(url, { max: 1, onIdleError: () => {} });
  try {
    const result = await victim.db.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
    const [row] = (result as unknown as { rows: { pid: number }[] }).rows;
    await admin.db.execute(sql`SELECT pg_terminate_backend(${row!.pid})`);
    for (let i = 0; i < 100 && errors.length === 0; i++) await Bun.sleep(50);
    expect(errors).toHaveLength(1);
    const after = await victim.db.execute(sql`SELECT 1 AS ok`);
    expect((after as unknown as { rows: unknown[] }).rows).toEqual([{ ok: 1 }]);
  } finally {
    await victim.close();
    await admin.close();
  }
});

test("una conexión prestada que se cae rechaza su transacción sin error sin manejar", async () => {
  if (url === undefined || url === "")
    throw new Error("hace falta DATABASE_URL (contenedor dev o CI)");
  const errors: Error[] = [];
  const service = connectDb(url, { max: 2, onIdleError: (error) => errors.push(error) });
  const admin = connectDb(url, { max: 1, onIdleError: () => {} });
  try {
    const run = service.db.transaction(async (tx) => {
      const result = await tx.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
      const [row] = (result as unknown as { rows: { pid: number }[] }).rows;
      // Otra conexión la corta mientras esta transacción espera sin consulta en curso.
      await admin.db.execute(sql`SELECT pg_terminate_backend(${row!.pid})`);
      await Bun.sleep(200);
      await tx.execute(sql`SELECT 1`);
    });
    await expect(run).rejects.toThrow();
    expect(errors.length).toBeGreaterThan(0);
    const after = await service.db.execute(sql`SELECT 1 AS ok`);
    expect((after as unknown as { rows: unknown[] }).rows).toEqual([{ ok: 1 }]);
  } finally {
    await service.close();
    await admin.close();
  }
});

test("una transacción no dura más de 30 s (transaction_timeout, TRD §7)", async () => {
  if (url === undefined || url === "")
    throw new Error("hace falta DATABASE_URL (contenedor dev o CI)");
  const errors: Error[] = [];
  const service = connectDb(url, { max: 1, onIdleError: (error) => errors.push(error) });
  try {
    const shown = await service.db.execute(sql`SHOW transaction_timeout`);
    expect((shown as unknown as { rows: unknown[] }).rows).toEqual([
      { transaction_timeout: "30s" },
    ]);
    // Pasarse la aborta, también si espera sin consulta en curso (con un límite corto, para no
    // esperar 30 s aquí).
    await service.db.execute(sql`SET transaction_timeout = '100ms'`);
    const slow = service.db.transaction(async (tx) => {
      await Bun.sleep(400);
      await tx.execute(sql`SELECT 1`);
    });
    await expect(slow).rejects.toThrow();
    const after = await service.db.execute(sql`SELECT 1 AS ok`);
    expect((after as unknown as { rows: unknown[] }).rows).toEqual([{ ok: 1 }]);
  } finally {
    await service.close();
  }
});

test("db.silent-connection-cut: una red que corta sin avisar no deja colgado a quien consulta", async () => {
  if (url === undefined || url === "")
    throw new Error("hace falta DATABASE_URL (contenedor dev o CI)");
  const proxy = freezingProxy(new URL(url));
  const through = new URL(url);
  through.hostname = "127.0.0.1";
  through.port = String(proxy.port);
  const service = connectDb(through.toString(), {
    max: 1,
    queryTimeoutMs: 300,
    onIdleError: () => {},
  });
  try {
    const started = performance.now();
    const cut = service.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1`);
      proxy.freezeOpen();
      await tx.execute(sql`SELECT 2`);
    });
    await expect(cut).rejects.toThrow();
    // La conexión cortada no vuelve al pool: la siguiente consulta estrena otra.
    const { rows } = (await service.db.execute(sql`SELECT 3 AS n`)) as unknown as {
      rows: { n: number }[];
    };
    expect(rows).toEqual([{ n: 3 }]);
    expect(performance.now() - started).toBeLessThan(5_000);
  } finally {
    proxy.stop();
    await service.close().catch(() => undefined);
  }
});

test("db.silent-connection-cut: cortada antes de empezar la transacción, tampoco ocupa sitio en el pool", async () => {
  if (url === undefined || url === "")
    throw new Error("hace falta DATABASE_URL (contenedor dev o CI)");
  const proxy = freezingProxy(new URL(url));
  const through = new URL(url);
  through.hostname = "127.0.0.1";
  through.port = String(proxy.port);
  const service = connectDb(through.toString(), {
    max: 1,
    queryTimeoutMs: 300,
    onIdleError: () => {},
  });
  try {
    await service.db.execute(sql`SELECT 1`);
    proxy.freezeOpen();
    let ran = false;
    const cut = service.db.transaction(async () => {
      ran = true;
    });
    await expect(cut).rejects.toThrow();
    expect(ran).toBe(false);
    // Con un solo sitio, la siguiente transacción solo entra si aquella lo dejó libre.
    const next = await Promise.race([
      service.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 2`);
        return "hecha";
      }),
      Bun.sleep(5_000).then(() => "esperando sitio"),
    ]);
    expect(next).toBe("hecha");
  } finally {
    proxy.stop();
    await Promise.race([service.close().catch(() => undefined), Bun.sleep(1_000)]);
  }
});
