// Ajustes de foco de una cuenta; sin fila, los valores iniciales (PRD §10).
import { eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { pomodoroSettings } from "../db/schema/focus";
import { FOCUS_DEFAULTS } from "./values";

export type FocusSettings = Omit<typeof pomodoroSettings.$inferSelect, "userId">;

export async function focusSettings(tx: Tx, userId: string): Promise<FocusSettings> {
  const [row] = await tx.select().from(pomodoroSettings).where(eq(pomodoroSettings.userId, userId));
  if (row === undefined) return { ...FOCUS_DEFAULTS };
  const { userId: _, ...settings } = row;
  return settings;
}
