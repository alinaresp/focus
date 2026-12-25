// Romper y arreglar a propósito la base efímera de los E2E: así una página falla de verdad. Con Bun
// en otro proceso, porque los tests corren en Node y la web no trae un cliente de Postgres.
import { execFileSync } from "node:child_process";

export function sql(statement: string): void {
  const url = process.env["E2E_DATABASE_URL"];
  if (url === undefined || !new URL(url).pathname.startsWith("/foco_e2e_")) {
    throw new Error("Solo sobre la base efímera de los E2E");
  }
  execFileSync(
    "bun",
    [
      "--no-env-file",
      "-e",
      "const db = new Bun.SQL(process.env.URL); await db.unsafe(process.env.SQL); await db.end();",
    ],
    { env: { PATH: process.env["PATH"], NODE_ENV: "test", URL: url, SQL: statement } },
  );
}

/** Quita la tabla de en medio mientras dura `run`. */
export async function withoutTable(table: string, run: () => Promise<void>): Promise<void> {
  sql(`ALTER TABLE ${table} RENAME TO ${table}_fuera`);
  try {
    await run();
  } finally {
    sql(`ALTER TABLE ${table}_fuera RENAME TO ${table}`);
  }
}
