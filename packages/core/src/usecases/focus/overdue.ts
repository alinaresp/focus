// Las sesiones en marcha que ya llegaron a cero, de cualquier cuenta: las cierra el barrido del worker
// si se quedaron sin job (TRD §11). Pasa si se borra el workspace de la tarea antes de que el worker
// procese el evento que lo programaba, o si el job agota sus reintentos. Solo lo usa el sistema.
import { and, asc, eq, sql } from "drizzle-orm";
import { pomodoroPauses, pomodoroSessions } from "../../db/schema/focus";
import { readUseCase } from "../define";

/** Por pasada; las demás, en la siguiente. */
const BATCH = 500;

export const overdueFocus = readUseCase(
  "focus.overdue",
  async (tx): Promise<{ sessionId: string; generation: number }[]> => {
    // La misma cuenta que `deadline` en `elapsed.ts`; en marcha no queda ninguna pausa abierta. En
    // segundos: sumar a una fecha una pausa de «1 día» daría 23 o 25 horas al cambiar la hora.
    const paused = sql`coalesce((
      SELECT sum(extract(epoch FROM ${pomodoroPauses.resumedAt} - ${pomodoroPauses.pausedAt}))
      FROM ${pomodoroPauses} WHERE ${pomodoroPauses.sessionId} = ${pomodoroSessions.id}), 0)`;
    return tx
      .select({ sessionId: pomodoroSessions.id, generation: pomodoroSessions.timerGeneration })
      .from(pomodoroSessions)
      .where(
        and(
          eq(pomodoroSessions.status, "running"),
          sql`extract(epoch FROM clock_timestamp() - ${pomodoroSessions.startedAt}) - ${paused}
              >= ${pomodoroSessions.plannedMinutes} * 60`,
        ),
      )
      .orderBy(asc(pomodoroSessions.startedAt))
      .limit(BATCH);
  },
);
