// Next en modo standalone (TRD D2): `next build` deja un servidor Node autónomo en
// .next/standalone, con los paquetes del monorepo trazados desde la raíz.
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { API_POLICY, STATIC_HEADERS } from "./src/server/security-headers";

const root = fileURLToPath(new URL("../..", import.meta.url));

/**
 * Con `next dev`, el .env de la raíz del repo (README): Next solo lee el de apps/web. Las variables
 * ya definidas en el entorno mandan. Ni `next build` ni `next start` lo leen: un servidor de
 * producción arrancado desde un clon no hereda los valores de desarrollo.
 */
function loadRootEnv() {
  const envFile = `${root}/.env`;
  if (!existsSync(envFile)) return;
  for (const [name, value] of Object.entries(parseEnv(readFileSync(envFile, "utf8")))) {
    process.env[name] ??= value;
  }
}

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: root,
  turbopack: { root },
  // Los paquetes del monorepo se publican como TypeScript sin compilar.
  transpilePackages: ["@foco/api", "@foco/core", "@foco/email"],
  // Se cargan desde node_modules en el servidor, sin empaquetar (pino usa workers; pg, módulos de Node).
  serverExternalPackages: ["pg", "pino"],
  poweredByHeader: false,
  headers: () => [
    { source: "/:path*", headers: [...STATIC_HEADERS] },
    {
      source: "/api/:path*",
      headers: [{ key: "Content-Security-Policy", value: API_POLICY }],
    },
  ],
  // El título llega con la página, para cualquier navegador: si va aparte, cada navegación o relectura
  // en vivo deja la página sin título (WCAG 2.4.2) hasta unos 300 ms.
  htmlLimitedBots: /.*/,
  reactStrictMode: true,
  // `next dev` y `next build` no escriben archivos de instrucciones para agentes en el repo: las
  // del proyecto están en AGENTS.md de la raíz.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default function nextConfig(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) loadRootEnv();
  return withNextIntl(config);
}
