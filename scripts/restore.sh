#!/usr/bin/env bash
# Restaura una copia de la base y otra de los adjuntos (README, Copias de seguridad;
# ops.restore-roundtrip). Corre en el servidor, con Docker:
#
#   scripts/restore.sh <copia-de-base.dmp> <copia-de-adjuntos.tar.gz>
#
# Variables (README):
#   FOCO_NETWORK             red de Docker donde se alcanza Postgres (la de web y worker)
#   FOCO_ATTACHMENTS_VOLUME  volumen de los adjuntos (el que montan web y worker)
#   FOCO_WEB, FOCO_WORKER    contenedores de web y worker
#   FOCO_PG_IMAGE            imagen con pg_restore, de la versión del servidor (postgres:19)
# La base no es una variable: es la DATABASE_URL de web y worker.
#
# La base es la de DATABASE_URL de web y worker (deben coincidir): no se escribe a mano, para no
# restaurar en otra. Las dos copias deben formar pareja (TRD D41): la de adjuntos, del día
# siguiente a la de base como mucho y no anterior a ella.
#
# Antes de parar nada comprueba las dos copias y que web y worker montan ese volumen. Después
# para web y worker, extrae los adjuntos aparte, deja la base como en la copia (de Coolify,
# `pg_dump --format=custom`) en una sola transacción, sustituye los adjuntos, aplica las
# migraciones de la versión desplegada (con la imagen del worker, que es la de `migrate`) y
# vuelve a arrancarlos. Si algo falla con ellos parados, quedan parados para revisarlo.
set -euo pipefail

usage() { echo "uso: scripts/restore.sh <copia-de-base.dmp> <copia-de-adjuntos.tar.gz>" >&2; exit 2; }
[ "$#" -eq 2 ] || usage
db_dump="$(realpath -e -- "$1")" || { echo "FALLO: no existe $1" >&2; exit 1; }
archive="$(realpath -e -- "$2")" || { echo "FALLO: no existe $2" >&2; exit 1; }
: "${FOCO_NETWORK:?falta FOCO_NETWORK}"
: "${FOCO_ATTACHMENTS_VOLUME:?falta FOCO_ATTACHMENTS_VOLUME}"
: "${FOCO_WEB:?falta FOCO_WEB}" "${FOCO_WORKER:?falta FOCO_WORKER}"
image="${FOCO_PG_IMAGE:-postgres:19}"
containers=("$FOCO_WEB" "$FOCO_WORKER")

fail() { echo "FALLO: $*" >&2; exit 1; }

# Una restauración a la vez por volumen: dos a la vez mezclarían copias.
exec 9>"/tmp/foco-restore-${FOCO_ATTACHMENTS_VOLUME//[^A-Za-z0-9_.-]/_}.lock"
flock -n 9 || fail "ya hay una restauración en curso sobre $FOCO_ATTACHMENTS_VOLUME"

env_of() {
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n "s/^$2=//p"
}
for container in "${containers[@]}"; do
  docker inspect "$container" >/dev/null 2>&1 || fail "no existe el contenedor $container"
done
FOCO_DB_URL="$(env_of "$FOCO_WORKER" DATABASE_URL)"
[ -n "$FOCO_DB_URL" ] || fail "$FOCO_WORKER no tiene DATABASE_URL"
[ "$(env_of "$FOCO_WEB" DATABASE_URL)" = "$FOCO_DB_URL" ] ||
  fail "$FOCO_WEB y $FOCO_WORKER no usan la misma DATABASE_URL"

# La contraseña no va en ninguna línea de órdenes (se vería en la lista de procesos): las
# herramientas de Postgres reciben la URL sin ella y la contraseña en PGPASSWORD; migrate, la URL
# entera en DATABASE_URL. Ambas viajan a Docker como variables de entorno, no como argumentos.
# libpq decodifica los nombres de los parámetros: se miran ya decodificados.
query_part=""
if [[ "$FOCO_DB_URL" == *\?* ]]; then
  encoded_query="${FOCO_DB_URL#*\?}"
  encoded_query="${encoded_query//\\/\\\\}"
  query_part="&$(printf '%b' "${encoded_query//%/\\x}")"
fi
case "$query_part" in
  *\&password=* | *\&sslpassword=*)
    fail "DATABASE_URL lleva la contraseña como parámetro: ponla antes de @ (usuario:contraseña@host)" ;;
esac
rest="${FOCO_DB_URL#*://}"
userinfo="${rest%%@*}"
PGPASSWORD=""
DB_URL="$FOCO_DB_URL"
if [ "$userinfo" != "$rest" ] && [[ "$userinfo" == *:* ]]; then
  encoded="${userinfo#*:}"
  PGPASSWORD="$(printf '%b' "${encoded//%/\\x}")"
  DB_URL="${FOCO_DB_URL%%://*}://${userinfo%%:*}@${rest#*@}"
fi
DATABASE_URL="$FOCO_DB_URL"
TARGET_QUERY=""
export PGPASSWORD DB_URL DATABASE_URL TARGET_QUERY

wipe="$(mktemp)"
revoke=""
stopped=0
staged=0
on_exit() {
  local status=$?
  # Lo extraído aparte no se queda en el volumen si la restauración no llega a sustituirlo.
  if [ "$staged" -eq 1 ]; then pg rm -rf /data/attachments/.restore-new || true; fi
  rm -f "$wipe" "$revoke"
  if [ "$status" -ne 0 ] && [ "$stopped" -eq 1 ]; then
    echo "FALLO: la restauración no terminó; ${containers[*]} quedan parados. Revisa y repite." >&2
  fi
}
trap on_exit EXIT
cat >"$wipe" <<'SQL'
BEGIN;
SET client_min_messages = warning;
DO $$
DECLARE s name;
BEGIN
  FOR s IN SELECT nspname FROM pg_namespace
    WHERE nspname <> 'information_schema' AND nspname NOT LIKE 'pg\_%'
  LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', s);
  END LOOP;
END
$$;
-- public, como lo deja initdb.
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
COMMENT ON SCHEMA public IS 'standard public schema';
SQL
revoke="$(mktemp)"
# Lo que da acceso y pudo revocarse después de la copia (F2-T06 añade aquí los tokens personales).
cat >"$revoke" <<'SQL'
DELETE FROM public.session;
DELETE FROM public.verification;
SQL
chmod 644 "$wipe" "$revoke"

# Las copias se montan de solo lectura.
pg() {
  docker run --rm --network "$FOCO_NETWORK" -e PGPASSWORD -e DB_URL -e TARGET_QUERY \
    -v "$wipe:/restore/wipe.sql:ro" -v "$revoke:/restore/revoke.sql:ro" \
    -v "$db_dump:/restore/db.dmp:ro" -v "$archive:/restore/attachments.tar.gz:ro" \
    -v "$FOCO_ATTACHMENTS_VOLUME:/data/attachments" "$image" "$@"
}

echo "== comprobando las copias y los contenedores"
for container in "${containers[@]}"; do
  mounted="$(docker inspect -f \
    '{{range .Mounts}}{{if eq .Destination "/data/attachments"}}{{.Name}}{{end}}{{end}}' \
    "$container")"
  # Un nombre mal escrito crearía un volumen nuevo y vacío: se restauraría en él sin que web ni
  # worker lo vieran.
  if [ "$mounted" != "$FOCO_ATTACHMENTS_VOLUME" ]; then
    echo "FALLO: $container no monta $FOCO_ATTACHMENTS_VOLUME en /data/attachments (monta '${mounted}')" >&2
    exit 1
  fi
done
# El ID de la imagen, no su etiqueta: una etiqueta pudo moverse a otra versión sin cambiar el worker.
migrate_image="$(docker inspect -f '{{.Image}}' "$FOCO_WORKER")"
pg pg_restore --list /restore/db.dmp >/dev/null || { echo "FALLO: la copia de base no se puede leer" >&2; exit 1; }
pg tar -tzf /restore/attachments.tar.gz >/dev/null || { echo "FALLO: la copia de adjuntos no se puede leer" >&2; exit 1; }
# Pareja (TRD D41): los archivos se borran como pronto 24 h después de su fila, así que una copia
# de adjuntos que empieza después de la de base y termina en las 24 h siguientes tiene todo lo que
# esta referencia. El nombre lleva el inicio y el fin (backup-attachments.sh).
# La copia de base empieza en «Archive created at» y termina cuando se escribió el archivo (su
# fecha de modificación: cópialo con `cp -p`; sin ella, la comprobación solo se vuelve más estricta).
dumped="$(pg pg_restore --list /restore/db.dmp | sed -n 's/^; *Archive created at //p')"
dumped_at="$(date -u -d "$dumped" +%s)" || fail "no se sabe cuándo se hizo la copia de base"
dump_done_at="$(stat -c %Y "$db_dump")"
utc() { sed 's/^\(....\)\(..\)\(..\)T\(..\)\(..\)\(..\)Z$/\1-\2-\3 \4:\5:\6 UTC/' <<<"$1"; }
name="$(basename "$archive")"
[[ "$name" =~ ^attachments-([0-9]{8}T[0-9]{6}Z)-([0-9]{8}T[0-9]{6}Z)\.tar\.gz$ ]] ||
  fail "la copia de adjuntos no se llama attachments-<inicio UTC>-<fin UTC>.tar.gz"
started_at="$(date -u -d "$(utc "${BASH_REMATCH[1]}")" +%s)"
finished_at="$(date -u -d "$(utc "${BASH_REMATCH[2]}")" +%s)"
if [ "$started_at" -lt "$dump_done_at" ] || [ "$((finished_at - dumped_at))" -ge 86400 ]; then
  fail "las copias no forman pareja: base de $dumped (terminada $(date -u -d "@$dump_done_at" '+%F %T UTC')); adjuntos de ${BASH_REMATCH[1]} a ${BASH_REMATCH[2]} (deben empezar al terminar la base y acabar en menos de 24 h desde su inicio)"
fi

# Antes de borrar nada: psql (la restauración) y node-postgres (web, worker y migrate) deben llegar
# a la misma base, aunque lean la URL distinto.
TARGET_QUERY="$(docker run --rm "$migrate_image" bun --no-env-file packages/core/src/db/target-main.ts --query)"
app_target="$(docker run --rm --network "$FOCO_NETWORK" -e DATABASE_URL "$migrate_image" \
  bun --no-env-file packages/core/src/db/target-main.ts)" || fail "la aplicación no llega a su base"
psql_target="$(pg sh -c 'psql --no-psqlrc -At -F"|" --dbname="$DB_URL" -c "$TARGET_QUERY"')" ||
  fail "psql no llega a la base"
[ "$app_target" = "$psql_target" ] ||
  fail "psql llega a otra base que la aplicación ($psql_target frente a $app_target)"

echo "== parando ${containers[*]}"
docker stop --time 30 "${containers[@]}" >/dev/null
stopped=1

echo "== extrayendo los adjuntos aparte"
# Antes de tocar la base: si no caben o la extracción falla, ni la base ni los adjuntos cambian.
# Con los dueños y permisos de la copia (uid del worker).
pg sh -c 'set -e; cd /data/attachments; rm -rf .restore-new; mkdir .restore-new
  tar -xzpf /restore/attachments.tar.gz --numeric-owner --same-owner -C .restore-new' || {
  staged=1
  echo "FALLO: no se pudieron extraer los adjuntos; la base y los adjuntos no cambiaron" >&2
  exit 1
}
staged=1

echo "== restaurando la base"
# Una transacción: se borran todos los esquemas (también lo que se creó después de la copia, como
# tablas de una migración posterior) y se carga la copia. COMMIT solo llega si pg_restore leyó la
# copia entera: si se corta, psql termina con la transacción abierta y no cambia nada. Sin dueños
# ni permisos de la copia: el usuario de la URL pasa a ser el dueño, como al migrar. pipefail: el
# fallo de pg_restore es el del paso, aunque psql termine bien. Antes de confirmar se borran las
# sesiones y los códigos de verificación de la copia (revoke.sql): una sesión revocada después de
# la copia no vuelve a valer; todos entran de nuevo.
pg bash -o pipefail -c '{ cat /restore/wipe.sql && pg_restore --no-owner --no-acl --file=- /restore/db.dmp \
  && cat /restore/revoke.sql && echo "COMMIT;"; } | psql --quiet --no-psqlrc --set=ON_ERROR_STOP=1 --dbname="$DB_URL" >/dev/null'

echo "== sustituyendo los adjuntos"
# Dentro del mismo volumen: solo renombra, no necesita espacio.
pg sh -c 'set -e; cd /data/attachments
  find . -mindepth 1 -maxdepth 1 ! -name .restore-new -exec rm -rf {} +
  find .restore-new -mindepth 1 -maxdepth 1 -exec mv -t . {} +
  rmdir .restore-new'
staged=0

echo "== migraciones de la versión desplegada"
# Una copia anterior a un despliegue trae el esquema de entonces; web y worker solo arrancan sobre
# el suyo (TRD §13). Si migrate falla, se quedan parados.
migrate_log="$(docker run --rm --network "$FOCO_NETWORK" -e DATABASE_URL "$migrate_image" \
  bun --no-env-file packages/core/src/db/migrate.ts 2>&1)" || {
  echo "$migrate_log" >&2
  fail "las migraciones fallaron sobre la base restaurada"
}

echo "== arrancando ${containers[*]}"
if ! docker start "${containers[@]}" >/dev/null; then
  # Uno pudo arrancar y el otro no: se paran los dos, para que nadie escriba en la base restaurada
  # mientras se revisa.
  docker stop --time 30 "${containers[@]}" >/dev/null 2>&1 || true
  fail "no arrancaron web y worker; quedan parados"
fi
stopped=0
echo "ok: base y adjuntos restaurados"
