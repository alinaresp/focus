// `test` de los E2E: cada test llega desde su propia IP (`x-forwarded-for`, como detrás del proxy
// de Coolify), así los límites por IP de Better Auth no se cruzan entre tests.
import { test as base } from "@playwright/test";

let next = 1;

export const test = base.extend<{ clientIp: string }>({
  clientIp: [
    async ({ context }, use) => {
      const n = next++;
      const ip = `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
      await context.setExtraHTTPHeaders({ "x-forwarded-for": ip });
      await use(ip);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
