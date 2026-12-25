// `test` de los E2E: cada test llega desde su propia IP (`x-forwarded-for`, como detrás del proxy
// de Coolify), así los límites por IP de Better Auth no se cruzan entre tests. Como opción del
// contexto y no en `page`: vale también para los navegadores que el test abre con `browser`.
// Además, ningún test pasa si la política de contenido frenó algo de su página (web.security-headers).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { type BrowserContext, test as base } from "@playwright/test";
import { emptyDatabase } from "./sql";

/** Un enlace de verificación por minuto y dirección (`RATE_LIMITS.verificationEmailsPerEmail`). */
const MAIL_EVERY_MS = 61_000;

let next = 1;

export const test = base.extend<{ blocked: string[]; fresh: void }>({
  /** Cada test usa cuentas con nombre propio. Al reintentarlo ya existirían, y no probaría el primer
   * registro: empieza con la base vacía (los E2E corren de uno en uno) y cuando la web, que lo cuenta
   * en memoria, ya deja mandar otro email a las mismas direcciones. Repetir (`--repeat-each`) son
   * pasadas enteras, con otra base y otros servidores (scripts/e2e.ts). */
  fresh: [
    async ({}, use, { retry, project, titlePath }) => {
      const title = createHash("sha256").update(titlePath.join("\n")).digest("hex");
      // En un archivo: tras un fallo, Playwright sigue en otro proceso.
      const ended = join(project.outputDir, ".terminados", title);
      if (retry > 0) {
        const last = existsSync(ended) ? statSync(ended).mtimeMs : 0;
        await setTimeout(Math.max(0, last + MAIL_EVERY_MS - Date.now()));
        emptyDatabase();
      }
      await use();
      mkdirSync(dirname(ended), { recursive: true });
      writeFileSync(ended, "");
    },
    { auto: true, timeout: MAIL_EVERY_MS + 30_000 },
  ],
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, { workerIndex }) => {
    const n = next++;
    // Tras un fallo Playwright sigue en otro proceso, que cuenta desde 1: lo separa `workerIndex`.
    const ip = `10.${workerIndex & 255}.${(n >> 8) & 255}.${n & 255}`;
    await use({ ...extraHTTPHeaders, "x-forwarded-for": ip });
  },
  /** Lo que el navegador no dejó cargar o ejecutar. Quien lo provoca a propósito lo vacía. */
  blocked: [
    async ({ browser, context }, use) => {
      const blocked: string[] = [];
      const watch = (one: BrowserContext) => {
        one.on("console", (message) => {
          if (/content security policy/i.test(message.text())) blocked.push(message.text());
        });
      };
      watch(context);
      // Y los que abre el propio test, para otra persona o sin JavaScript.
      browser.on("context", watch);
      await use(blocked);
      browser.off("context", watch);
      base.expect(blocked, "frenado por la política de contenido").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
