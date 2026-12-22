// La base a la que llega node-postgres con DATABASE_URL, como la ven web, worker y migrate.
// scripts/restore.sh lo compara con la de psql antes de borrar nada: las dos librerías no leen
// igual todos los parámetros de una URL (libpq admite `?dbname=`, node-postgres no).
// Con `--query` solo imprime la consulta, para que psql haga la misma.
import { Client } from "pg";
import { TARGET_QUERY } from "./target";

if (process.argv.includes("--query")) {
  process.stdout.write(`${TARGET_QUERY}\n`);
} else {
  const client = new Client({ connectionString: process.env["DATABASE_URL"] });
  try {
    await client.connect();
    const result = await client.query({ text: TARGET_QUERY, rowMode: "array" });
    const [row] = result.rows as unknown[][];
    process.stdout.write(`${(row ?? []).join("|")}\n`);
  } catch {
    process.stderr.write("no se pudo conectar con DATABASE_URL\n");
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}
