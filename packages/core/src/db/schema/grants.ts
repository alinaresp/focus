// Grants de guest sobre un proyecto o una tarea (TRD §5, DP-12). La interfaz para compartir
// llega en F3; la tabla y su lectura en `can()` existen desde F0.
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { GRANT_LEVELS, GRANT_RESOURCE_TYPES } from "../../auth/roles";
import { organization, user } from "./auth";

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const grants = pgTable(
  "grants",
  {
    id: uuid("id")
      .default(sql`uuidv7()`)
      .primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    resourceType: text("resource_type").notNull(),
    // Sin FK: apunta a un proyecto o a una tarea según `resource_type`.
    resourceId: uuid("resource_id").notNull(),
    level: text("level").notNull(),
    grantedBy: uuid("granted_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("grants_user_resource_unique").on(
      table.userId,
      table.resourceType,
      table.resourceId,
    ),
    index("grants_workspace_user_idx").on(table.workspaceId, table.userId),
    check(
      "grants_resource_type_valid",
      sql`${table.resourceType} IN (${inList(GRANT_RESOURCE_TYPES)})`,
    ),
    check("grants_level_valid", sql`${table.level} IN (${inList(GRANT_LEVELS)})`),
  ],
);
