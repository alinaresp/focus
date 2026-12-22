// Recomprobar suscripciones abiertas (TRD §8, «Pérdida de acceso»): ante un evento que quita acceso,
// al arrancar el worker y al recuperar su conexión LISTEN. Una consulta para todas: devuelve las que
// ya no se pueden leer, para que el worker les envíe `unsubscribed`. `user:<id>` no se pierde por
// eventos: lo cierra la revocación de la sesión (4001).
import { and, inArray } from "drizzle-orm";
import { roleAllows } from "../../auth/can";
import type { MemberRole } from "../../auth/roles";
import { member } from "../../db/schema/auth";
import { parseChannel } from "../../realtime/protocol";
import { readUseCase } from "../define";

export interface Subscription {
  userId: string;
  channel: string;
}

export const recheckSubscriptions = readUseCase(
  "realtime.recheckSubscriptions",
  async (tx, input: { subscriptions: readonly Subscription[] }): Promise<Subscription[]> => {
    const workspaceSubs: (Subscription & { workspaceId: string })[] = [];
    const lost: Subscription[] = [];
    for (const sub of input.subscriptions) {
      const channel = parseChannel(sub.channel);
      if (channel === null) lost.push(sub);
      else if (channel.kind === "ws")
        workspaceSubs.push({ ...sub, workspaceId: channel.workspaceId });
      else if (channel.userId !== sub.userId) lost.push(sub);
    }
    if (workspaceSubs.length === 0) return lost;

    const rows = await tx
      .select({ workspaceId: member.organizationId, userId: member.userId, role: member.role })
      .from(member)
      .where(
        and(
          inArray(member.organizationId, [...new Set(workspaceSubs.map((s) => s.workspaceId))]),
          inArray(member.userId, [...new Set(workspaceSubs.map((s) => s.userId))]),
        ),
      );
    const roles = new Map(rows.map((row) => [`${row.workspaceId}/${row.userId}`, row.role]));
    for (const sub of workspaceSubs) {
      const role = roles.get(`${sub.workspaceId}/${sub.userId}`) as MemberRole | undefined;
      if (role === undefined || !roleAllows(role, "workspace.subscribe")) {
        lost.push({ userId: sub.userId, channel: sub.channel });
      }
    }
    return lost;
  },
);
