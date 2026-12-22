// Migraciones de Drizzle para el servicio `migrate` (TRD §11, §13). Con un `Client` propio, no un
// pool: si Postgres rechaza algo a mitad, la conexión se cierra igualmente en `finally` y el proceso
// termina (fila 21 del plan de F0). `search_path=public` fijo: las tablas de las primeras
// migraciones no llevan esquema, y un rol con otro esquema delante lo cambiaría (fila 22). Después,
// una comprobación que el trigger de la 0006 no puede hacer sobre filas anteriores a él: ningún
// workspace sin owner (fila 45).
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { errorDiagnostics } from "../error-diagnostics";
import type { createLogger } from "../log";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

export interface MigrateOptions {
  log: ReturnType<typeof createLogger>;
  folder?: string;
  /** Un destino que acepta TCP pero no responde no debe dejar el despliegue esperando para siempre. */
  connectionTimeoutMs?: number;
}

/** Aplica las migraciones y comprueba la base. `false` si algo falla (ya registrado en el log). */
export async function runMigrations(url: string, options: MigrateOptions): Promise<boolean> {
  const { log } = options;
  let client: Client | null = null;
  try {
    // Dentro del `try`: construirlo ya puede fallar (p. ej., un certificado de la URL que no existe).
    client = new Client({
      connectionString: url,
      connectionTimeoutMillis: options.connectionTimeoutMs ?? 10_000,
    });
    // Un error de la conexión fuera de una consulta no debe tumbar el proceso sin diagnóstico.
    client.on("error", (error) =>
      log.error({ error: errorDiagnostics(error, { messages: false }) }, "conexión de migrate"),
    );
    await client.connect();
    // Después de conectar: unas `options` en la URL mandarían sobre las del constructor.
    await client.query("SET search_path TO public");
    await migrate(drizzle({ client }), { migrationsFolder: options.folder ?? MIGRATIONS_FOLDER });
    const orphans = await client.query<{ id: string }>(
      `SELECT o.id FROM public.organization o
       WHERE NOT EXISTS (
         SELECT 1 FROM public.member m WHERE m.organization_id = o.id AND m.role = 'owner'
       )
       ORDER BY o.id LIMIT 20`,
    );
    if (orphans.rows.length > 0) {
      log.error(
        { workspaceIds: orphans.rows.map((row) => row.id) },
        "hay workspaces sin owner: asígnalo antes de desplegar (PRD §6.3)",
      );
      return false;
    }
    log.info("migraciones aplicadas");
    return true;
  } catch (error) {
    log.error({ error: errorDiagnostics(error) }, "las migraciones fallaron");
    return false;
  } finally {
    await client?.end().catch(() => undefined);
  }
}
