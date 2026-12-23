#!/usr/bin/env bash
# ops.restore-roundtrip (TESTING-ADVERSARIAL §5; README, «Copias de seguridad»). Corre en el equipo o
# en CI, con Docker (como check-images.sh): una instalación de prueba con el Postgres de producción,
# la imagen real del worker (migraciones y copia de adjuntos) y dos contenedores que hacen
# de web y worker.
#   - La copia de adjuntos (la de la tarea programada de Coolify) deja un .tar.gz y borra las de
#     más de 7 días.
#   - Con la base y los adjuntos cambiados después de la copia (filas, una tabla y un esquema nuevos,
#     archivos borrados, cambiados y añadidos), restore.sh deja base y adjuntos idénticos a la copia.
#   - Lo mismo tras perderlo todo (base recreada vacía, volumen vacío).
#   - Web y worker se paran durante la restauración y vuelven a arrancar.
#   - Las sesiones y códigos de verificación de la copia no vuelven: una sesión revocada después de
#     la copia no se reactiva.
#   - Las migraciones usan la imagen del worker desplegado por su ID, aunque su etiqueta ya apunte
#     a otra imagen.
#   - Con una copia de base cortada a medias o ilegible, o unos adjuntos que no se pueden extraer,
#     no cambia nada.
#   - Una copia anterior a la última migración vuelve con el esquema de la versión desplegada.
#   - Se rechaza antes de tocar nada: un volumen de adjuntos que web y worker no montan, web y
#     worker con bases distintas, una URL que psql y node-postgres leen como bases distintas
#     (`?dbname=`), una URL con la contraseña como parámetro, dos copias que no
#     forman pareja y una segunda restauración a la vez.
#   - La contraseña de la base (con caracteres que van codificados en la URL) no aparece en los
#     argumentos de ninguna orden de Docker.
# Uso: scripts/restore.test.sh   (desde la raíz del repo)
set -euo pipefail

# La imagen (foco-restore-worker) es común: dos ejecuciones en el mismo Docker van una tras otra.
exec 9>"${TMPDIR:-/tmp}/foco-restore-test.lock"
flock 9
id="foco-restore-$$"
image="foco-restore-worker"
deployed="foco-restore-worker:desplegada"
pg_image="postgres:19"
net="$id" pg="$id-pg" web="$id-web" worker="$id-worker" att="$id-attachments"
# Privado: el docker intermediario y su registro. Solo las copias admiten a todos (el worker las
# escribe como uid 1000 y postgres como root).
dir="$(mktemp -d)"
backups="$dir/backups"
mkdir "$backups"
chmod 777 "$backups"
lock="/tmp/foco-restore-$id-attachments.lock"
password='fo%co@:/x'
url="postgres://foco:fo%25co%40%3A%2Fx@postgres:5432/foco"
docker_log="$dir/docker-args.log"
failures=0
fail() {
  echo "FALLA: $*" >&2
  failures=$((failures + 1))
}
ok() { echo "ok: $*"; }

cleanup() {
  docker rm -f "$pg" "$web" "$worker" "$id-otra-web" "$id-pw-web" "$id-pw-worker" "$id-dbname-web" \
    "$id-dbname-worker" >/dev/null 2>&1 || true
  rm -f "$lock"
  docker rmi "$deployed" >/dev/null 2>&1 || true
  docker volume rm "$att" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  # Las copias de postgres son de root: se borran desde un contenedor.
  docker run --rm -v "$backups:/d" "$pg_image" sh -c 'rm -rf /d/*' >/dev/null 2>&1 || true
  rm -rf "$dir"
}
trap cleanup EXIT

psql_() { docker exec -i "$pg" psql -v ON_ERROR_STOP=1 -q -U foco -d "${DB:-foco}" "$@"; }
in_worker() { docker run --rm --network "$net" -e DATABASE_URL="$url" "$@"; }
# La base tal como la ve pg_dump (sin las líneas \restrict, que cambian en cada volcado) y los
# adjuntos con ruta, dueño, permisos, tamaño y contenido.
snapshot() {
  docker run --rm --network "$net" "$pg_image" pg_dump --no-owner --dbname="$url" |
    grep -v '^\\\(un\)\?restrict '
  docker run --rm -v "$att:/a:ro" "$pg_image" sh -c \
    'cd /a && find . -printf "%p %U:%G %m %s\n" | sort && find . -type f -print0 | sort -z | xargs -0r sha256sum'
}
# Estado de los contenedores que usa la restauración (WEB y WORKER cambian los de por defecto).
started() {
  docker inspect -f '{{.State.Running}} {{.State.StartedAt}}' "${WEB:-$web}" "${WORKER:-$worker}" |
    tr '\n' ' '
}
# Un `docker` que anota sus argumentos antes de llamar al de verdad.
shim="$dir/bin"
mkdir "$shim"
real_docker="$(command -v docker)"
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >> "%s"\nexec "%s" "$@"\n' "$docker_log" "$real_docker" \
  >"$shim/docker"
chmod +x "$shim/docker"
# ¿Igual que $1? (por defecto, lo esperado). Si no, enseña la diferencia.
same() {
  local want="${1:-$expected}" now
  now="$(snapshot)"
  [ "$now" = "$want" ] && return 0
  diff <(echo "$want") <(echo "$now") | head -20 >&2
  return 1
}
restore() {
  PATH="$shim:$PATH" FOCO_NETWORK="$net" FOCO_ATTACHMENTS_VOLUME="${VOLUME:-$att}" \
    FOCO_WEB="${WEB:-$web}" FOCO_WORKER="${WORKER:-$worker}" \
    FOCO_PG_IMAGE="$pg_image" scripts/restore.sh "$@"
}

echo "== construir la imagen del worker"
docker build --quiet -f docker/worker.Dockerfile -t "$image" . >/dev/null

echo "== instalación de prueba"
docker network create "$net" >/dev/null
docker volume create "$att" >/dev/null
docker run -d --name "$pg" --network "$net" --network-alias postgres -e POSTGRES_USER=foco \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=foco "$pg_image" >/dev/null
for _ in $(seq 60); do
  docker exec "$pg" psql -h 127.0.0.1 -U foco -d foco -c 'select 1' >/dev/null 2>&1 && break
  sleep 1
done
# La copia será de un esquema fijo, anterior a la migración 0009: después se aplican las demás,
# como un despliegue posterior a la copia.
cut="$dir/drizzle-0008"
docker run --rm -v "$dir:/out" --user "$(id -u)" "$image" bun -e '
  const fs = require("node:fs");
  fs.cpSync("packages/core/drizzle", "/out/drizzle-0008", { recursive: true });
  const path = "/out/drizzle-0008/meta/_journal.json";
  const journal = JSON.parse(fs.readFileSync(path, "utf8"));
  journal.entries = journal.entries.filter((entry) => entry.idx <= 8);
  fs.writeFileSync(path, JSON.stringify(journal));'
in_worker -v "$cut:/app/packages/core/drizzle:ro" "$image" \
  bun --no-env-file packages/core/src/db/migrate.ts >/dev/null
# Con SQL y no con la semilla: esa escribe en el esquema de hoy, no en el de la copia.
psql_ <<'SQL'
BEGIN;
INSERT INTO "user" (name, email, handle) VALUES ('Demo', 'demo@foco.localhost', 'demo');
INSERT INTO organization (name, slug, key) VALUES ('Foco', 'foco', 'FOC');
INSERT INTO member (organization_id, user_id, role)
  SELECT o.id, u.id, 'owner' FROM organization o, "user" u;
INSERT INTO events (workspace_id, type, actor_id, actor_client, payload)
  SELECT o.id, 'workspace.created', u.id, 'web', '{"key":"FOC","name":"Foco"}'
  FROM organization o, "user" u;
COMMIT;
SQL
# Adjuntos del worker (uid 1000), con subcarpetas, espacios y binarios.
docker run --rm -v "$att:/data/attachments" "$image" sh -c '
  cd /data/attachments && mkdir -p ws-1/task-1 ws-2
  printf "informe\n" > "ws-1/task-1/informe final.txt"
  head -c 300000 /dev/urandom > ws-1/foto.bin
  head -c 5000 /dev/urandom > ws-2/plano.pdf && chmod 600 ws-2/plano.pdf'
# Hacen de web y worker: montan los adjuntos; el worker lleva la imagen real (la de migrate).
stand_in() { # nombre imagen DATABASE_URL
  docker run -d --name "$1" --network "$net" -v "$att:/data/attachments" -e DATABASE_URL="$3" \
    "$2" sleep infinity >/dev/null
}
stand_in "$web" "$pg_image" "$url"
# El worker desplegado; después su etiqueta pasa a otra imagen (un despliegue posterior fallido).
docker tag "$image" "$deployed"
stand_in "$worker" "$deployed" "$url"
docker tag "$pg_image" "$deployed"
# Una sesión y un código de verificación en la copia.
psql_ <<'SQL'
INSERT INTO session (token, expires_at, user_id)
  SELECT 'sesion-de-la-copia', now() + interval '7 days', id FROM "user" LIMIT 1;
INSERT INTO verification (identifier, value, expires_at)
  VALUES ('reset-de-la-copia', 'x', now() + interval '1 hour');
SQL

echo "== copias (como Coolify)"
docker run --rm --network "$net" -v "$backups:/backups" "$pg_image" \
  pg_dump --format=custom --dbname="$url" --file=/backups/db.dmp
# Retención: una copia de hace 8 días se borra; una de hace 3, no.
docker run --rm -v "$backups:/backups" "$image" sh -c '
  : > /backups/attachments-viejo.tar.gz && touch -d "8 days ago" /backups/attachments-viejo.tar.gz
  : > /backups/attachments-reciente.tar.gz && touch -d "3 days ago" /backups/attachments-reciente.tar.gz'
docker run --rm -v "$att:/data/attachments" -v "$backups:/backups" "$image" \
  apps/worker/scripts/backup-attachments.sh >/dev/null
archive="$(find "$backups" -name 'attachments-2*.tar.gz' | head -1)"
[ -n "$archive" ] && ok "copia de adjuntos creada" || fail "no hay copia de adjuntos"
[ ! -e "$backups/attachments-viejo.tar.gz" ] && ok "la copia de hace 8 días se borra" ||
  fail "la copia de hace 8 días sigue"
[ -e "$backups/attachments-reciente.tar.gz" ] && ok "la de hace 3 días se queda" ||
  fail "se borró la copia de hace 3 días"
[ -z "$(find "$backups" -name '.attachments-*')" ] && ok "sin copias a medias" || fail "quedó un .part"
docker run --rm -v "$backups:/backups" "$pg_image" pg_restore --data-only --file=- /backups/db.dmp |
  grep -q 'sesion-de-la-copia' || fail "la copia no tiene la sesión"
# El despliegue posterior a la copia: lo esperado tras restaurar es la copia más esta migración y
# sin sesiones ni códigos de verificación (se revoca después de la copia: la base ya no los tiene).
in_worker "$image" bun --no-env-file packages/core/src/db/migrate.ts >/dev/null
psql_ -c 'DELETE FROM session' -c 'DELETE FROM verification'
expected="$(snapshot)"
grep -q 'demo@foco.localhost' <<<"$expected" || fail "la instantánea no contiene los datos de la copia"
grep -q 'pomodoro_pauses_no_overlap' <<<"$expected" || fail "la instantánea no tiene la última migración"

echo "== copia ilegible o cortada: nada cambia"
before="$(started)"
echo "no es una copia" >"$backups/roto.dmp"
if restore "$backups/roto.dmp" "$archive" >/dev/null 2>&1; then fail "acepta una copia ilegible"; fi
# La peor copia cortada: su índice se lee entero (pasa la comprobación previa) y pg_restore emite
# sentencias completas hasta el final de un bloque de datos antes de fallar. Se busca quitando bytes
# del final; restaurada sin cuidado, dejaría la base sin índices, restricciones ni triggers.
docker run --rm -v "$backups:/backups" "$pg_image" sh -c '
  size=$(stat -c %s /backups/db.dmp); n=$((size - 1))
  while [ "$n" -gt $((size / 2)) ]; do
    head -c "$n" /backups/db.dmp > /backups/cortado.dmp
    if pg_restore --list /backups/cortado.dmp >/dev/null 2>&1 &&
      ! pg_restore --file=/tmp/out.sql /backups/cortado.dmp 2>/dev/null &&
      [ "$(grep -v "^$" /tmp/out.sql | tail -1)" = "\." ]; then
      touch -r /backups/db.dmp /backups/cortado.dmp   # la fecha de la copia original
      exit 0
    fi
    n=$((n - 1))
  done
  exit 1' || fail "no se encontró un corte al final de un bloque de datos"
if restore "$backups/cortado.dmp" "$archive" >/dev/null 2>&1; then fail "acepta una copia cortada"; fi
# La copia cortada pasa la comprobación previa y para web y worker: quedan parados (el script lo
# avisa) y aquí se arrancan a mano.
[ "$(started | grep -c true)" = 0 ] || fail "con la copia cortada, web o worker siguen arriba"
docker start "$web" "$worker" >/dev/null
same && ok "con copias rotas la base y los adjuntos no cambian" ||
  fail "una copia rota cambió la base o los adjuntos"
[ "$(started | grep -c false)" = 0 ] || fail "web o worker no están arriba"
before="$(started)"
if restore "$backups/roto.dmp" "$archive" >/dev/null 2>&1; then :; fi
[ "$(started)" = "$before" ] && ok "una copia ilegible no para web ni worker" ||
  fail "una copia ilegible paró web o worker"
if restore "$backups/db.dmp" >/dev/null 2>&1; then fail "acepta un solo argumento"; fi
if VOLUME="$att-mal-escrito" restore "$backups/db.dmp" "$archive" >/dev/null 2>&1; then
  fail "acepta un volumen que web y worker no montan"
fi
[ "$(started)" = "$before" ] && ! docker volume inspect "$att-mal-escrito" >/dev/null 2>&1 &&
  ok "un volumen que no montan se rechaza sin parar nada ni crearlo" ||
  fail "un volumen equivocado paró web o worker o creó el volumen"

refused() { # descripción, y el resto de argumentos van a restore
  local what="$1"
  shift
  before="$(started)"
  if "$@" >/dev/null 2>&1; then fail "acepta $what"; fi
  [ "$(started)" = "$before" ] && [ "$(snapshot)" = "$expected" ] &&
    ok "rechaza $what sin parar ni cambiar nada" || fail "con $what se paró o cambió algo"
}
stand_in "$id-otra-web" "$pg_image" "${url%/foco}/otra"
WEB="$id-otra-web" refused "web y worker con bases distintas" restore "$backups/db.dmp" "$archive"
stand_in "$id-pw-web" "$pg_image" "postgres://foco@postgres:5432/foco?password=x"
stand_in "$id-pw-worker" "$image" "postgres://foco@postgres:5432/foco?password=x"
WEB="$id-pw-web" WORKER="$id-pw-worker" refused "una URL con la contraseña como parámetro" \
  restore "$backups/db.dmp" "$archive"
docker rm -f "$id-pw-web" "$id-pw-worker" >/dev/null
# Con la contraseña también antes de @: los dos clientes conectan y solo el filtro lo rechaza.
encoded_url="$url?pass%77ord=fo%25co%40%3A%2Fx"
stand_in "$id-pw-web" "$pg_image" "$encoded_url"
stand_in "$id-pw-worker" "$image" "$encoded_url"
WEB="$id-pw-web" WORKER="$id-pw-worker" refused "una contraseña como parámetro con el nombre codificado" \
  restore "$backups/db.dmp" "$archive"
# psql usaría la base `otra` (?dbname=); node-postgres, la del camino (`foco`).
DB=postgres psql_ -c 'CREATE DATABASE otra OWNER foco'
stand_in "$id-dbname-web" "$pg_image" "$url?dbname=otra"
stand_in "$id-dbname-worker" "$image" "$url?dbname=otra"
WEB="$id-dbname-web" WORKER="$id-dbname-worker" refused "una URL que psql lee como otra base" \
  restore "$backups/db.dmp" "$archive"
# Pareja: los adjuntos de antes de la copia de base, o de más de 24 h después.
stamp_at() { date -u -d "@$1" +%Y%m%dT%H%M%SZ; }
dumped_at="$(docker run --rm -v "$backups:/backups" "$pg_image" pg_restore --list /backups/db.dmp |
  sed -n 's/^; *Archive created at //p' | xargs -I{} date -u -d {} +%s)"
pair() { # carpeta, inicio y fin en segundos desde la copia de base
  mkdir -p "$backups/$1"
  cp "$archive" \
    "$backups/$1/attachments-$(stamp_at $((dumped_at + $2)))-$(stamp_at $((dumped_at + $3))).tar.gz"
}
pair antes -3600 -3500
# Una copia de base que terminó 10 min después de empezar; adjuntos que empiezan a los 5.
cp -p "$backups/db.dmp" "$backups/lenta.dmp"
touch -d "@$((dumped_at + 600))" "$backups/lenta.dmp"
pair durante 300 400
pair tarde 90000 90060
pair larga 3600 86400
refused "adjuntos que empiezan antes de la base" restore "$backups/db.dmp" "$backups"/antes/*.tar.gz
refused "adjuntos que empiezan antes de que termine la base" \
  restore "$backups/lenta.dmp" "$backups"/durante/*.tar.gz
refused "adjuntos de más de 24 h después" restore "$backups/db.dmp" "$backups"/tarde/*.tar.gz
refused "adjuntos que terminan 24 h después" restore "$backups/db.dmp" "$backups"/larga/*.tar.gz
exec 8>"$lock"
flock 8
refused "una restauración a la vez que otra" restore "$backups/db.dmp" "$archive"
exec 8>&-

# Adjuntos que se listan bien pero no se extraen (un archivo y luego una carpeta con su nombre),
# como un volumen lleno: ni la base ni los adjuntos cambian.
mkdir -p "$backups/malo"
chmod 777 "$backups/malo"
docker run --rm -v "$backups:/backups" -e NAME="attachments-$(stamp_at $((dumped_at + 60)))-$(stamp_at $((dumped_at + 61))).tar.gz" \
  "$pg_image" sh -c '
  mkdir -p /tmp/a /tmp/b/x && echo uno > /tmp/a/x && echo dos > /tmp/b/x/y
  tar -cf /tmp/malo.tar -C /tmp/a ./x && tar -rf /tmp/malo.tar -C /tmp/b ./x/y
  gzip -c /tmp/malo.tar > "/backups/malo/$NAME"'
psql_ -c "UPDATE \"user\" SET name = 'Antes de restaurar'"
changed="$(snapshot)"
if restore "$backups/db.dmp" "$backups"/malo/*.tar.gz >/dev/null 2>&1; then
  fail "acepta unos adjuntos que no se extraen"
fi
docker start "$web" "$worker" >/dev/null
same "$changed" && ok "si los adjuntos no se extraen, nada cambia" ||
  fail "unos adjuntos que no se extraen cambiaron la base o los adjuntos"

echo "== cambios después de la copia"
psql_ <<'SQL'
UPDATE "user" SET name = 'Cambiado';
INSERT INTO "user" (name, email, handle) VALUES ('Nueva', 'nueva@foco.test', 'nueva');
CREATE TABLE added_later (id int);
CREATE SCHEMA extra;
CREATE TABLE extra.t (id int);
SQL
docker run --rm -v "$att:/data/attachments" "$image" sh -c '
  cd /data/attachments && rm ws-1/foto.bin && echo cambiado > ws-2/plano.pdf && echo nuevo > nuevo.txt'
[ "$(snapshot)" != "$expected" ] || fail "los cambios no se ven en la instantánea"
before="$(started)"
restore "$backups/db.dmp" "$archive" >/dev/null || fail "restore.sh falló"
same && ok "tras cambios, base y adjuntos idénticos a la copia" ||
  fail "tras cambios, base o adjuntos distintos de la copia"
after="$(started)"
[ "$(grep -c false <<<"$after")" = 0 ] && [ "$after" != "$before" ] &&
  ok "web y worker se pararon y vuelven a estar arriba" || fail "web y worker: $before -> $after"

echo "== pérdida total"
DB=postgres psql_ -c 'DROP DATABASE foco WITH (FORCE)' -c 'CREATE DATABASE foco OWNER foco'
docker run --rm -v "$att:/data/attachments" "$image" sh -c 'rm -rf /data/attachments/*'
restore "$backups/db.dmp" "$archive" >/dev/null || fail "restore.sh falló tras la pérdida total"
same && ok "tras perderlo todo, base y adjuntos idénticos a la copia" ||
  fail "tras perderlo todo, base o adjuntos distintos de la copia"

echo "== la contraseña"
encoded="${url#*foco:}"
encoded="${encoded%%@*}"
[ -s "$docker_log" ] || fail "no se anotaron las órdenes de docker"
if grep -qF -e "$password" -e "$encoded" "$docker_log"; then
  fail "la contraseña aparece en los argumentos de docker"
else
  ok "la contraseña no aparece en los argumentos de docker"
fi

if [ "$failures" -gt 0 ]; then
  echo "ops.restore-roundtrip: $failures fallo(s)" >&2
  exit 1
fi
echo "ops.restore-roundtrip: todo bien"
