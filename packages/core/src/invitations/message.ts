// Datos del email de una invitación, leídos de la base en el momento de enviarlo: invitar y
// reenviar mandan siempre el rol, el workspace y el nombre de quien invita vigentes (H5). Quien
// llama (la API) lo envía tras confirmar la transacción y construye el enlace con `invitationId`.
import { eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { invitation, organization, user } from "../db/schema/auth";
import { INVITATION_TTL_DAYS, invitationRole } from "../schemas/invitation";

export interface InvitationEmail {
  invitationId: string;
  to: string;
  inviterName: string;
  workspaceName: string;
  access: { kind: "role"; role: "admin" | "member" } | { kind: "guest" };
  expiresInDays: number;
}

export async function invitationMessage(tx: Tx, invitationId: string): Promise<InvitationEmail> {
  const [row] = await tx
    .select({
      email: invitation.email,
      role: invitation.role,
      workspaceName: organization.name,
      inviterName: user.name,
    })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .innerJoin(user, eq(user.id, invitation.inviterId))
    .where(eq(invitation.id, invitationId));
  if (row === undefined)
    throw new Error(`invitación ${invitationId} desaparecida en su transacción`);
  const role = invitationRole.parse(row.role ?? "member");
  return {
    invitationId,
    to: row.email,
    inviterName: row.inviterName,
    workspaceName: row.workspaceName,
    access: role === "guest" ? { kind: "guest" } : { kind: "role", role },
    expiresInDays: INVITATION_TTL_DAYS,
  };
}
