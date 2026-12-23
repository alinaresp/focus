// A quién de los suscritos a un canal se entrega un evento y en qué forma (TRD §8): se decide con el
// estado de hoy, antes de cada envío, porque el orden de `seq` no es el de confirmación y una
// revocación pudo confirmarse en medio. Un número fijo de consultas por evento y canal, sea cual sea
// el de suscriptores.
// - Quien ya no puede leer el canal lo pierde (`lost`). Quien sí, pero no la tarea del evento, no
//   recibe nada; si es la transferencia que la sacó de su tablero o proyecto, `task.left`.
// - Por el canal de una subtarea, lo que cambió con su padre va como `task.parent_changed`.
// - Los eventos que llevan invitaciones, grants o roles de otros solo llegan a quien gestiona personas
//   (DP-06); las altas y bajas llegan a todos, pero sin el rol a quien no gestiona personas (PRD
//   §6.3.4).
// - Un guest no recibe los ids de los contenedores que no puede leer, como en `tasks.get` (D56).
// - `user:<id>`: `workspace.deleted` llega a cada exmiembro proyectado, sin la lista de miembros.
import { roleAllows } from "../../auth/can";
import { loadReadAccess } from "../../auth/read-access";
import type { StoredEvent } from "../../events/outbox";
import { changesSubtasks, eventChannels } from "../../realtime/channels";
import {
  boardChannel,
  parseChannel,
  projectChannel,
  type RealtimeEvent,
  taskChannel,
} from "../../realtime/protocol";
import { resolveChannels } from "../../realtime/resolve";
import { wireEvent } from "../../realtime/wire";
import { readUseCase } from "../define";

export type Outcome =
  | { kind: "event"; event: RealtimeEvent }
  | { kind: "skip" }
  /** Ya no puede leer el canal: el worker lo da de baja con `unsubscribed`. */
  | { kind: "lost" };

/** Eventos del canal del workspace con datos que solo ve quien gestiona personas (DP-06). */
const MANAGERS_ONLY = new Set<string>([
  "invitation.created",
  "invitation.canceled",
  "invitation.resent",
  "invitation.accepted",
  "grant.created",
  "grant.revoked",
  "member.role_changed",
  "workspace.ownership_transferred",
]);

/** Eventos que un member sí recibe, sin el rol de la otra persona. */
const WITHOUT_ROLE = new Set<string>(["member.joined", "member.removed"]);

export const filterRecipients = readUseCase(
  "realtime.filterRecipients",
  async (
    tx,
    input: { event: StoredEvent; channel: string; userIds: readonly string[] },
  ): Promise<Map<string, Outcome>> => {
    const { event } = input;
    const outcomes = new Map<string, Outcome>();
    const channel = parseChannel(input.channel);
    if (channel === null || input.userIds.length === 0) return outcomes;

    if (channel.kind === "user") {
      for (const userId of input.userIds) {
        const own = userId === channel.id;
        if (own && event.type === "workspace.deleted" && event.payload.memberIds.includes(userId)) {
          outcomes.set(userId, {
            kind: "event",
            event: {
              id: event.id,
              seq: event.seq,
              createdAt: event.createdAt,
              type: event.type,
              workspaceId: event.payload.workspaceId,
              key: event.payload.key,
            },
          });
        } else {
          outcomes.set(userId, own ? { kind: "skip" } : { kind: "lost" });
        }
      }
      return outcomes;
    }

    // Un evento solo pasa por los canales que lo contienen, y el que cambia una tarea con sus
    // subtareas, además, por los de ellas.
    if (!eventChannels(event).some((name) => name === input.channel)) {
      const family = channel.kind === "task" && changesSubtasks(event);
      const own = family ? (await resolveChannels(tx, [input.channel])).get(input.channel) : null;
      if (own?.kind === "task" && own.parentTaskId === event.taskId) {
        const access = await loadReadAccess(tx, input.userIds, [own.workspaceId]);
        // Sin nada del padre: quien lee la subtarea puede no poder leerlo.
        const { id, seq, createdAt } = event;
        const notice = { id, seq, createdAt, type: "task.parent_changed", taskId: own.taskId };
        for (const userId of input.userIds) {
          outcomes.set(
            userId,
            access.reads(userId, own) ? { kind: "event", event: notice } : { kind: "lost" },
          );
        }
        return outcomes;
      }
      for (const userId of input.userIds) outcomes.set(userId, { kind: "skip" });
      return outcomes;
    }
    const task = event.taskId === null ? null : taskChannel(event.taskId);
    const transfer = event.type === "task.transferred" ? event.payload : null;
    const project = event.projectId === null ? null : projectChannel(event.projectId);
    const origin = transfer === null ? null : projectChannel(transfer.fromProjectId);
    const parent =
      event.type === "task.created" && event.payload.parentId !== null
        ? taskChannel(event.payload.parentId)
        : null;
    const resources = await resolveChannels(
      tx,
      [input.channel, task, project, origin, parent].filter((name) => name !== null),
    );
    const access = await loadReadAccess(
      tx,
      input.userIds,
      [...resources.values()].map((resource) => resource.workspaceId),
    );
    const reads = (userId: string, name: string | null) => {
      const resource = name === null ? undefined : resources.get(name);
      return resource !== undefined && access.reads(userId, resource);
    };
    // El canal pierde la tarea con esta transferencia: su tablero de origen o, si cambia de proyecto,
    // el proyecto de origen.
    const leaves =
      transfer !== null &&
      (input.channel === boardChannel(transfer.fromBoardId) ||
        (input.channel === origin && origin !== project));

    const full = wireEvent(event);
    const withoutRole = WITHOUT_ROLE.has(event.type)
      ? { ...full, payload: { userId: (event.payload as { userId: string }).userId } }
      : full;
    /** Lo que recibe un guest: sin los contenedores que no puede leer. */
    const forGuest = (userId: string): RealtimeEvent => {
      const payload: Record<string, unknown> = { ...event.payload };
      if (transfer !== null && !reads(userId, origin)) {
        delete payload["fromProjectId"];
        delete payload["fromBoardId"];
      }
      if (parent !== null && !reads(userId, parent)) payload["parentId"] = null;
      const place = reads(userId, project) ? {} : { projectId: null, boardId: null };
      return { ...full, ...place, payload };
    };

    for (const userId of input.userIds) {
      const role = event.workspaceId === null ? undefined : access.role(userId, event.workspaceId);
      if (role === undefined || !reads(userId, input.channel)) {
        outcomes.set(userId, { kind: "lost" });
        continue;
      }
      const manager = roleAllows(role, "members.manage");
      if (channel.kind !== "ws" && task !== null && !reads(userId, task)) {
        outcomes.set(
          userId,
          leaves
            ? {
                kind: "event",
                event: {
                  id: event.id,
                  seq: event.seq,
                  createdAt: event.createdAt,
                  type: "task.left",
                  taskId: event.taskId,
                  boardId: transfer.fromBoardId,
                },
              }
            : { kind: "skip" },
        );
      } else if (MANAGERS_ONLY.has(event.type) && !manager) {
        outcomes.set(userId, { kind: "skip" });
      } else if (role === "guest") {
        outcomes.set(userId, { kind: "event", event: forGuest(userId) });
      } else {
        outcomes.set(userId, { kind: "event", event: manager ? full : withoutRole });
      }
    }
    return outcomes;
  },
);
