#!/usr/bin/env bash
# ci.blocks-on-failure (TESTING-ADVERSARIAL §5): las comprobaciones de la CI pasan en un clon limpio
# y cada una falla, por su motivo, con un fallo de su tipo. Corre scripts/ci.sh como lo hará el
# runner: un clon completo del repo (con el árbol de trabajo encima) en .ci-test/, levantado como
# otro proyecto de compose. Lento: construye la web, pasa todos los tests y las imágenes.
#
# Uso, desde el equipo (necesita Docker y el contenedor dev en marcha): scripts/ci.test.sh
# CI_TEST_SKIP="images e2e" omite comprobaciones del recorrido en verde.
set -euo pipefail

cd "$(dirname "$0")/.."
# El dev del equipo, en su propio proyecto (el del clon va en COMPOSE_PROJECT_NAME).
main=(env -u COMPOSE_PROJECT_NAME docker compose -f "$PWD/compose.dev.yml" exec -T dev)
# Un clon por ejecución: dos pruebas a la vez no se borran el clon la una a la otra.
run_dir="$PWD/.ci-test/run-$$"
inner_dir="/workspace/.ci-test/run-$$"
export COMPOSE_PROJECT_NAME="foco-ci-test-$$"
fails=0
ok() { echo "ok: $*"; }
fail() { echo "FALLA: $*"; fails=$((fails + 1)); }

cleanup() {
  if [ -d "$run_dir" ]; then
    (cd "$run_dir" && docker compose -f compose.dev.yml -f docker/compose.ci.yml --profile e2e \
      down -v --remove-orphans >/dev/null 2>&1) || true
  fi
  "${main[@]}" rm -rf "$inner_dir" || true
}
trap cleanup EXIT

echo "== clon en .ci-test/run-$$"
"${main[@]}" rm -rf "$inner_dir"
"${main[@]}" git clone -q /workspace "$inner_dir"
# El árbol de trabajo encima (lo versionado y lo nuevo sin ignorar), como un commit más.
"${main[@]}" bash -c "
  set -euo pipefail
  # Primero se quita lo versionado del clon: así un archivo borrado o renombrado también falta allí.
  git -C '$inner_dir' ls-files -z | (cd '$inner_dir' && xargs -0 -r rm -f --)
  git ls-files -z -co --exclude-standard | while IFS= read -r -d '' f; do
    if [ -e \"\$f\" ] || [ -L \"\$f\" ]; then printf '%s\\0' \"\$f\"; fi
  done | tar --null -T - -cf - | tar -xf - -C '$inner_dir'
  cd '$inner_dir'
  git add -A
  git -c user.name=ci -c user.email=ci@example.invalid commit -q --no-verify --allow-empty \
    -m 'ci(ci): 👷 árbol de trabajo para la prueba de la CI' \
    -m '- Lo que aún no está en un commit, para probarlo como un PR.' \
    -m \$'Tests: ci.blocks-on-failure\nRevisión: Codex (prueba)\nRefs: F0-T20'
"
cd "$run_dir"
ci() { scripts/ci.sh "$@"; }
inside() { docker compose -f compose.dev.yml -f docker/compose.ci.yml exec -T dev "$@"; }

echo "== preparación"
ci prepare >/dev/null

echo "== en verde, cada comprobación pasa"
for check in format lint typecheck test scripts secrets audit e2e images; do
  case " ${CI_TEST_SKIP:-} " in *" $check "*) echo "omitida: $check"; continue ;; esac
  if ci "$check" >"/tmp/ci-$$-$check.log" 2>&1; then ok "$check pasa"
  else fail "$check falla en limpio"; tail -30 "/tmp/ci-$$-$check.log"; fi
done
base="$(inside git rev-parse HEAD)"
if CI_BASE="$base" ci commits >/dev/null 2>&1; then ok "commits pasa sin commits nuevos"
else fail "commits falla sin commits nuevos"; fi

echo "== con un fallo de cada tipo"
token="foco_pat_$(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' | head -c 43)"
inside bash -c "
  set -euo pipefail
  printf 'export const ciFormato   =  1;\n' > packages/core/src/ci-fallo-formato.ts
  printf 'export const ciLint: any = 1;\n' > packages/core/src/ci-fallo-lint.ts
  printf 'export const ciTipos: number = \"texto\";\n' > packages/core/src/ci-fallo-tipos.ts
  printf 'import { expect, test } from \"bun:test\";\n\ntest(\"ci-fallo-test\", () => {\n  expect(1).toBe(2);\n});\n' \
    > packages/core/src/ci-fallo.test.ts
  printf 'import { expect, test } from \"./support/test\";\n\ntest(\"ci-fallo-e2e\", () => {\n  expect(1).toBe(2);\n});\n' \
    > apps/web/e2e/ci-fallo.e2e.ts
  printf 'import { test } from \"./support/test\";\n\ntest.only(\"ci-fallo-only\", () => {});\n' \
    > apps/web/e2e/ci-fallo-only.e2e.ts
  printf '#!/usr/bin/env bash\necho ci-fallo-script\nexit 1\n' > scripts/ci-fallo.test.sh
  # Un paquete con avisos graves de siempre.
  bun add --dev --exact lodash@4.17.11 >/dev/null 2>&1
  sed -i 's/^USER bun\$/# ci-fallo-imagen: sin USER/' docker/worker.Dockerfile
  printf 'token de una grabación: %s\n' '$token' > docs/ci-fallo-secreto.txt
  git add -A
  git -c user.name=ci -c user.email=ci@example.invalid commit -q --no-verify \
    -m 'test(ci): ✅ fallos plantados para la prueba de la CI' \
    -m '- Un fallo por comprobación.' \
    -m \$'Tests: ci.blocks-on-failure\nRevisión: Codex (prueba)\nRefs: F0-T20'
  git -c user.name=ci -c user.email=ci@example.invalid commit -q --no-verify --allow-empty -m 'cambio sin formato'
  # Un merge con mensaje válido: la CI lo rechaza por ser un merge.
  git checkout -q -b ci-lateral HEAD~2
  git -c user.name=ci -c user.email=ci@example.invalid commit -q --no-verify --allow-empty \
    -m 'docs(ci): 📝 rama lateral' -m '- Para el merge.' \
    -m \$'Tests: ci.blocks-on-failure\nRevisión: Codex (prueba)\nRefs: F0-T20'
  git checkout -q -
  git -c user.name=ci -c user.email=ci@example.invalid merge -q --no-ff --no-verify ci-lateral \
    -m 'docs(ci): 📝 merge de la rama lateral' -m '- Merge.' \
    -m \$'Tests: ci.blocks-on-failure\nRevisión: Codex (prueba)\nRefs: F0-T20'
"
# Cada comprobación debe fallar y su salida, nombrar el fallo plantado para ella.
expect_fail() {
  local check="$1" marker="$2" log="/tmp/ci-$$-$1-rojo.log"
  if CI_BASE="$base" ci "$check" >"$log" 2>&1; then fail "$check pasa con su fallo plantado"
  elif grep -q -- "$marker" "$log"; then ok "$check falla por su fallo ($marker)"
  else fail "$check falla, pero sin nombrar $marker"; tail -20 "$log"; fi
}
expect_fail format ci-fallo-formato
expect_fail lint ci-fallo-lint
expect_fail typecheck ci-fallo-tipos
expect_fail test ci-fallo-test
expect_fail scripts ci-fallo-script
expect_fail secrets "leaks found"
expect_fail audit lodash
expect_fail images "ci-fallo-imagen\|corre como root"
# Con un test.only, Playwright (forbidOnly con CI=true) no corre nada; sin él, falla el test plantado.
expect_fail e2e ci-fallo-only
inside rm apps/web/e2e/ci-fallo-only.e2e.ts
expect_fail e2e ci-fallo-e2e
expect_fail commits "es un merge"
# El mensaje inválido y el merge; los demás mensajes son válidos.
if [ "$(grep -c "^FALLA: " "/tmp/ci-$$-commits-rojo.log" || true)" = "2" ] &&
  grep -q "^FALLA: .*[0-9a-f]\{40\}$" "/tmp/ci-$$-commits-rojo.log"; then
  ok "commits marca solo el mensaje inválido y el merge"
else fail "commits no marca exactamente el mensaje inválido y el merge"; cat "/tmp/ci-$$-commits-rojo.log"; fi

if [ "$fails" -eq 0 ]; then echo "todas las comprobaciones pasan"; else echo "$fails comprobaciones fallaron"; exit 1; fi
