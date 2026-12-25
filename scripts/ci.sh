#!/usr/bin/env bash
# Comprobaciones de la integración continua (F0-T20), una por job de .github/workflows/ci.yml.
# Corre desde la raíz de un clon, en el equipo o en el runner (necesita Docker): todo lo del
# proyecto va en el contenedor `dev`, como en local (README, Comandos).
#
#   scripts/ci.sh prepare     levanta dev y postgres e instala las dependencias
#   scripts/ci.sh <comprobación>
#     format · lint · typecheck · test · scripts · secrets · audit · e2e · images
#     commits                 valida cada mensaje entre CI_BASE y CI_HEAD (por defecto HEAD)
#
# Tests de este script: scripts/ci.test.sh (ci.blocks-on-failure).
set -euo pipefail

cd "$(dirname "$0")/.."
# Proyecto de compose propio: en el equipo no recrea el `dev` de desarrollo (con sus puertos).
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$(basename "$PWD" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9_\n-' '-')-ci}"
compose=(docker compose -f compose.dev.yml -f docker/compose.ci.yml)
dc() { "${compose[@]}" exec -T dev "$@"; }

check="${1:-}"
case "$check" in
  prepare)
    # En el runner el clon es de otro uid: dev y e2e corren como 1000 (compose.dev.yml).
    if [ "${CI:-}" = "true" ] && [ "$(id -u)" != "1000" ]; then sudo chown -R 1000:1000 .; fi
    "${compose[@]}" up -d --build --wait dev
    dc bun install --frozen-lockfile
    ;;
  format) dc bun fmt --check ;;
  lint) dc bun lint ;;
  typecheck) dc bun run typecheck ;;
  test) dc bun run test ;;
  scripts)
    # Tests en bash de los scripts (los .test.ts van con `test`) y el contraste del sistema de diseño.
    for script in scripts/*.test.sh; do
      # Los que necesitan Docker en el equipo se lanzan aparte: ci.test.sh a mano, restore.test.sh
      # con `images`.
      case "$script" in scripts/ci.test.sh | scripts/restore.test.sh) continue ;; esac
      echo "== $script"
      dc bash "$script"
    done
    dc bun run check-contrast
    ;;
  secrets) dc bash scripts/check-secrets.sh ;;
  audit)
    # Avisos altos o críticos que ya se miraron y no nos alcanzan, con su motivo. Se quitan al subir el
    # paquete; uno nuevo se arregla o se añade aquí con el suyo.
    ignored=(
      GHSA-42h4-gpjh-8xhf # domutils removeSubsets(): html-to-text, que convierte nuestros emails, no la llama
      GHSA-67qx-9g9r-35qr # domutils getFeed(): solo al leer canales RSS, que Foco no lee
    )
    dc bun audit --audit-level=high "${ignored[@]/#/--ignore=}"
    ;;
  # CI=true dentro del contenedor: Playwright rechaza un test.only olvidado (forbidOnly).
  e2e) "${compose[@]}" --profile e2e run --build --rm -e CI=true e2e ;;
  # Las imágenes de producción y la restauración de ida y vuelta (ops.restore-roundtrip).
  images) scripts/check-images.sh && scripts/restore.test.sh ;;
  commits)
    base="${CI_BASE:?commits necesita CI_BASE (el commit base del PR)}"
    head="${CI_HEAD:-HEAD}"
    dc bash -c '
      set -euo pipefail
      failed=0
      # La integración es lineal (ESTANDARES §9): un merge en el PR es un fallo, no se salta.
      for sha in $(git rev-list --merges "$1..$2"); do
        echo "FALLA: $sha es un merge; rebasa la rama sobre su base"; failed=1
      done
      shas="$(git rev-list --no-merges --reverse "$1..$2")"
      [ -n "$shas" ] || { echo "sin commits que validar"; exit "$failed"; }
      for sha in $shas; do
        git log -1 --format=%B "$sha" > /tmp/ci-commit-msg
        if bun scripts/check-commit-msg.ts /tmp/ci-commit-msg; then
          echo "ok: $(git log -1 --format=%s "$sha")"
        else
          echo "FALLA: $sha"; failed=1
        fi
      done
      exit "$failed"
    ' bash "$base" "$head"
    ;;
  *)
    echo "uso: scripts/ci.sh prepare|format|lint|typecheck|test|scripts|secrets|audit|e2e|images|commits" >&2
    exit 2
    ;;
esac
