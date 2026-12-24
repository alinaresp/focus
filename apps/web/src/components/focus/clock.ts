// El tiempo que se muestra de una sesión (TRD §11, criterio C6). Lo cuenta el servidor: `elapsedMs` es
// lo transcurrido cuando respondió, y desde entonces suma un reloj que solo mide lo que pasa
// (`performance.now()`). La hora del equipo no interviene: puede ir una hora adelantada o cambiar a
// media sesión (adv.pomodoro.clock-skew-client).
import type { FocusState } from "@foco/core";

type Timed = Pick<FocusState, "session">;

/** Cuándo llegó cada respuesta, en el reloj de la página. */
const arrivals = new WeakMap<object, number>();

/** Anota la llegada de una respuesta, si es la primera vez que se ve. */
export function arrived(state: object, now: number = performance.now()): number {
  const known = arrivals.get(state);
  if (known !== undefined) return known;
  arrivals.set(state, now);
  return now;
}

/** Lo que falta en `now`, sin bajar de cero; `null` sin sesión. */
export function remainingMs(state: Timed, now: number): number | null {
  const { session } = state;
  if (session === null) return null;
  const since = session.status === "running" ? Math.max(0, now - arrived(state, now)) : 0;
  return Math.max(0, session.plannedMinutes * 60_000 - session.elapsedMs - since);
}

/** «18:42» o «1:05:00». Redondea hacia arriba: 0:00 es que ha terminado. */
export function clockText(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const two = (value: number) => String(value).padStart(2, "0");
  const seconds = two(total % 60);
  return hours === 0 ? `${two(minutes)}:${seconds}` : `${hours}:${two(minutes)}:${seconds}`;
}

/** De dos respuestas, la más nueva: una lectura que ya viajaba puede llegar tras un cambio. */
export function newest(known: FocusState | undefined, next: FocusState): FocusState {
  return known !== undefined && Date.parse(known.serverNow) > Date.parse(next.serverNow)
    ? known
    : next;
}

/** Horas y minutos enteros de un total. */
export function hoursAndMinutes(ms: number): { hours: number; minutes: number } {
  const minutes = Math.floor(ms / 60_000);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
