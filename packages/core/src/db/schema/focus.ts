// Foco (TRD §5 y §11): ajustes por cuenta, sesiones de foco y descansos, y sus pausas. Lo que no
// puede pasar lo impide la base: un descanso con tarea, dos sesiones activas de una cuenta o dos
// pausas solapadas.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { ACTOR_CLIENTS } from "../../events/catalog";
import {
  FOCUS_DEFAULTS,
  MAX_LONG_BREAK_EVERY,
  MAX_SESSION_MINUTES,
  SESSION_KINDS,
  SESSION_STATUSES,
} from "../../focus/values";
import { user } from "./auth";
import { tasks } from "./work";

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));
const upTo = (max: number) => sql.raw(`BETWEEN 1 AND ${max}`);

/** Una cuenta sin fila usa los valores iniciales. */
export const pomodoroSettings = pgTable(
  "pomodoro_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    focusMinutes: integer("focus_minutes").default(FOCUS_DEFAULTS.focusMinutes).notNull(),
    shortBreakMinutes: integer("short_break_minutes")
      .default(FOCUS_DEFAULTS.shortBreakMinutes)
      .notNull(),
    longBreakMinutes: integer("long_break_minutes")
      .default(FOCUS_DEFAULTS.longBreakMinutes)
      .notNull(),
    longBreakEvery: integer("long_break_every").default(FOCUS_DEFAULTS.longBreakEvery).notNull(),
    autoStartBreak: boolean("auto_start_break").default(FOCUS_DEFAULTS.autoStartBreak).notNull(),
    autoStartFocus: boolean("auto_start_focus").default(FOCUS_DEFAULTS.autoStartFocus).notNull(),
    sound: boolean("sound").default(FOCUS_DEFAULTS.sound).notNull(),
  },
  (table) => [
    check(
      "pomodoro_settings_minutes_valid",
      sql`${table.focusMinutes} ${upTo(MAX_SESSION_MINUTES)} AND ${table.shortBreakMinutes} ${upTo(MAX_SESSION_MINUTES)} AND ${table.longBreakMinutes} ${upTo(MAX_SESSION_MINUTES)}`,
    ),
    check(
      "pomodoro_settings_long_break_every_valid",
      sql`${table.longBreakEvery} ${upTo(MAX_LONG_BREAK_EVERY)}`,
    ),
  ],
);

export const pomodoroSessions = pgTable(
  "pomodoro_sessions",
  {
    id: uuid("id")
      .default(sql`uuidv7()`)
      .primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id"),
    taskId: uuid("task_id"),
    kind: text("kind").notNull(),
    plannedMinutes: integer("planned_minutes").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "string" }),
    status: text("status").default("running").notNull(),
    actorClient: text("actor_client").notNull(),
    // Qué foco del ciclo es (desde 1); un descanso lleva el del foco al que sigue, o 0 sin ninguno.
    cycleIndex: integer("cycle_index").notNull(),
    // Sube en cada pausa y reanudación: un job programado antes ya no cierra la sesión (TRD §11).
    timerGeneration: integer("timer_generation").default(0).notNull(),
  },
  (table) => [
    // El workspace es el de la tarea. Si la tarea desaparece (purga o borrado del workspace), la
    // sesión se queda sin las dos y sus minutos se conservan (D71).
    foreignKey({
      name: "pomodoro_sessions_task_workspace_fk",
      columns: [table.taskId, table.workspaceId],
      foreignColumns: [tasks.id, tasks.workspaceId],
    }).onDelete("set null"),
    uniqueIndex("pomodoro_sessions_single_active")
      .on(table.userId)
      .where(sql`${table.status} IN ('running', 'paused')`),
    index("pomodoro_sessions_user_started_idx").on(table.userId, table.startedAt),
    index("pomodoro_sessions_task_idx").on(table.taskId),
    check("pomodoro_sessions_kind_valid", sql`${table.kind} IN (${inList(SESSION_KINDS)})`),
    check("pomodoro_sessions_status_valid", sql`${table.status} IN (${inList(SESSION_STATUSES)})`),
    check(
      "pomodoro_sessions_actor_client_valid",
      sql`${table.actorClient} IN (${inList(ACTOR_CLIENTS)})`,
    ),
    check(
      "pomodoro_sessions_break_without_task",
      sql`${table.kind} = 'focus' OR ${table.taskId} IS NULL`,
    ),
    // Con una sola de las dos, la clave foránea compuesta no comprobaría nada.
    check(
      "pomodoro_sessions_task_with_workspace",
      sql`(${table.taskId} IS NULL) = (${table.workspaceId} IS NULL)`,
    ),
    check(
      "pomodoro_sessions_planned_minutes_valid",
      sql`${table.plannedMinutes} ${upTo(MAX_SESSION_MINUTES)}`,
    ),
    check(
      "pomodoro_sessions_ended_when_closed",
      sql`(${table.endedAt} IS NULL) = (${table.status} IN ('running', 'paused'))`,
    ),
    check("pomodoro_sessions_ends_after_start", sql`${table.endedAt} >= ${table.startedAt}`),
    check(
      "pomodoro_sessions_counters_valid",
      sql`${table.cycleIndex} >= CASE ${table.kind} WHEN 'focus' THEN 1 ELSE 0 END AND ${table.timerGeneration} >= 0`,
    ),
  ],
);

export const pomodoroPauses = pgTable(
  "pomodoro_pauses",
  {
    id: uuid("id")
      .default(sql`uuidv7()`)
      .primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => pomodoroSessions.id, { onDelete: "cascade" }),
    pausedAt: timestamp("paused_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    resumedAt: timestamp("resumed_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    // Dos pausas de una sesión no se solapan ni hay dos abiertas: `pomodoro_pauses_no_overlap`, una
    // restricción de exclusión (drizzle no las declara) en la migración 0013. Su índice sirve
    // también para buscar las pausas de una sesión.
    check("pomodoro_pauses_ends_after_start", sql`${table.resumedAt} >= ${table.pausedAt}`),
  ],
);
