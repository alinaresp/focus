#!/usr/bin/env bash
# infra.dev-container-non-root: el contenedor dev trabaja como uid 1000 y nada en el repo queda de root.
# Uso (dentro del contenedor dev): bash scripts/check-dev-container.sh
set -euo pipefail

root="${1:-/workspace}"
fail=0

uid="$(id -u)"
if [ "$uid" != "1000" ]; then
  echo "FALLO: el proceso corre con uid $uid; se espera 1000 (node)." >&2
  fail=1
fi

probe="$(mktemp -p "$root" .probe-XXXXXX)"
owner="$(stat -c %u "$probe")"
rm -f "$probe"
if [ "$owner" != "1000" ]; then
  echo "FALLO: un archivo creado en $root queda con dueño $owner; se espera 1000." >&2
  fail=1
fi

# node_modules se recorre entero: un paquete de root dentro impediría que bun install lo actualice.
# .spikes/ (desechable e ignorado por git) solo se comprueba en su propia carpeta.
# A un archivo y no a una tubería con head: si head la cerrara antes, pipefail cortaría el script sin diagnóstico.
found="$(mktemp)"
find "$root" -path "$root/.spikes" \( -uid 0 -print -o -true \) -prune -o -uid 0 -print > "$found"
root_owned="$(head -n 20 "$found")"; rm -f "$found"
if [ -n "$root_owned" ]; then
  echo "FALLO: archivos del repo con dueño root:" >&2
  echo "$root_owned" >&2
  fail=1
fi

if [ "$fail" -ne 0 ]; then exit 1; fi
echo "ok: contenedor dev sin root (uid 1000) y repo sin archivos de root"
