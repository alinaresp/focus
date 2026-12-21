// Roles de membresía y niveles de grant (TRD §5–§6). Fuente única para el esquema y `can()`.
import { z } from "zod";

export const MEMBER_ROLES = ["owner", "admin", "member", "guest"] as const;
export const memberRole = z.enum(MEMBER_ROLES);
export type MemberRole = z.infer<typeof memberRole>;

export const GRANT_RESOURCE_TYPES = ["project", "task"] as const;
export const grantResourceType = z.enum(GRANT_RESOURCE_TYPES);
export type GrantResourceType = z.infer<typeof grantResourceType>;

export const GRANT_LEVELS = ["view", "comment", "edit"] as const;
export const grantLevel = z.enum(GRANT_LEVELS);
export type GrantLevel = z.infer<typeof grantLevel>;
