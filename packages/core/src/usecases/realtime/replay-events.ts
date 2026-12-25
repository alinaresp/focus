// Puesta al día de un canal al reconectar (TRD §8, D23): los eventos confirmados desde el último que
// recibió el cliente (`since`), decididos hoy para esa cuenta. `seq` y `created_at` son de antes del
// commit, pero ninguna transacción de `core` dura más de 30 s: lo confirmado después de `since` es de,
// como mucho, 30 s antes. Se reenvía todo desde ahí y el cliente descarta los `id` que ya tiene.
// `resync` pide recargar los datos del canal: si `since` no es un evento suyo (nunca se leen eventos
// de otro), si es de hace más de un día o si hay más de `REPLAY_LIMIT` por enviar.
// En `user:<id>`, la cascada de un workspace borrado pudo llevarse el `since`: van los
// `workspace.deleted` de la cuenta desde `sinceAt`, y además `resync`.
import { and, asc, eq, gt, gte, inArray, isNull, max, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { TRANSACTION_TIMEOUT_S, type Tx } from "../../db/client";
import { events } from "../../db/schema/events";
import { tasks } from "../../db/schema/work";
import type { EventType } from "../../events/catalog";
import { parseStored, storedColumns } from "../../events/outbox";
import { PROJECT_TASK_EVENTS, SUBTASK_EVENTS } from "../../realtime/channels";
import { decideOutcomes } from "../../realtime/outcomes";
import {
  type Channel,
  parseChannel,
  type RealtimeEvent,
  REPLAY_LIMIT,
} from "../../realtime/protocol";
import { resolveChannels } from "../../realtime/resolve";
import type { Scope } from "../../tokens/values";
import { readUseCase } from "../define";

/** Tras más tiempo se recarga: así un `since` antiguo no hace leer todo el historial. */
const MAX_AGE_HOURS = 24;

const arrivals = alias(events, "arrivals");

export type Replay =
  | { kind: "replay"; events: RealtimeEvent[]; resync: boolean }
  /** Ya no puede leer el canal. */
  | { kind: "lost" };

/** Los eventos que pasan por el canal; los mismos que `eventChannels` y, por el de una tarea, los
 * de sus subtareas, los de su padre que la cambian, el archivado de su proyecto y los focos terminados
 * en ella. */
async function within(
  tx: Tx,
  name: string,
  channel: Channel,
  scopes: readonly Scope[] | null,
): Promise<SQL | undefined> {
  if (channel.kind === "user") {
    // Los de foco de la cuenta, con tarea o sin ella (índice `events_focus_actor_created_idx`).
    const focus = and(eq(events.actorId, channel.id), sql`${events.type} LIKE 'pomodoro.%'`);
    // Un token sin `read` no recibe los demás: tampoco cuentan para el tope ni valen de `since`.
    if (scopes !== null && !scopes.includes("read")) return focus;
    return or(
      and(
        isNull(events.workspaceId),
        eq(events.type, "workspace.deleted" satisfies EventType),
        sql`${events.payload}->'memberIds' ? ${channel.id}`,
      ),
      focus,
    );
  }
  const resource = (await resolveChannels(tx, [name])).get(name);
  if (resource === undefined) return undefined;
  // Los de foco solo pasan por `user:`: aquí ni salen ni cuentan para el tope.
  const inWorkspace = and(
    eq(events.workspaceId, resource.workspaceId),
    sql`${events.type} NOT LIKE 'pomodoro.%'`,
  );
  if (resource.kind === "workspace") return inWorkspace;
  if (resource.kind === "task") {
    const parent =
      resource.parentTaskId === null
        ? undefined
        : and(eq(events.taskId, resource.parentTaskId), inArray(events.type, [...SUBTASK_EVENTS]));
    const subtasks = tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.parentId, channel.id));
    // Lo que le pasó al proyecto antes de llegar ella (o su padre, que la lleva consigo) no era suyo.
    // Entre dos tableros del mismo proyecto no llega: ya estaba.
    const travelled = [channel.id, resource.parentTaskId].filter((id) => id !== null);
    const arrival = tx
      .select({ seq: max(arrivals.seq) })
      .from(arrivals)
      .where(
        and(
          inArray(arrivals.taskId, travelled),
          eq(arrivals.type, "task.transferred" satisfies EventType),
          sql`${arrivals.payload}->>'fromProjectId' <> ${resource.projectId}`,
        ),
      );
    const project = and(
      eq(events.projectId, resource.projectId),
      inArray(events.type, [...PROJECT_TASK_EVENTS]),
      gt(events.seq, sql`coalesce(${arrival}, 0)`),
    );
    return or(
      and(
        inWorkspace,
        or(eq(events.taskId, channel.id), parent, project, inArray(events.taskId, subtasks)),
      ),
      and(eq(events.taskId, channel.id), eq(events.type, "pomodoro.completed" satisfies EventType)),
    );
  }
  const [column, origin] =
    channel.kind === "board"
      ? [events.boardId, "fromBoardId"]
      : [events.projectId, "fromProjectId"];
  const left = and(
    eq(events.type, "task.transferred" satisfies EventType),
    sql`${events.payload}->>${origin} = ${channel.id}`,
  );
  return and(inWorkspace, or(eq(column, channel.id), left));
}

const isOld = (at: Temporal.Instant) =>
  Temporal.Instant.compare(at, Temporal.Now.instant().subtract({ hours: MAX_AGE_HOURS })) < 0;

export const replayEvents = readUseCase(
  "realtime.replayEvents",
  async (
    tx,
    input: {
      userId: string;
      /** Los del token del socket; `null` en una sesión. */
      scopes: readonly Scope[] | null;
      channel: string;
      since: string;
      sinceAt?: string | undefined;
    },
  ): Promise<Replay> => {
    const resync: Replay = { kind: "replay", events: [], resync: true };
    const channel = parseChannel(input.channel);
    const inChannel =
      channel === null ? undefined : await within(tx, input.channel, channel, input.scopes);
    if (channel === null || inChannel === undefined) return { kind: "lost" };

    const [since] = await tx
      .select({ createdAt: storedColumns.createdAt, own: sql<boolean>`(${inChannel})` })
      .from(events)
      .where(eq(events.id, input.since));
    // Solo cuenta lo que dice el cliente en `user:` y si el evento ya no existe.
    const gone = since === undefined && channel.kind === "user";
    const from = gone ? input.sinceAt : since?.own === true ? since.createdAt : undefined;
    if (from === undefined || isOld(Temporal.Instant.from(from))) return resync;

    const rows = await tx
      .select(storedColumns)
      .from(events)
      .where(
        and(
          inChannel,
          ne(events.id, input.since),
          gte(
            events.createdAt,
            sql`${from}::timestamptz - make_interval(secs => ${TRANSACTION_TIMEOUT_S})`,
          ),
        ),
      )
      .orderBy(asc(events.seq))
      .limit(REPLAY_LIMIT + 1);
    if (rows.length > REPLAY_LIMIT) return resync;

    const stored = rows.map(parseStored);
    const valid = stored.filter((event) => typeof event !== "string");
    const outcomes = await decideOutcomes(tx, {
      events: valid,
      channel: input.channel,
      userIds: [input.userId],
    });
    const decided = outcomes.map((outcome) => outcome.get(input.userId));
    if (decided.some((outcome) => outcome?.kind === "lost")) return { kind: "lost" };
    return {
      kind: "replay",
      events: decided.flatMap((outcome) => (outcome?.kind === "event" ? [outcome.event] : [])),
      // Uno que ya no valida con el catálogo tampoco salió en vivo: se recarga.
      resync: gone || valid.length < stored.length,
    };
  },
);
