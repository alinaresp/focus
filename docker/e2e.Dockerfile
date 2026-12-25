# Tests E2E: imagen oficial de Playwright (misma versión que el paquete del TRD) más Bun,
# para que la configuración de Playwright construya y arranque la web dentro del mismo contenedor.
# Node 26, el mismo mayor que corre la web (TRD §4), por delante del que trae la imagen.
# Cada imagen, en su línea FROM y por digest: es donde Dependabot la ve (TRD D93).
FROM oven/bun:1.5@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS node

FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN node --version | grep -q "^v26\."
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx
WORKDIR /workspace
