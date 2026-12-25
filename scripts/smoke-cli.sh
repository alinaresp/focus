#!/usr/bin/env bash
# El trabajo diario desde la terminal, sin navegador (criterio C3, PRD §19.1): entra con un token, crea
# una tarea, la mueve, le dedica un foco y sale. Lo ejecuta cli.e2e.ts en la CI con el binario compilado,
# y sirve igual para probar una instalación recién hecha: deja una tarea en la papelera.
#
#   FOCO_URL=https://… FOCO_TOKEN=… scripts/smoke-cli.sh <binario> <tablero> [columna]
#
# El token, con los scopes read, write y pomodoro. Solo necesita bash: nada del proyecto.
set -euo pipefail

binary="${1:?falta el binario}" board="${2:?falta el tablero}" column="${3:-Hecho}"
url="${FOCO_URL:?falta FOCO_URL}" token="${FOCO_TOKEN:?falta FOCO_TOKEN}"
# El token se guarda al entrar, como en el equipo de una persona, y no se vuelve a pasar.
unset FOCO_URL FOCO_TOKEN FOCO_WORKSPACE
home="$(mktemp -d)"
trap 'rm -rf "$home"' EXIT
export HOME="$home" XDG_CONFIG_HOME="$home"

die() {
  echo "FALLA: $*" >&2
  exit 1
}
# foco <argumentos>…: su salida, en `out`. Ninguna puede llevar el token.
out=""
foco() {
  local code=0
  out="$("$binary" --json "$@" 2>&1)" || code=$?
  case "$out" in *"$token"*) die "«foco $1 ${2:-}» enseña el token" ;; esac
  [ "$code" = 0 ] || die "«foco $1 ${2:-}» sale con $code: $out"
  echo "ok: foco $1 ${2:-}"
}
# Lo que la última salida dice en ese campo, en la primera línea que lo lleve.
field() { sed -n "s/^ *\"$1\": \"\(.*\)\",\{0,1\}\$/\1/p" <<<"$out" | head -n 1; }
says() { grep -qF -- "$1" <<<"$out" || die "se esperaba «$1» en: $out"; }

foco auth login --url "$url" <<<"$token"
# El CLI guarda la dirección sin lo que le sobra, como una barra al final.
saved="$(field url)"
[ -n "$saved" ] || die "entrar no dice en qué dirección: $out"
foco auth whoami
says "\"url\": \"$saved\""

title="Prueba de la terminal $$"
foco task create --title "$title" --board "$board"
key="$(field key)"
[ -n "$key" ] || die "crear una tarea no da su clave: $out"
foco task move "$key" --to "$column"
# Dónde ha quedado lo dice la tarea, leída otra vez.
foco task show "$key"
says "$title"
out="$(sed -n '/^ *"column": {/,/}/p' <<<"$out")"
says "\"name\": \"$column\""

foco pomodoro start --task "$key"
foco pomodoro status
says "\"key\": \"$key\""
says '"status": "running"'
foco pomodoro stop
foco pomodoro status
says '"session": null'

foco task trash "$key"
foco auth logout
if "$binary" --json auth whoami >/dev/null 2>&1; then die "sigue dentro después de salir"; fi
echo "todo pasa: $key creada, movida a «$column», con su foco, y en la papelera"
