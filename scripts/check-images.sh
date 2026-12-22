#!/usr/bin/env bash
# Comprueba las imágenes de producción y compose.coolify.yml (F0-T19). Corre en el equipo o en CI,
# donde hay Docker: el contenedor dev no tiene su socket (D29).
#   infra.images-non-root: web, worker y migrate con usuario sin privilegios, sin herramientas de
#     compilación, sin .env ni tests dentro.
#   env.missing-variable-fails-fast: sin variables, cada imagen sale con 1 y nombra DATABASE_URL
#     sin abrir el puerto.
#   Con una migración que falla, ni web ni worker llegan a arrancar (H10, en Docker Compose).
#   Arranque completo con un Postgres de prueba: migrate termina bien antes de web y worker, ambos
#     sanos, /api/health en 200 y la página carga su CSS desde la imagen (fila 49).
# Uso: scripts/check-images.sh   (desde la raíz del repo)
set -euo pipefail

# Las imágenes (foco-check-*) y los puertos son comunes: dos ejecuciones en el mismo Docker van una
# tras otra, no a la vez.
exec 9>"${TMPDIR:-/tmp}/foco-check-images.lock"
flock 9
# Un proyecto por ejecución: la limpieza de una no toca los contenedores de otra.
project="foco-check-$$"
web_port="${CHECK_WEB_PORT:-3200}"
worker_port="${CHECK_WORKER_PORT:-3201}"
# `exclude_from_hc` es de Coolify y Docker Compose la rechaza: una copia sin ella, con la raíz del
# repo como directorio del proyecto (los `build.context` siguen apuntando aquí).
plain="$(mktemp --suffix=.yml)"
grep -v "exclude_from_hc" compose.coolify.yml >"$plain"
# Sin el .env de desarrollo de la raíz: solo cuentan las variables de este script.
no_env="$(mktemp)"
compose=(docker compose -p "$project" --project-directory "$PWD" --env-file "$no_env"
  -f "$plain" -f docker/coolify.check.yml)
failures=0
fail() {
  echo "FALLA: $*" >&2
  failures=$((failures + 1))
}
ok() { echo "ok: $*"; }

# Variables de una instalación de prueba; el secreto se genera en cada ejecución. Las opcionales,
# sin heredar del shell: se prueban sus valores por defecto.
unset WORKER_URL SERVICE_NAME_WORKER WS_PATH LOG_LEVEL SENTRY_DSN ATTACHMENTS_QUOTA_MB RESEND_API_KEY
export DATABASE_URL="postgres://foco:foco@postgres:5432/foco"
export APP_URL="http://localhost:${web_port}"
BETTER_AUTH_SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n')"
export BETTER_AUTH_SECRET
export EMAIL_FROM="Foco <foco@foco.test>"
export FOCO_SIGNUP_EMAILS="owner@foco.test"
export FOCO_ENV="test"
export WS_PUBLIC_URL="ws://localhost:${worker_port}/ws"
export CHECK_WEB_PORT="$web_port" CHECK_WORKER_PORT="$worker_port"

created_canaries=()
failing=""
cleanup() {
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -f "$plain" "$no_env" "$failing" "${created_canaries[@]}"
}
trap cleanup EXIT

# Testigos: .env de equipo en subcarpetas que el build copia; ninguno debe acabar en una imagen.
# Next copia a standalone los .env y .env.production de apps/web.
canaries=(apps/web/.env.production packages/core/.env apps/worker/.env)
for canary in "${canaries[@]}"; do
  [ -e "$canary" ] && continue
  echo "TESTIGO=no-debe-viajar" >"$canary"
  created_canaries+=("$canary")
done

echo "== construir"
"${compose[@]}" build --quiet
web_image="foco-check-web"
worker_image="foco-check-worker"
migrate_image="foco-check-worker"

echo "== infra.images-non-root"
for image in "$web_image" "$worker_image" "$migrate_image"; do
  uid="$(docker run --rm --entrypoint id "$image" -u)"
  [ "$uid" != "0" ] && ok "$image corre con uid $uid" || fail "$image corre como root"
  # Los tests propios (apps/, packages/); los de dependencias de terceros no cuentan.
  found="$(docker run --rm --entrypoint sh "$image" -c \
    'find / -xdev \( -name ".env" -o -name ".env.*" -o -name ".git" \) -not -path "/proc/*" \
       2>/dev/null | head -5
     find /app/apps /app/packages -name "*.test.ts" -not -path "*/node_modules/*" 2>/dev/null \
       | head -5')"
  [ -z "$found" ] && ok "$image sin .env, .git ni tests" || fail "$image contiene: $found"
  tools="$(docker run --rm --entrypoint sh "$image" -c \
    'for t in gcc g++ cc make tsc; do command -v "$t"; done; true')"
  [ -z "$tools" ] && ok "$image sin herramientas de compilación" || fail "$image tiene: $tools"
done
if docker run --rm --entrypoint sh "$web_image" -c 'command -v bun' >/dev/null; then
  fail "la imagen de la web lleva Bun (se ejecuta en Node)"
else
  ok "la web se ejecuta solo con Node"
fi

echo "== env.missing-variable-fails-fast"
# Configuración de producción válida (sin base alcanzable: la validación va antes de conectar).
valid=(
  -e "DATABASE_URL=postgres://foco:foco@nadie.invalid:5432/foco"
  -e "APP_URL=https://foco.example"
  -e "BETTER_AUTH_SECRET=$BETTER_AUTH_SECRET"
  -e "EMAIL_FROM=Foco <foco@foco.example>"
  -e "FOCO_ENV=production"
  -e "RESEND_API_KEY=re_check_nunca_se_usa"
  -e "FOCO_SIGNUP_EMAILS=owner@foco.example"
)
# Arranca la imagen con todo válido salvo `missing`: debe salir con 1 nombrándola, su puerto no
# debe aceptar conexiones mientras vive y no debe anunciar que escucha («Ready» de Next, «worker
# escuchando»): Next puede abrir el puerto y salir en milisegundos, antes de que la sonda llegue.
check_missing() {
  local name="$1" missing="$2" port="$3"
  shift 3
  local env=()
  for ((i = 0; i < ${#valid[@]}; i += 2)); do
    [[ "${valid[i + 1]}" == "$missing="* ]] || env+=("${valid[i]}" "${valid[i + 1]}")
  done
  local probe=$((port + 1000))
  local id
  id="$(docker run -d -p "127.0.0.1:${probe}:${port}" "${env[@]}" "$@")"
  local opened=no
  for _ in $(seq 1 40); do
    [ "$(docker inspect -f '{{.State.Running}}' "$id")" = "true" ] || break
    if curl -s -o /dev/null --max-time 0.2 "http://127.0.0.1:${probe}/"; then opened=yes; fi
    sleep 0.1
  done
  local code out
  if ! code="$(timeout 30 docker wait "$id")"; then
    code="sigue en marcha"
    docker kill "$id" >/dev/null 2>&1 || true
  fi
  out="$(docker logs "$id" 2>&1)"
  docker rm -f "$id" >/dev/null
  [ "$code" = "1" ] && ok "$name sin $missing sale con 1" || fail "$name sin $missing salió con $code"
  grep -q "$missing" <<<"$out" && ok "$name nombra $missing" || fail "$name no nombra $missing"
  if [ "$opened" = "no" ] && ! grep -qE "Ready|escuchando" <<<"$out"; then
    ok "$name sin $missing no abre el puerto"
  else
    fail "$name sin $missing abrió el puerto"
  fi
}
for missing in DATABASE_URL APP_URL BETTER_AUTH_SECRET EMAIL_FROM RESEND_API_KEY FOCO_SIGNUP_EMAILS; do
  check_missing web "$missing" 3000 "$web_image"
done
for missing in DATABASE_URL APP_URL BETTER_AUTH_SECRET EMAIL_FROM RESEND_API_KEY; do
  check_missing worker "$missing" 3001 "$worker_image"
done
check_missing migrate DATABASE_URL 3001 "$migrate_image" bun --no-env-file packages/core/src/db/migrate.ts

echo "== H10: una migración que falla bloquea web y worker"
failing="$(mktemp --suffix=.yml)"
cat >"$failing" <<'YAML'
services:
  migrate:
    command: ["sh", "-c", "sleep 3; exit 1"]
YAML
if "${compose[@]}" -f "$failing" up -d >/dev/null 2>&1; then
  fail "el arranque siguió con la migración fallida"
else
  ok "el arranque se detiene si migrate falla"
fi
# Que de verdad corrió y falló: si Postgres no arrancara, migrate tampoco, y no probaría nada.
migrate_exit="$("${compose[@]}" ps -a migrate --format '{{.ExitCode}}')"
[ "$migrate_exit" = "1" ] && ok "migrate corrió y salió con 1" \
  || fail "migrate no salió con 1 ($migrate_exit)"
for service in web worker; do
  id="$("${compose[@]}" ps -a -q "$service")"
  started="$([ -n "$id" ] && docker inspect -f '{{.State.StartedAt}}' "$id" || echo nunca)"
  case "$started" in
    nunca | 0001-01-01T00:00:00Z) ok "$service no llegó a arrancar" ;;
    *) fail "$service arrancó con la migración fallida ($started)" ;;
  esac
done
"${compose[@]}" down -v --remove-orphans >/dev/null 2>&1

echo "== arranque completo"
if "${compose[@]}" up -d --wait --wait-timeout 180 >/dev/null; then
  ok "web y worker sanos"
else
  fail "el arranque no quedó sano"
  "${compose[@]}" logs --no-color --tail 40 >&2 || true
fi
migrate_exit="$("${compose[@]}" ps -a migrate --format '{{.ExitCode}}')"
[ "$migrate_exit" = "0" ] && ok "migrate terminó con 0" || fail "migrate terminó con $migrate_exit"
health="$(curl -sS -w ' %{http_code}' "http://127.0.0.1:${web_port}/api/health" || true)"
[ "$health" = '{"status":"ok","db":"ok","worker":"ok"} 200' ] && ok "/api/health: $health" \
  || fail "/api/health: $health"
page="$(curl -sS "http://127.0.0.1:${web_port}/entrar" || true)"
css="$(grep -oE '/_next/static/[^"]+\.css' <<<"$page" | head -1 || true)"
if [ -z "$css" ]; then
  fail "la página /entrar no enlaza CSS"
else
  status="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${web_port}${css}")"
  [ "$status" = "200" ] && ok "CSS servido desde la imagen ($css)" || fail "CSS $css: $status"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures comprobaciones fallaron" >&2
  exit 1
fi
echo "todas las comprobaciones pasan"
