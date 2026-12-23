// Dónde cuenta Better Auth sus límites por IP: en memoria (TRD D1, D19), en ventanas fijas que
// empiezan con el primer intento. El almacén que trae alarga la ventana con cada intento y solo vuelve
// a cero tras un minuto sin ninguno: una oficina tras una sola IP acabaría bloqueada sin pasar nunca
// de diez entradas por minuto.
import type { BetterAuthOptions } from "better-auth";
import { RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";

type Storage = NonNullable<NonNullable<BetterAuthOptions["rateLimit"]>["customStorage"]>;

export function createIpLimits(): Storage {
  /** Uno por regla: Better Auth pone la suya a cada ruta. */
  const limiters = new Map<string, RateLimiterMemory>();
  return {
    async consume(key, rule) {
      const name = `${rule.max}/${rule.window}`;
      let limiter = limiters.get(name);
      if (limiter === undefined) {
        limiter = new RateLimiterMemory({ points: rule.max, duration: rule.window });
        limiters.set(name, limiter);
      }
      try {
        await limiter.consume(key);
        return { allowed: true, retryAfter: null };
      } catch (rejected) {
        if (!(rejected instanceof RateLimiterRes)) throw rejected;
        return { allowed: false, retryAfter: Math.ceil(rejected.msBeforeNext / 1_000) };
      }
    },
  };
}
