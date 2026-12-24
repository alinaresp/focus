// Valores y límites de los tokens personales (PRD §6.5, TRD §9). Fuente única para el esquema, el
// núcleo y la interfaz: no importa nada del servidor.
import { z } from "zod";
import { lineText } from "../schemas/task";

export const SCOPES = ["read", "write", "pomodoro"] as const;
export type Scope = (typeof SCOPES)[number];

/** Reconocible por los escáneres de secretos. */
export const TOKEN_PREFIX = "foco_pat_";
export const TOKEN_NAME_MAX = 60;
/** Días hasta caducar; sin ellos, no caduca. */
export const MAX_TOKEN_DAYS = 366;
/** Sin revocar, por cuenta. */
export const MAX_TOKENS = 50;

export const newTokenInput = z.strictObject({
  name: lineText(TOKEN_NAME_MAX),
  scopes: z
    .array(z.enum(SCOPES))
    .min(1)
    .max(SCOPES.length)
    .refine((scopes) => new Set(scopes).size === scopes.length),
  expiresInDays: z.number().int().min(1).max(MAX_TOKEN_DAYS).nullable(),
});
export type NewTokenInput = z.input<typeof newTokenInput>;
