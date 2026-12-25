// Eventos de dominio y outbox (TRD §5 y §7). Solo inserción: un trigger impide modificarlos.
// El trigger que llena `event_outbox` y hace `pg_notify` vive en la migración 0002 (SQL a mano).
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { ACTOR_CLIENTS } from "../../events/catalog";
import { organization } from "./auth";

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const events = pgTable(
  "events",
  {
    id: uuid("id")
      .default(sql`uuidv7()`)
      .primaryKey(),
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    workspaceId: uuid("workspace_id").references(() => organization.id, { onDelete: "cascade" }),
    // Sin FK (D12): el evento sobrevive al recurso; son los del momento del evento.
    projectId: uuid("project_id"),
    boardId: uuid("board_id"),
    taskId: uuid("task_id"),
    type: text("type").notNull(),
    // Sin FK: el historial no depende de que la cuenta siga existiendo.
    actorId: uuid("actor_id"),
    actorClient: text("actor_client").notNull(),
    tokenId: uuid("token_id"),
    clientLabel: text("client_label"),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("events_seq_unique").on(table.seq),
    index("events_workspace_seq_idx").on(table.workspaceId, table.seq),
    index("events_task_seq_idx").on(table.taskId, table.seq),
    // La puesta al día al reconectar lee los de un workspace desde un instante (TRD §8).
    index("events_workspace_created_idx").on(table.workspaceId, table.createdAt),
    // Los de foco de una cuenta, en todos sus workspaces, al reconectar por `user:<id>`.
    index("events_focus_actor_created_idx")
      .on(table.actorId, table.createdAt)
      .where(sql`${table.type} LIKE 'pomodoro.%'`),
    check("events_actor_client_valid", sql`${table.actorClient} IN (${inList(ACTOR_CLIENTS)})`),
    check(
      "events_actor_present",
      sql`${table.actorId} IS NOT NULL OR ${table.actorClient} IN ('system', 'automation')`,
    ),
    // Uno de foco sin workspace no nombra ningún recurso: con él, sobreviviría a su workspace.
    check(
      "events_account_scope",
      sql`${table.workspaceId} IS NOT NULL OR ${table.type} = 'workspace.deleted' OR (${table.type} LIKE 'pomodoro.%' AND num_nonnulls(${table.projectId}, ${table.boardId}, ${table.taskId}) = 0)`,
    ),
    // Va por el canal `user:` de su cuenta: sin ella, también con `system`, no llegaría a nadie.
    check(
      "events_focus_actor_present",
      sql`${table.type} NOT LIKE 'pomodoro.%' OR ${table.actorId} IS NOT NULL`,
    ),
    // Con workspace, la cascada de su borrado se llevaría el aviso que debe sobrevivirla.
    check(
      "events_workspace_deleted_unscoped",
      sql`${table.type} <> 'workspace.deleted' OR ${table.workspaceId} IS NULL`,
    ),
    check(
      "events_client_label_length",
      sql`${table.clientLabel} IS NULL OR char_length(${table.clientLabel}) <= 40`,
    ),
  ],
);

export const eventOutbox = pgTable("event_outbox", {
  eventId: uuid("event_id")
    .primaryKey()
    .references(() => events.id, { onDelete: "cascade" }),
  /** Intentos de entrega fallidos. */
  attempts: integer("attempts").notNull().default(0),
  /** Antes no se vuelve a intentar; `infinity`, apartado tras demasiados intentos. */
  retryAt: timestamp("retry_at", { withTimezone: true, mode: "string" }),
});
