// Límites por socket (TRD §8), comprobados al llegar cada mensaje y antes de ponerlo en cola: una
// ráfaga no hace crecer la cola ni llega a la base.
import { IDLE_TIMEOUT_MS, MAX_MESSAGES_PER_SECOND } from "@foco/core/realtime-protocol";

/** Lo que se guarda para un socket que no lee; pasado, se corta y al volver recarga (TRD §8). */
export const MAX_BUFFERED_BYTES = 1024 * 1024;

export interface SocketLimits {
  /** Mensajes que aún puede enviar ahora; se rellena a `MAX_MESSAGES_PER_SECOND` por segundo. */
  tokens: number;
  refilledAtMs: number;
  /** Mensajes rechazados seguidos. */
  rejected: number;
  lastPingMs: number;
}

/** Rechazos seguidos tras los que ya no se contesta: se cierra. */
const MAX_REJECTED = 100;

export const newLimits = (nowMs: number): SocketLimits => ({
  tokens: MAX_MESSAGES_PER_SECOND,
  refilledAtMs: nowMs,
  rejected: 0,
  lastPingMs: nowMs,
});

/** Descuenta un mensaje: `ok`, `reject` (se contesta `rate_limited`) o `close` (sigue insistiendo). */
export function takeMessage(limits: SocketLimits, nowMs: number): "ok" | "reject" | "close" {
  const elapsed = Math.max(nowMs - limits.refilledAtMs, 0);
  limits.refilledAtMs = nowMs;
  limits.tokens = Math.min(
    limits.tokens + (elapsed / 1000) * MAX_MESSAGES_PER_SECOND,
    MAX_MESSAGES_PER_SECOND,
  );
  if (limits.tokens < 1) return ++limits.rejected > MAX_REJECTED ? "close" : "reject";
  limits.tokens -= 1;
  limits.rejected = 0;
  return "ok";
}

export const isIdle = (limits: SocketLimits, nowMs: number): boolean =>
  nowMs - limits.lastPingMs >= IDLE_TIMEOUT_MS;
