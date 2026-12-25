// Límite de peticiones tRPC por sesión o por token (TRD D19, api.rate-limit-per-session): en memoria, por
// proceso. Cuenta cada procedimiento, también los de un lote: un lote de mil llamadas no cuesta una.
import { RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";
import { RateLimited } from "../errors";

/** 600 procedimientos por minuto y sesión: de sobra para la web (D19). */
export const SESSION_RATE_LIMIT = { points: 600, durationSeconds: 60 } as const;

/** 20 tokens que no valen por minuto e IP (F2-T07); pasado, 429 en vez de 401 y, en el worker, ningún
 * intento más de esa IP llega a la base (F2-T09). */
export const INVALID_TOKEN_RATE_LIMIT = { points: 20, durationSeconds: 60 } as const;

/** 60 lecturas sin sesión por minuto e IP: la vista previa de una invitación es lo único de la API
 * que contesta a cualquiera (adv.invite.preview-rate-limit). */
export const PUBLIC_READ_RATE_LIMIT = { points: 60, durationSeconds: 60 } as const;

/** 40 invitaciones o reenvíos por hora y cuenta: cada uno manda un email (adv.invite.email-flood). */
export const EMAIL_RATE_LIMIT = { points: 40, durationSeconds: 3_600 } as const;

export interface SessionLimiter {
  /** Gasta un punto de la sesión; pasado el límite, `RateLimited` con lo que falta para el próximo. */
  consume(sessionId: string): Promise<void>;
  /** Sin gastar: `RateLimited` si la sesión ya agotó su cupo. Va antes de leer nada de la base. */
  ensureWithin(sessionId: string): Promise<void>;
}

export function createSessionLimiter(
  limit: { points: number; durationSeconds: number } = SESSION_RATE_LIMIT,
): SessionLimiter {
  const limiter = new RateLimiterMemory({ points: limit.points, duration: limit.durationSeconds });
  return {
    async consume(sessionId) {
      try {
        await limiter.consume(sessionId);
      } catch (error) {
        if (!(error instanceof RateLimiterRes)) throw error;
        throw new RateLimited(error.msBeforeNext / 1000);
      }
    },
    async ensureWithin(sessionId) {
      const state = await limiter.get(sessionId);
      if (state !== null && state.consumedPoints >= limit.points) {
        throw new RateLimited(state.msBeforeNext / 1000);
      }
    },
  };
}

/** Cierra un intento reservado; solo cuenta si falló. */
export type SettleAttempt = (failed: boolean) => Promise<void>;

export interface AttemptLimiter {
  /** Reserva un intento; `null` si entre los fallidos y los que están en curso no queda ninguno. */
  take(key: string): Promise<SettleAttempt | null>;
}

/** Cuenta solo los intentos que fallan. Los que están en curso ocupan sitio hasta saberse, así que una
 * ráfaga a la vez no pasa del tope; uno rechazado no gasta nada, y uno bueno solo libera el suyo. */
export function createAttemptLimiter(limit: {
  points: number;
  durationSeconds: number;
}): AttemptLimiter {
  const failures = new RateLimiterMemory({ points: limit.points, duration: limit.durationSeconds });
  const running = new Map<string, number>();
  return {
    async take(key) {
      const failed = (await failures.get(key))?.consumedPoints ?? 0;
      const before = running.get(key) ?? 0;
      if (failed + before >= limit.points) return null;
      running.set(key, before + 1);
      return async (wrong) => {
        // Antes de soltar el sitio: entre medias no cabe otro. Lleno, `penalty` no lanza.
        if (wrong) await failures.penalty(key);
        const left = (running.get(key) ?? 1) - 1;
        if (left > 0) running.set(key, left);
        else running.delete(key);
      };
    },
  };
}
