# Imagen de producción del worker y del servicio `migrate` (TRD §13, D3): Bun ejecuta el TypeScript
# de `apps/worker` y `packages/core` sin compilar; solo dependencias de producción del worker.
# Contexto: la raíz del repo (.dockerignore).
FROM oven/bun:1.5-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS deps
WORKDIR /app
COPY package.json bun.lock tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/api/package.json packages/api/
COPY packages/cli/package.json packages/cli/
COPY packages/core/package.json packages/core/
COPY packages/email/package.json packages/email/
# Sin peers opcionales: Better Auth declara Next, React, Playwright o PGlite, que el worker no usa.
RUN bun install --frozen-lockfile --production --omit=peer --ignore-scripts --filter @foco/worker
COPY packages/core packages/core
COPY apps/worker apps/worker
# Los tests no viajan en la imagen.
RUN find apps packages -name "*.test.ts" -delete \
 && rm -rf packages/core/test apps/worker/test

FROM oven/bun:1.5-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app ./
# /backups: la copia diaria de adjuntos (apps/worker/scripts/backup-attachments.sh). Un volumen nuevo
# montado ahí hereda el dueño.
RUN mkdir -p /data/attachments /backups && chown bun:bun /data/attachments /backups
USER bun
EXPOSE 3001
# Sin .env: la configuración llega del entorno (README, «Variables de entorno»).
CMD ["bun", "--no-env-file", "apps/worker/src/main.ts"]
