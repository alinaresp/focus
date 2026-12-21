# Tests E2E: imagen oficial de Playwright (misma versión que el paquete del TRD) más Bun,
# para que la configuración de Playwright construya y arranque la web dentro del mismo contenedor.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
COPY --from=oven/bun:1.5 /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx
WORKDIR /workspace
