// Lo común a los casos de uso de foco (TRD §11): la cuenta, su sesión activa bloqueada, el reloj de
// la base y los eventos. Las marcas salen de `clock_timestamp()` leído tras el bloqueo: con
// `now()`, el inicio de la transacción, quien esperó podría reanudar antes de haber pausado.
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { type Actor, authorize } from "../auth/can";
import type { Tx } from "../db/client";
import { organization } from "../db/schema/auth";
import { pomodoroPauses, pomodoroSessions } from "../db/schema/focus";
import { boards, tasks } from "../db/schema/work";
import { Conflict, Forbidden } from "../errors";
import type { EventActor } from "../events/emit";
import type { WriteContext } from "../usecases/define";
import { before, CYCLE_GAP_HOURS, type CycleMark } from "./cycle";
import { elapsedMs, finishedAt } from "./elapsed";
import { ACTIVE_STATUSES, type SessionKind } from "./values";

export type StoredSession = typeof pomodoroSessions.$inferSelect & {
  pauses: { id: string; pausedAt: string; resumedAt: string | null }[];
};

/** La cuenta que usa el foco: siempre la del actor, nunca una de la entrada. */
export async function focusAccount(tx: Tx, actor: Actor): Promise<string> {
  await authorize(tx, actor, "pomodoro.use", { kind: "account" });
  if (actor.via === "system") throw new Forbidden("account", "pomodoro.use");
  return actor.userId;
}

/** El reloj de la base: web y worker comparten uno solo. */
export async function serverNow(tx: Tx): Promise<Temporal.Instant> {
  // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
  const result = (await tx.execute(sql`SELECT clock_timestamp()::text AS now`)) as unknown as {
    rows: [{ now: string }];
  };
  return Temporal.Instant.from(result.rows[0].now);
}

/** De quién es la sesión que se busca: la activa de una cuenta o una concreta, si sigue activa. */
export type SessionOwner = { userId: string } | { sessionId: string };

const isActive = (owner: SessionOwner) =>
  and(
    "userId" in owner
      ? eq(pomodoroSessions.userId, owner.userId)
      : eq(pomodoroSessions.id, owner.sessionId),
    inArray(pomodoroSessions.status, [...ACTIVE_STATUSES]),
  );

/** La sesión activa de la cuenta, con sus pausas. */
export async function activeSession(
  tx: Tx,
  owner: SessionOwner,
  options: { lock?: boolean } = {},
): Promise<StoredSession | null> {
  const query = tx.select().from(pomodoroSessions).where(isActive(owner));
  const [row] = await (options.lock === true ? query.for("no key update") : query);
  if (row === undefined) return null;
  const pauses = await tx
    .select({
      id: pomodoroPauses.id,
      pausedAt: pomodoroPauses.pausedAt,
      resumedAt: pomodoroPauses.resumedAt,
    })
    .from(pomodoroPauses)
    .where(eq(pomodoroPauses.sessionId, row.id))
    .orderBy(asc(pomodoroPauses.pausedAt));
  return { ...row, pauses };
}

/** El turno de la cuenta: sus cambios de foco van de uno en uno. */
export async function focusTurn(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`foco.focus:${userId}`}))`);
}

/**
 * La sesión activa, para cambiarla o empezar otra. Los cambios de foco de una cuenta van de uno en
 * uno: así quien esperó ve la sesión y el ciclo que dejó el anterior. Después se bloquean su
 * workspace, que el evento va a necesitar, y la sesión, en el orden del borrado de un workspace
 * (TRD D43): al revés, los dos se esperarían en círculo.
 */
export async function lockActiveSession(tx: Tx, userId: string): Promise<StoredSession | null> {
  await focusTurn(tx, userId);
  const seen = await activeSession(tx, { userId });
  if (seen !== null && seen.workspaceId !== null) {
    await tx
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, seen.workspaceId))
      .for("key share");
  }
  return activeSession(tx, { userId }, { lock: true });
}

/** Ahora, sin ir nunca hacia atrás respecto a las marcas de la sesión (un ajuste del reloj). */
export async function nowAfter(tx: Tx, session: StoredSession): Promise<Temporal.Instant> {
  const marks = [session.startedAt, ...session.pauses.flatMap((p) => [p.pausedAt, p.resumedAt])];
  let now = await serverNow(tx);
  for (const mark of marks) {
    if (mark === null) continue;
    const instant = Temporal.Instant.from(mark);
    if (Temporal.Instant.compare(instant, now) > 0) now = instant;
  }
  return now;
}

/**
 * La sesión activa que el actor va a cambiar, bloqueada. `sessionId` es la que veía quien lo pide:
 * si entretanto otro cliente cerró esa y empezó otra, no se toca la nueva.
 */
export async function sessionToChange(
  tx: Tx,
  input: { actor: Actor; sessionId?: string | undefined },
): Promise<{ session: StoredSession; now: Temporal.Instant; finished: Temporal.Instant | null }> {
  const userId = await focusAccount(tx, input.actor);
  const session = await lockActiveSession(tx, userId);
  if (session === null) throw new Conflict("no_focus_session");
  if (input.sessionId !== undefined && input.sessionId !== session.id) {
    throw new Conflict("focus_changed");
  }
  const now = await nowAfter(tx, session);
  return { session, now, finished: finishedAt(session, now) };
}

/** Por dónde va el ciclo: la última sesión, si no han pasado más de dos horas desde que acabó. Una
 * descartada no cuenta: deja el ciclo donde estaba antes de ella. */
export async function lastInCycle(
  tx: Tx,
  userId: string,
  now: Temporal.Instant,
): Promise<CycleMark | null> {
  const [row] = await tx
    .select({
      kind: pomodoroSessions.kind,
      cycleIndex: pomodoroSessions.cycleIndex,
      endedAt: pomodoroSessions.endedAt,
      status: pomodoroSessions.status,
    })
    .from(pomodoroSessions)
    .where(and(eq(pomodoroSessions.userId, userId), isNotNull(pomodoroSessions.endedAt)))
    .orderBy(desc(pomodoroSessions.startedAt), desc(pomodoroSessions.id))
    .limit(1);
  if (row === undefined || row.endedAt === null) return null;
  const limit = Temporal.Instant.from(row.endedAt).add({ hours: CYCLE_GAP_HOURS });
  if (Temporal.Instant.compare(limit, now) < 0) return null;
  const mark = { kind: row.kind as SessionKind, cycleIndex: row.cycleIndex };
  return row.status === "abandoned" ? before(mark) : mark;
}

/** La tarea de una sesión, con su sitio actual y su clave, sin mirar permisos. */
export async function sessionTask(tx: Tx, taskId: string) {
  const [row] = await tx
    .select({
      taskId: tasks.id,
      workspaceId: tasks.workspaceId,
      projectId: boards.projectId,
      boardId: tasks.boardId,
      parentTaskId: tasks.parentId,
      key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
      title: tasks.title,
      trashed: sql<boolean>`${tasks.deletedAt} IS NOT NULL`,
    })
    .from(tasks)
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .innerJoin(organization, eq(organization.id, tasks.workspaceId))
    .where(eq(tasks.id, taskId));
  return row ?? null;
}

type FocusEvent = `pomodoro.${"started" | "paused" | "resumed" | "completed" | "abandoned"}`;

/** Emite un evento de la sesión tal como queda en `at`. Con tarea, va también por sus canales. */
export async function emitSession(
  { tx, emit }: WriteContext,
  type: FocusEvent,
  session: StoredSession,
  at: Temporal.Instant,
  actor: EventActor,
): Promise<void> {
  const task = session.taskId === null ? null : await sessionTask(tx, session.taskId);
  await emit({
    type,
    workspaceId: task?.workspaceId ?? null,
    ...(task === null
      ? {}
      : { projectId: task.projectId, boardId: task.boardId, taskId: task.taskId }),
    actor,
    payload: {
      sessionId: session.id,
      kind: session.kind as SessionKind,
      plannedMinutes: session.plannedMinutes,
      cycleIndex: session.cycleIndex,
      elapsedMs: elapsedMs(session, at),
      task: task === null ? null : { key: task.key, title: task.title },
    },
  });
}

/** Cierra la sesión bloqueada en `at`: completada (cuenta sus minutos) o descartada (no cuenta). */
export async function closeSession(
  ctx: WriteContext,
  session: StoredSession,
  status: "completed" | "abandoned",
  at: Temporal.Instant,
  actor: EventActor,
): Promise<void> {
  const endedAt = at.toString();
  await ctx.tx
    .update(pomodoroSessions)
    .set({ status, endedAt })
    .where(eq(pomodoroSessions.id, session.id));
  await emitSession(ctx, `pomodoro.${status}`, { ...session, status, endedAt }, at, actor);
}

/** Abre una sesión en `at` y emite; `null` si la cuenta ya tiene una activa. */
export async function openSession(
  ctx: WriteContext,
  input: {
    userId: string;
    kind: SessionKind;
    cycleIndex: number;
    minutes: number;
    task: { taskId: string; workspaceId: string } | null;
    at: Temporal.Instant;
    actor: EventActor;
  },
): Promise<StoredSession | null> {
  const { userId, kind, cycleIndex, minutes, task, at, actor } = input;
  const [row] = await ctx.tx
    .insert(pomodoroSessions)
    .values({
      userId,
      workspaceId: task?.workspaceId ?? null,
      taskId: task?.taskId ?? null,
      kind,
      plannedMinutes: minutes,
      startedAt: at.toString(),
      actorClient: actor.client,
      cycleIndex,
    })
    .onConflictDoNothing()
    .returning();
  if (row === undefined) return null;
  const session = { ...row, pauses: [] };
  await emitSession(ctx, "pomodoro.started", session, at, actor);
  return session;
}
