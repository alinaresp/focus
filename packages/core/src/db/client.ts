// Esquema completo y tipos de conexión de `core`. Vale para node-postgres (servicios) y para
// PGlite (tests): los casos de uso solo ven `Db` y `Tx`.
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import * as authTables from "./schema/auth";
import * as devMailboxTables from "./schema/dev-mailbox";
import * as eventTables from "./schema/events";
import * as grantTables from "./schema/grants";
import * as workTables from "./schema/work";

export const schema = {
  ...authTables,
  ...grantTables,
  ...eventTables,
  ...devMailboxTables,
  ...workTables,
};
export type Schema = typeof schema;

export type Db = PgDatabase<PgQueryResultHKT, Schema>;
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;
