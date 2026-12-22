#!/bin/sh
# Copia diaria de los adjuntos (README, Copias de seguridad): la tarea programada de Coolify la
# ejecuta en el servicio `worker`, que monta los adjuntos y el volumen `backups`. Deja
# attachments-<fecha UTC>.tar.gz y borra las de más de 7 días. Se restaura con scripts/restore.sh.
set -eu

src="${ATTACHMENTS_DIR:-/data/attachments}"
dest="${BACKUP_DIR:-/backups}"
started="$(date -u +%Y%m%dT%H%M%SZ)"
part="$dest/.attachments-$started.tar.gz.part"

# Primero la retención: sin espacio para una copia más, las viejas no deben impedir la nueva.
find "$dest" -maxdepth 1 -name 'attachments-*.tar.gz' -mtime +6 -delete
# A un nombre temporal: una copia cortada a medias nunca parece completa.
trap 'rm -f "$part"' EXIT
# Con subidas en curso, GNU tar sale con 1 si algo cambió mientras lo leía: se repite, y solo se
# publica una lectura sin cambios. Con 2 (error grave) se para.
attempt=1
until tar -czf "$part" -C "$src" .; do
  status=$?
  if [ "$status" -ne 1 ] || [ "$attempt" -ge 3 ]; then
    echo "la copia de adjuntos falló (tar salió con $status)" >&2
    exit 1
  fi
  attempt=$((attempt + 1))
  sleep 5
done
final="attachments-$started-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
mv "$part" "$dest/$final"
trap - EXIT
echo "copia de adjuntos: $final"
