// `test` de los E2E: cada test llega desde su propia IP (`x-forwarded-for`, como detrás del proxy
// de Coolify), así los límites por IP de Better Auth no se cruzan entre tests. Como opción del
// contexto y no en `page`: vale también para los navegadores que el test abre con `browser`.
import { test as base } from "@playwright/test";

let next = 1;

export const test = base.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, { workerIndex }) => {
    const n = next++;
    // Tras un fallo Playwright sigue en otro proceso, que cuenta desde 1: lo separa `workerIndex`.
    const ip = `10.${workerIndex & 255}.${(n >> 8) & 255}.${n & 255}`;
    await use({ ...extraHTTPHeaders, "x-forwarded-for": ip });
  },
});

export { expect } from "@playwright/test";
