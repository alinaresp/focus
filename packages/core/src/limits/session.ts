// Límite de peticiones tRPC por sesión o por token (TRD D19, api.rate-limit-per-session): en memoria, por
// proceso. Cuenta cada procedimiento, también los de un lote: un lote de mil llamadas no cuesta una.
import { RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";
import { RateLimited } from "../errors";

/** 600 procedimientos por minuto y sesión: de sobra para la web (D19). */
export const SESSION_RATE_LIMIT = { points: 600, durationSeconds: 60 } as const;

/** 20 tokens que no valen por minuto e IP (F2-T07); pasado, 429 en vez de 401. */
export const INVALID_TOKEN_RATE_LIMIT = { points: 20, durationSeconds: 60 } as const;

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
