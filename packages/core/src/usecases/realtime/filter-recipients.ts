// A quién de los suscritos a un canal se entrega un evento y en qué forma (TRD §8): se decide con el
// estado de hoy, antes de cada envío, porque el orden de `seq` no es el de confirmación y una
// revocación pudo confirmarse en medio. Una consulta por evento para todos sus suscriptores.
// - `ws:<id>`: quien ya no puede `workspace.subscribe` pierde el canal (`lost`). Los eventos que
//   llevan invitaciones, grants o roles de otros solo llegan a quien gestiona personas (DP-06); las
//   altas y bajas llegan a todos, pero sin el rol a quien no gestiona personas (PRD §6.3.4).
// - `user:<id>`: `workspace.deleted` llega a cada exmiembro proyectado, sin la lista de miembros.
import { and, eq, inArray } from "drizzle-orm";
import { roleAllows } from "../../auth/can";
import type { MemberRole } from "../../auth/roles";
import { member } from "../../db/schema/auth";
import type { StoredEvent } from "../../events/outbox";
import { parseChannel, type RealtimeEvent } from "../../realtime/protocol";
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
        const own = userId === channel.userId;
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

    // Un evento solo pasa por el canal de su propio workspace.
    if (event.workspaceId !== channel.workspaceId) {
      for (const userId of input.userIds) outcomes.set(userId, { kind: "skip" });
      return outcomes;
    }
    const rows = await tx
      .select({ userId: member.userId, role: member.role })
      .from(member)
      .where(
        and(
          eq(member.organizationId, channel.workspaceId),
          inArray(member.userId, [...new Set(input.userIds)]),
        ),
      );
    const roles = new Map(rows.map((row) => [row.userId, row.role as MemberRole]));
    const full = wireEvent(event);
    const redacted = WITHOUT_ROLE.has(event.type)
      ? { ...full, payload: { userId: (event.payload as { userId: string }).userId } }
      : full;
    for (const userId of input.userIds) {
      const role = roles.get(userId);
      if (role === undefined || !roleAllows(role, "workspace.subscribe")) {
        outcomes.set(userId, { kind: "lost" });
      } else if (MANAGERS_ONLY.has(event.type) && !roleAllows(role, "members.manage")) {
        outcomes.set(userId, { kind: "skip" });
      } else {
        const manager = roleAllows(role, "members.manage");
        outcomes.set(userId, { kind: "event", event: manager ? full : redacted });
      }
    }
    return outcomes;
  },
);
