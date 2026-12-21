# Tests E2E: imagen oficial de Playwright (misma versión que el paquete del TRD) más Bun,
# para que la configuración de Playwright construya y arranque la web dentro del mismo contenedor.
# Node 26, el mismo mayor que corre la web (TRD §4), por delante del que trae la imagen.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
COPY --from=node:26-bookworm-slim /usr/local/bin/node /usr/local/bin/node
RUN node --version | grep -q "^v26\."
COPY --from=oven/bun:1.5 /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx
WORKDIR /workspace
