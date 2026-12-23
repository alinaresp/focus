// `columna IN (…)` con toda la lista en un solo parámetro: Postgres admite 65.535 por consulta, y las
// suscripciones abiertas de todo el worker pueden ser más.
import { type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

export function inUuids(column: PgColumn, ids: Iterable<string>): SQL {
  return sql`${column} = ANY(${`{${[...ids].join(",")}}`}::uuid[])`;
}
