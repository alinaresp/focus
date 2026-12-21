// Dice qué rutas recoge el matcher del proxy, con la utilidad de pruebas de Next. Va en un proceso
// aparte (lo lanza proxy.test.ts): esa utilidad usa el AsyncLocalStorage global que Next pone en
// Node; en Bun no existe, y sin él Next deja uno falso que rompe a quien corra después en el mismo
// proceso (los tests de Better Auth). Aquí se le da el de node:async_hooks, como hace Next.
// Uso: bun test/proxy-matcher.ts /ruta/1 /ruta/2 → {"/ruta/1": true, ...}
import { AsyncLocalStorage } from "node:async_hooks";

Object.assign(globalThis, { AsyncLocalStorage });
const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server");
const { PHASE_PRODUCTION_SERVER } = await import("next/constants");
const nextConfig = (await import("../next.config")).default(PHASE_PRODUCTION_SERVER);
const { config } = await import("../src/proxy");

const result = Object.fromEntries(
  process.argv
    .slice(2)
    .map((url) => [url, unstable_doesMiddlewareMatch({ config, nextConfig, url })]),
);
console.log(JSON.stringify(result));
