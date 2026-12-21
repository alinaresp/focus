// Entrada de invitaciones y grants (PRD §6.3–§6.4, TRD §9). Compartido por `core` y los clientes.
import { z } from "zod";
import { grantLevel, grantResourceType } from "../auth/roles";

/** Días de vigencia de una invitación; reenviarla vuelve a contar desde ese momento. */
export const INVITATION_TTL_DAYS = 7;

/** Email de una invitación: sin espacios alrededor y en minúsculas, como lo guarda la base. */
export const invitationEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Roles por los que se invita: nunca owner (la propiedad solo se transfiere). */
export const invitationRole = z.enum(["admin", "member", "guest"]);
export type InvitationRole = z.infer<typeof invitationRole>;

/** El JSON `grant` de una invitación. Estricto: un campo de más o un nivel inventado no pasan. */
export const grantSpec = z.strictObject({
  resourceType: grantResourceType,
  // En minúsculas: Postgres trata igual las dos grafías y las comparaciones deben hacerlo también.
  resourceId: z.uuid().transform((id) => id.toLowerCase()),
  level: grantLevel,
});
export type GrantSpec = z.infer<typeof grantSpec>;
