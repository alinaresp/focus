// Valores cerrados y límites del foco (TRD §5 y §11). Fuente única para el esquema, los casos de uso
// y la interfaz.
import { z } from "zod";

export const SESSION_KINDS = ["focus", "break"] as const;
export const sessionKind = z.enum(SESSION_KINDS);
export type SessionKind = z.infer<typeof sessionKind>;

export const SESSION_STATUSES = ["running", "paused", "completed", "abandoned"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];
/** Una cuenta tiene como mucho una sesión en uno de estos. */
export const ACTIVE_STATUSES = ["running", "paused"] as const satisfies readonly SessionStatus[];

/** Minutos de una sesión de foco o de un descanso, en los ajustes y al iniciarla. */
export const MAX_SESSION_MINUTES = 180;
export const sessionMinutes = z.number().int().min(1).max(MAX_SESSION_MINUTES);
/** Focos entre descansos largos. */
export const MAX_LONG_BREAK_EVERY = 12;

/** Un cambio de ajustes: los campos que llegan; ninguno más, y nunca de quién son. */
export const focusSettingsChange = z.strictObject({
  focusMinutes: sessionMinutes.optional(),
  shortBreakMinutes: sessionMinutes.optional(),
  longBreakMinutes: sessionMinutes.optional(),
  longBreakEvery: z.number().int().min(1).max(MAX_LONG_BREAK_EVERY).optional(),
  autoStartBreak: z.boolean().optional(),
  autoStartFocus: z.boolean().optional(),
  sound: z.boolean().optional(),
});
export type FocusSettingsChange = z.infer<typeof focusSettingsChange>;

/** Los ajustes de una cuenta que no los ha cambiado (PRD §10). */
export const FOCUS_DEFAULTS = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
  autoStartBreak: false,
  autoStartFocus: false,
  sound: true,
};
