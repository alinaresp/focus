// El tiempo de una sesión (TRD §11), siempre desde marcas del servidor:
// fin − started_at − Σ(fin_de_pausa − paused_at), donde `fin` es ahora mientras sigue abierta.
export interface TimedSession {
  startedAt: string;
  endedAt: string | null;
  plannedMinutes: number;
  pauses: readonly { pausedAt: string; resumedAt: string | null }[];
}

/** Nanosegundos: un `timestamptz` guarda microsegundos y redondear a milisegundos podría dejar el
 * fin de una sesión antes de su última reanudación. */
const ns = (mark: string): bigint => Temporal.Instant.from(mark).epochNanoseconds;

function elapsedNs(session: TimedSession, now: Temporal.Instant): bigint {
  const end = session.endedAt === null ? now.epochNanoseconds : ns(session.endedAt);
  let elapsed = end - ns(session.startedAt);
  for (const pause of session.pauses) {
    elapsed -= (pause.resumedAt === null ? end : ns(pause.resumedAt)) - ns(pause.pausedAt);
  }
  return elapsed > 0n ? elapsed : 0n;
}

const plannedNs = (session: TimedSession): bigint =>
  BigInt(session.plannedMinutes) * 60_000_000_000n;

/** Lo transcurrido, nunca más de lo previsto: una sesión que el worker aún no ha cerrado (estaba
 * parado) no sigue sumando. */
export function elapsedMs(session: TimedSession, now: Temporal.Instant): number {
  const elapsed = elapsedNs(session, now);
  const planned = plannedNs(session);
  return Number((elapsed < planned ? elapsed : planned) / 1_000_000n);
}

/** Cuándo llega a cero, o llegó, si no se pausa más; `null` si está en pausa. */
export function deadline(session: TimedSession): Temporal.Instant | null {
  let paused = 0n;
  for (const pause of session.pauses) {
    if (pause.resumedAt === null) return null;
    paused += ns(pause.resumedAt) - ns(pause.pausedAt);
  }
  return Temporal.Instant.fromEpochNanoseconds(ns(session.startedAt) + plannedNs(session) + paused);
}

/** Si ya llegó a cero, el instante en que lo hizo. */
export function finishedAt(session: TimedSession, now: Temporal.Instant): Temporal.Instant | null {
  const end = deadline(session);
  return end !== null && Temporal.Instant.compare(end, now) <= 0 ? end : null;
}
