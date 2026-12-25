# Imagen de producción de la web (TRD §13, D3): se instala y se construye con Bun y se ejecuta en
# Node con la salida standalone de Next. Contexto: la raíz del repo (.dockerignore).
# Cada imagen, en su línea FROM y por digest: es donde Dependabot la ve (TRD D93).
FROM oven/bun:1.5@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /src
# Primero los manifiestos: la instalación se cachea mientras no cambien las dependencias.
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/api/package.json packages/api/
COPY packages/cli/package.json packages/cli/
COPY packages/core/package.json packages/core/
COPY packages/email/package.json packages/email/
RUN bun install --frozen-lockfile --ignore-scripts
COPY apps/web apps/web
COPY packages/api packages/api
COPY packages/core packages/core
COPY packages/email packages/email
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run --filter @foco/web build \
 && bun build apps/web/src/standalone-start.ts --target=node --format=esm --outfile=start.mjs

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NODE_OPTIONS=--max-old-space-size=512
WORKDIR /app
# El servidor autónomo, más lo que `standalone` no copia (fila 49): los estáticos junto a server.js.
COPY --from=build /src/apps/web/.next/standalone ./
COPY --from=build /src/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /src/start.mjs ./start.mjs
# El código es de root y solo de lectura para el proceso; escribe solo en la caché de Next y en los
# adjuntos (un volumen nuevo hereda este dueño).
RUN mkdir -p apps/web/.next/cache /data/attachments \
 && chown node:node apps/web/.next/cache /data/attachments
USER node
EXPOSE 3000
# Valida las variables y después carga apps/web/server.js (apps/web/src/standalone-start.ts).
CMD ["node", "start.mjs"]
