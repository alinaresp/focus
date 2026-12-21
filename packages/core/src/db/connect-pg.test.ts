// Una conexión inactiva que Postgres corta no tumba el proceso: el pool avisa por `onIdleError`,
// la descarta y la siguiente consulta abre otra. Contra el Postgres real del contenedor (solo SELECT).
import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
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
