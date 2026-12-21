// Lo que muestra /invitacion/<id> (FLUJO §4), con o sin sesión. El id del enlace es la credencial:
// quien lo tiene ve quién invita, a qué workspace, con qué acceso y para qué email. Con la sesión de
// otra cuenta, solo que es para otra (sin datos). Cancelada, caducada, usada por otro o manipulada:
// «ya no es válida», igual que un id inventado. Aceptar sigue siendo `invitations.accept`.
import { and, eq, sql } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { resolveGrantTarget } from "../../auth/resolve";
import type { GrantLevel, GrantResourceType } from "../../auth/roles";
import { invitation, member, organization, user } from "../../db/schema/auth";
import { uuidOrNull } from "../../schemas/id";
import { grantSpec, invitationRole } from "../../schemas/invitation";
import { readUseCase } from "../define";

export type InvitationAccess =
  | { kind: "role"; role: "admin" | "member" }
  | { kind: "guest"; resourceType: GrantResourceType; level: GrantLevel };

export type InvitationPreview =
  | { state: "invalid" }
  | { state: "otherAccount" }
  | { state: "accepted"; workspaceName: string }
  | {
      state: "open";
      /** `invitee`: la sesión es la del email invitado y puede aceptar; `anonymous`: sin sesión. */
      viewer: "anonymous" | "invitee";
      email: string;
      inviterName: string;
      workspaceName: string;
      access: InvitationAccess;
    };

export const previewInvitation = readUseCase(
  "invitations.preview",
  async (tx, input: { actor: Actor | null; invitationId: string }): Promise<InvitationPreview> => {
    const invalid = { state: "invalid" } as const;
    const { actor } = input;
    // Un token o una automatización no aceptan invitaciones: para ellos, como si no existiera.
    if (actor !== null && actor.via !== "session") return invalid;
    const invitationId = uuidOrNull(input.invitationId);
    if (invitationId === null) return invalid;
    const [row] = await tx
      .select({
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        grant: invitation.grant,
        live: sql<boolean>`${invitation.expiresAt} > clock_timestamp()`,
        workspaceId: invitation.organizationId,
        workspaceName: organization.name,
        inviterName: user.name,
      })
      .from(invitation)
      .innerJoin(organization, eq(organization.id, invitation.organizationId))
      .innerJoin(user, eq(user.id, invitation.inviterId))
      .where(eq(invitation.id, invitationId));
    if (row === undefined) return invalid;

    let sameEmail = false;
    if (actor !== null) {
      const [account] = await tx
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, actor.userId));
      if (account === undefined) return invalid;
      sameEmail = account.email.toLowerCase() === row.email;
    }
    // Aceptada: solo quien la aceptó y aún es del workspace (si lo quitaron, ya no vale).
    if (row.status === "accepted" && sameEmail && actor !== null) {
      const [membership] = await tx
        .select({ role: member.role })
        .from(member)
        .where(and(eq(member.organizationId, row.workspaceId), eq(member.userId, actor.userId)));
      return membership === undefined
        ? invalid
        : { state: "accepted", workspaceName: row.workspaceName };
    }
    if (row.status !== "pending" || !row.live) return invalid;
    if (actor !== null && !sameEmail) return { state: "otherAccount" };

    // Las mismas comprobaciones de forma que hace aceptar: una fila manipulada no se muestra.
    const role = invitationRole.safeParse(row.role ?? "member");
    if (!role.success || (role.data === "guest") !== (row.grant !== null)) return invalid;
    let access: InvitationAccess;
    if (role.data === "guest") {
      const grant = grantSpec.safeParse(row.grant);
      if (!grant.success) return invalid;
      // Un recurso que ya no existe o de otro workspace: aceptar lo rechazaría.
      if ((await resolveGrantTarget(tx, grant.data)) !== row.workspaceId) return invalid;
      access = { kind: "guest", resourceType: grant.data.resourceType, level: grant.data.level };
    } else {
      access = { kind: "role", role: role.data };
    }
    return {
      state: "open",
      viewer: actor === null ? "anonymous" : "invitee",
      email: row.email,
      inviterName: row.inviterName,
      workspaceName: row.workspaceName,
      access,
    };
  },
);
