// Base de tests: PGlite (PostgreSQL 19 en WebAssembly) con todas las migraciones aplicadas.
// Una por archivo de test: arrancar una cuesta ~3 s (TESTING-ADVERSARIAL §2).
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as authTables from "../src/db/schema/auth";
import * as grantTables from "../src/db/schema/grants";

const schema = { ...authTables, ...grantTables };

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

export async function createTestDb() {
  const client = new PGlite();
  const db = drizzle({ client, schema, casing: "snake_case" });
  await migrate(db, { migrationsFolder });
  return Object.assign(db, { client, close: () => client.close() });
}

export interface PgFailure {
  code: string;
  constraint: string | undefined;
}

/** Error de Postgres que lanza `run` (código SQLSTATE y restricción), o `undefined` si no falla. */
export async function pgFailure(run: () => Promise<unknown>): Promise<PgFailure | undefined> {
  try {
    await run();
    return undefined;
  } catch (error) {
    let current: unknown = error;
    while (current instanceof Error) {
      const { code, constraint } = current as { code?: unknown; constraint?: unknown };
      if (typeof code === "string") {
        return { code, constraint: typeof constraint === "string" ? constraint : undefined };
      }
      current = current.cause;
    }
    throw error;
  }
}

/** Código SQLSTATE del error de Postgres que lanza `run`, o `undefined` si no falla. */
export async function sqlState(run: () => Promise<unknown>): Promise<string | undefined> {
  return (await pgFailure(run))?.code;
}

export const SQLSTATE = {
  uniqueViolation: "23505",
  checkViolation: "23514",
  foreignKeyViolation: "23503",
} as const;
