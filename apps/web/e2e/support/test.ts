// `test` de los E2E: cada test llega desde su propia IP (`x-forwarded-for`, como detrás del proxy
// de Coolify), así los límites por IP de Better Auth no se cruzan entre tests. Como opción del
// contexto y no en `page`: vale también para los navegadores que el test abre con `browser`.
// Además, ningún test pasa si la política de contenido frenó algo de su página (web.security-headers).
import { test as base } from "@playwright/test";

let next = 1;

export const test = base.extend<{ blocked: string[] }>({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, { workerIndex }) => {
    const n = next++;
    // Tras un fallo Playwright sigue en otro proceso, que cuenta desde 1: lo separa `workerIndex`.
    const ip = `10.${workerIndex & 255}.${(n >> 8) & 255}.${n & 255}`;
    await use({ ...extraHTTPHeaders, "x-forwarded-for": ip });
  },
  /** Lo que el navegador no dejó cargar o ejecutar. Quien lo provoca a propósito lo vacía. */
  blocked: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      context.on("console", (message) => {
        if (/content security policy/i.test(message.text())) blocked.push(message.text());
      });
      await use(blocked);
      base.expect(blocked, "frenado por la política de contenido").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
