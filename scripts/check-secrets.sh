#!/usr/bin/env bash
# repo.no-secrets-in-history: gitleaks detecta secretos plantados y el repo está limpio.
# Uso (dentro del contenedor dev): bash scripts/check-secrets.sh            el repo y su historial
#                                  bash scripts/check-secrets.sh <carpeta>  los artefactos de una release
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd -P)"   # ruta física, la misma que da realpath
config="$repo/.gitleaks.toml"
# Carpeta temporal fuera del clon: los fixtures llevan secretos sintéticos y, dentro, el análisis del
# árbol de trabajo los encontraría (pasa si TMPDIR apunta a una carpeta del repo).
# Su ruta absoluta: con un TMPDIR relativo, la que da mktemp deja de valer al cambiar de carpeta.
work="$(mktemp -d)"
work="$(cd "$work" && pwd -P)"
case "$work/" in
  "$repo"/*) rm -rf "$work"; work="$(TMPDIR=/tmp mktemp -d)"; work="$(cd "$work" && pwd -P)" ;;
esac
case "$work/" in
  "$repo"/*) echo "FALLO: no hay carpeta temporal fuera del repo" >&2; rm -rf "$work"; exit 1 ;;
esac
trap 'rm -rf "$work"' EXIT

# Deja en PARENT la carpeta padre de una ruta de git. Sin sustitución de comando ni dirname,
# que recortarían los saltos de línea finales de un nombre válido.
# Anuncia cada análisis para que un fallo diga en qué fase ocurrió.
phase() { echo "-- análisis: $1" >&2; }

set_parent() { case "$1" in */*) PARENT="${1%/*}" ;; *) PARENT=. ;; esac; }

# Historia original: los replace refs locales no deben ocultar commits que otro clon sí vería.
export GIT_NO_REPLACE_OBJECTS=1

# Nada puede silenciar este control: ni comentarios gitleaks:allow ni un .gitleaksignore.
mkdir -p "$work/no-ignore"
# --max-archive-depth: también dentro de archivos comprimidos (p. ej. grabaciones de terminal).
gl_opts=(--config "$config" --no-banner --redact --ignore-gitleaks-allow --gitleaks-ignore-path "$work/no-ignore"
  --max-archive-depth 3)

# Las reglas de serie excluyen rutas y extensiones (lockfiles, gitleaks.toml, .svg…). Por eso cada
# carpeta se analiza también con el mismo contenido bajo nombres neutros (1, 2, 3…): sin extensión, para
# que ninguna exclusión aplique, y con ella, para que los comprimidos se sigan abriendo.
scan() {
  local mode="$1" dir="$2" flat n=0
  shift 2
  gitleaks "$mode" "$dir" "$@" "${gl_opts[@]}" --exit-code 1
  [ "$mode" = "dir" ] || return 0
  flat="$(mktemp -d "$work/flat.XXXXXX")"; mkdir "$flat/bare" "$flat/ext"
  find "$dir" -type f -print0 > "$flat.list"   # a un archivo: un fallo de find corta el script
  while IFS= read -r -d '' f; do
    n=$((n + 1)); ext=""
    case "${f##*/}" in *.*) ext=".${f##*.}" ;; esac
    case "$ext" in *[!A-Za-z0-9.]*) ext="" ;; esac
    # Sin extensión: ninguna exclusión por ruta ni por extensión aplica. Con ella: los comprimidos se abren.
    ln -- "$f" "$flat/bare/$n" 2>/dev/null || cp -- "$f" "$flat/bare/$n"
    ln -- "$f" "$flat/ext/$n$ext" 2>/dev/null || cp -- "$f" "$flat/ext/$n$ext"
  done < "$flat.list"
  gitleaks dir "$flat/bare" "$@" "${gl_opts[@]}" --exit-code 1
  gitleaks dir "$flat/ext" "$@" "${gl_opts[@]}" --exit-code 1
  rm -rf "$flat" "$flat.list"
}

command -v gitleaks >/dev/null || { echo "FALLO: gitleaks no está instalado" >&2; exit 1; }

# Valores de prueba construidos en tiempo de ejecución para que el script no sea, él mismo, un hallazgo.
token="foco_pat_$(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' | head -c 43)"
# Valor fijo de entropía alta (un sorteo podía quedar por debajo del umbral de la regla), unido al ejecutar.
aws_id="AKIA""QX7Z2M5W""K3T6Y4PB"

# Cada fixture se analiza solo con la regla que debe detectarlo, para que otra regla no la tape.
# gitleaks sale con 42 si encuentra algo (--exit-code 42) y con 1 si falla, p. ej. si la regla no existe.
expect_leak() {
  local rule="$1" content="$2"
  local dir="$work/$rule" rc=0
  mkdir -p "$dir"
  printf '%s\n' "$content" > "$dir/leak.txt"
  gitleaks dir "$dir" "${gl_opts[@]}" --enable-rule "$rule" \
    --exit-code 42 >/dev/null 2>&1 || rc=$?
  case "$rc" in
    42) echo "ok: la regla $rule detecta su fixture" ;;
    0) echo "FALLO: la regla $rule no detecta su fixture" >&2; return 1 ;;
    *) echo "FALLO: gitleaks terminó con error $rc al probar $rule" >&2; return 1 ;;
  esac
}

# Un token suelto, como aparecería en una grabación de terminal, sin asignación alrededor.
expect_leak foco-personal-token "\$ foco auth login  ->  $token"
expect_leak aws-access-token "aws_access_key_id = $aws_id"

# Con una carpeta se analiza lo que se va a adjuntar a una release, y nada más.
if [ $# -gt 0 ]; then
  [ -d "$1" ] || { echo "FALLO: no existe la carpeta de artefactos $1" >&2; exit 1; }
  mkdir -p "$work/text"
  find "$1" -type f -print0 > "$work/artifacts"
  n=0
  # gitleaks se salta los ejecutables por su cabecera: de cada archivo se analiza además su texto.
  while IFS= read -r -d '' f; do
    n=$((n + 1))
    # La línea vacía del principio: un texto que empiece por «MZ» también se tomaría por ejecutable.
    { echo && LC_ALL=C tr -c '\11\12\40-\176' '\n' < "$f"; } > "$work/text/$n.txt" \
      || { echo "FALLO: no se puede leer el artefacto $f" >&2; exit 1; }
    # Y el que va en UTF-16, como en Windows: cada letra con un byte nulo detrás, que se quita.
    { echo && LC_ALL=C perl -0777 -pe 's/([\t\x20-\x7e])\0/$1/g' < "$f" | LC_ALL=C tr -c '\11\12\40-\176' '\n'; } \
      > "$work/text/$n-utf16.txt" || { echo "FALLO: no se puede leer el artefacto $f" >&2; exit 1; }
  done < "$work/artifacts"
  [ "$n" -gt 0 ] || { echo "FALLO: no hay artefactos en $1" >&2; exit 1; }
  phase "artefactos"
  scan dir "$1"
  phase "texto de los artefactos"
  scan dir "$work/text"
  echo "ok: sin secretos en los artefactos"
  exit 0
fi

# Se copia aparte solo lo que git ve, para que lo ignorado (.spikes/, node_modules/) no cuente
# y el config no necesite exclusiones, que también se aplicarían al historial.
# Cada lista va primero a un archivo: si git falla, el script se detiene en vez de analizar a medias.
git -C "$repo" ls-files -z --cached --others --exclude-standard > "$work/files"
git -C "$repo" ls-files -z --stage > "$work/staged"
# Los grafts antiguos (.git/info/grafts) reescriben la ascendencia y GIT_NO_REPLACE_OBJECTS no los anula.
if [ -s "$(git -C "$repo" rev-parse --path-format=absolute --git-path info/grafts)" ]; then
  echo "FALLO: el repo tiene grafts locales; el historial no es el original" >&2
  exit 1
fi
if [ "$(git -C "$repo" rev-parse --is-shallow-repository)" = "true" ]; then
  echo "FALLO: clon superficial; el historial no está completo (git fetch --unshallow)" >&2
  exit 1
fi
# Un fallo de git detiene el script (set -e en la asignación); solo una lista vacía omite el análisis.
any_commit="$(git -C "$repo" rev-list --all --max-count=1)"

# 1) Nombres de archivo, como texto, antes que nada: los análisis de contenido imprimen rutas
#    (--redact no las oculta), así que una ruta con un secreto debe pararse aquí.
mkdir -p "$work/paths"
tr '\0' '\n' < "$work/files" > "$work/paths/worktree.txt"
if [ -n "$any_commit" ]; then
  git -C "$repo" log --all -m --format= --name-only > "$work/paths/history.txt"   # -m: también merges
fi
# Objetos alcanzables desde cualquier ref (incluidos árboles y etiquetas sin commits), con su tipo.
git -C "$repo" rev-list --all --objects > "$work/objects"
cut -d' ' -f1 "$work/objects" | git -C "$repo" cat-file --batch-check='%(objecttype) %(objectname)' \
  > "$work/types"
# Cada entrada de cada árbol: rev-list da un solo nombre por objeto y dos rutas pueden compartir blob.
awk '$1 == "tree" { print $2 }' "$work/types" | while read -r t_sha; do
  git -C "$repo" ls-tree --name-only "$t_sha"
done > "$work/paths/objects.txt"
phase "nombres de archivo"
scan dir "$work/paths"

# 2) Metadatos que no forman parte de los diffs, antes que estos (gitleaks imprime el autor de cada
#    hallazgo en un diff, y --redact no lo oculta): commits (autor, committer, mensaje), etiquetas y nombres de refs.
mkdir -p "$work/messages"
if [ -n "$any_commit" ]; then
  # Cada objeto commit íntegro: autor, committer, mensaje y cabeceras como mergetag.
  awk '$1 == "commit" { print $2 }' "$work/types" \
    | git -C "$repo" cat-file --batch > "$work/messages/commits.txt"
fi
git -C "$repo" for-each-ref refs/tags --format='%(refname)%0a%(contents)' > "$work/messages/tags.txt"
git -C "$repo" for-each-ref --format='%(refname)' > "$work/messages/refs.txt"   # nombres de ramas y demás refs
# También las etiquetas anotadas que solo se alcanzan a través de otra etiqueta.
awk '$1 == "tag" { print $2 }' "$work/types" | while read -r g_sha; do
  git -C "$repo" cat-file tag "$g_sha"
done > "$work/messages/tag-objects.txt"
phase "mensajes"
scan dir "$work/messages"

# 3) Índice: los blobs preparados tal cual (sin filtros de checkout), que es lo que entrará en el commit.
index="$work/index"
mkdir -p "$index"
while IFS= read -r -d '' entry; do
  meta="${entry%%$'\t'*}"; path="${entry#*$'\t'}"
  read -r mode sha stage <<< "$meta"
  if [ "$stage" != "0" ]; then
    # Con conflictos, una ruta tiene varias versiones en el índice; no se puede afirmar nada.
    echo "FALLO: el índice tiene conflictos sin resolver; resuélvelos antes de comprobar" >&2
    exit 1
  fi
  [ "$mode" = "160000" ] && continue   # submódulo: no es un blob
  set_parent "$path"
  mkdir -p "$index/$PARENT"
  git -C "$repo" cat-file blob "$sha" > "$index/$path"
done < "$work/staged"
phase "índice"
scan dir "$index"
rm -rf "$index"   # la copia ya no hace falta: libera espacio

# 4) Árbol de trabajo: versionado y nuevo sin ignorar; los archivos borrados se omiten.
tree="$work/tree"
mkdir -p "$tree"
(
  cd "$repo"
  while IFS= read -r -d '' f; do
    # Si una carpeta del camino es un enlace (sustituyó a una carpeta versionada), lo que hay
    # debajo ya no es contenido del repo: git lo da por borrado y solo cuenta el texto del enlace.
    set_parent "$f"; inside_link=0
    while [ "$PARENT" != "." ]; do
      if [ -L "$PARENT" ]; then inside_link=1; break; fi
      set_parent "$PARENT"
    done
    [ "$inside_link" -eq 1 ] && continue
    if [ -L "$f" ]; then
      # Un enlace se analiza como lo guarda git: el texto de su destino, sin seguirlo.
      set_parent "$f"; mkdir -p "$tree/$PARENT"; readlink -- "$f" > "$tree/$f"
    elif [ -f "$f" ]; then
      # Sin heredar permisos: un directorio de solo lectura impediría copiar el siguiente archivo.
      set_parent "$f"; mkdir -p "$tree/$PARENT"; cat -- "$f" > "$tree/$f"
    fi
  done < "$work/files"
)
phase "árbol de trabajo"
scan dir "$tree"
rm -rf "$tree"   # la copia ya no hace falta: libera espacio

# 5) Diffs de todas las ramas y etiquetas, sin exclusiones (si hay commits; en una rama huérfana
#    sin commits HEAD no existe, pero otras ramas sí). -m: también el diff de cada merge contra
#    cada padre, porque lo resuelto en un merge no sale sin él.
if [ -n "$any_commit" ]; then
  phase "diffs del historial"
  # Sobre un clon espejo (bare): gitleaks lee el .gitleaksignore de la carpeta del repo aunque se le
  # indique otra ruta; un clon sin árbol de trabajo no tiene ese archivo. Conserva todas las refs.
  git clone -q --mirror "$repo" "$work/mirror.git"
  scan git "$work/mirror.git" --log-opts="--all -m"
fi

# 6) Cada blob alcanzable desde cualquier ref, tal cual: un archivo que git trata como binario no
#    aparece en los diffs, y una etiqueta puede apuntar a un blob sin que haya commits.
mkdir -p "$work/blobs"
awk '$1 == "blob" { print $2 }' "$work/types" > "$work/blob-ids"
while read -r sha; do git -C "$repo" cat-file blob "$sha" > "$work/blobs/$sha"; done < "$work/blob-ids"
phase "blobs del historial"
scan dir "$work/blobs"
rm -rf "$work/blobs"   # la copia ya no hace falta: libera espacio


echo "ok: sin secretos en el repo"
