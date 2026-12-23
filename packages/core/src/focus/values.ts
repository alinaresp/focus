// Valores cerrados y límites del foco (TRD §5 y §11). Fuente única para el esquema, los casos de uso
// y la interfaz.
import { z } from "zod";

export const SESSION_KINDS = ["focus", "break"] as const;
export const sessionKind = z.enum(SESSION_KINDS);
export type SessionKind = z.infer<typeof sessionKind>;

export const SESSION_STATUSES = ["running", "paused", "completed", "abandoned"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** Minutos de una sesión de foco o de un descanso, en los ajustes y al iniciarla. */
export const MAX_SESSION_MINUTES = 180;
/** Focos entre descansos largos. */
export const MAX_LONG_BREAK_EVERY = 12;
