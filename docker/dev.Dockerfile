# Contenedor de desarrollo de Foco: Node (runtime de la web) + Bun (todo lo demás)
# y gitleaks para detectar secretos. Codex no va aquí: corre en el equipo del autor (docs/plan/README.md).
# Cada imagen, en su línea FROM y por digest: es donde Dependabot la ve (TRD D93).
FROM oven/bun:1.5@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun

FROM node:26-bookworm@sha256:46b1474ea201f33d5e7e48161021d9951de265d886ec0e638ebfb430ac3e84be

ARG GITLEAKS_VERSION=8.30.1

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
# postgresql-client de Debian es más antiguo que el servidor: vale para psql, no para pg_dump.
# Copias y restauración usan las herramientas de la imagen postgres (docs/plan/fase-0.md, F0-T22).
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx \
 && apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates jq postgresql-client \
 && rm -rf /var/lib/apt/lists/*

# gitleaks: binario oficial verificado contra el archivo de sumas de su release.
RUN set -eu; \
    case "$(dpkg --print-architecture)" in amd64) arch=x64 ;; arm64) arch=arm64 ;; *) echo "arquitectura no soportada" >&2; exit 1 ;; esac; \
    base="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}"; \
    file="gitleaks_${GITLEAKS_VERSION}_linux_${arch}.tar.gz"; \
    cd /tmp; \
    curl -fsSLO "${base}/${file}"; \
    curl -fsSL "${base}/gitleaks_${GITLEAKS_VERSION}_checksums.txt" | grep " ${file}\$" | sha256sum -c -; \
    tar -xzf "${file}" -C /usr/local/bin gitleaks; \
    rm "${file}"; \
    gitleaks version

# Directorio del volumen de caché creado con dueño node: un volumen nuevo hereda ese dueño.
RUN mkdir -p /home/node/.bun/install/cache && chown -R node:node /home/node/.bun

USER node
WORKDIR /workspace
CMD ["sleep", "infinity"]
