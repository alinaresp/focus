// El tiempo de una sesión tal como se ve (TRD §11): lo cuenta el servidor y, desde su respuesta, suma un
// reloj que solo mide lo que pasa. La hora del equipo no interviene (adv.pomodoro.clock-skew-client).
import type { Outputs } from "./session";

export type FocusState = Outputs["focus"]["status"];
export type FocusSession = NonNullable<FocusState["session"]>;

/** Lo que falta en `now` para una respuesta que llegó en `takenAt`, sin bajar de cero. */
export function remainingMs(session: FocusSession, takenAt: number, now: number): number {
  const since = session.status === "running" ? Math.max(0, now - takenAt) : 0;
  return Math.max(0, session.plannedMinutes * 60_000 - session.elapsedMs - since);
}

const two = (value: number) => String(value).padStart(2, "0");

/** «18:42» o «1:05:00». Redondea hacia arriba: 00:00 es que ha terminado. */
export function clockText(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60)];
  const seconds = two(total % 60);
  return hours === 0 ? `${two(minutes)}:${seconds}` : `${hours}:${two(minutes)}:${seconds}`;
}

/** «1 h 15 min», «25 min». */
export function durationText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}
