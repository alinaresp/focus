#!/usr/bin/env bash
# Tests de scripts/check-secrets.sh (repo.no-secrets-in-history): cada escenario monta un repo
# temporal con el script y el config del proyecto y comprueba que el resultado es el esperado.
# Uso (dentro del contenedor dev): bash scripts/check-secrets.test.sh
set -euo pipefail

src="$(cd "$(dirname "$0")/.." && pwd)"
fails=0

new_token() { echo "foco_pat_$(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' | head -c 43)"; }

new_repo() {
  local r
  r="$(mktemp -d)"
  mkdir -p "$r/scripts"
  cp "$src/scripts/check-secrets.sh" "$r/scripts/"
  cp "$src/.gitleaks.toml" "$r/"
  git -C "$r" init -q -b main
  git -C "$r" config user.email test@example.invalid
  git -C "$r" config user.name test
  echo "$r"
}

# expect <nombre> <pass|leak|shallow|conflict|grafts|git-error> <repo>
#   pass: el script termina bien.
#   leak: falla y gitleaks informa de hallazgos (no vale fallar por otra razón).
#   git-error: falla con un error de git y sin decir que el repo está limpio.
# Los escenarios no comparten nada: corren de cuatro en cuatro y sus resultados se leen al final.
results="$(mktemp -d)"
cases=0
expect() {
  cases=$((cases + 1))
  while [ "$(jobs -rp | wc -l)" -ge 4 ]; do wait -n || true; done
  { run_case "$@" && touch "$results/$cases.ok"; } > "$results/$cases" 2>&1 &
}
run_case() {
  local name="$1" want="$2" repo="$3" got out
  if out="$(bash "$repo/scripts/check-secrets.sh" 2>&1)"; then
    got=pass
  elif grep -q "grafts locales" <<< "$out"; then
    got=grafts
  elif grep -q "conflictos sin resolver" <<< "$out"; then
    got=conflict
  elif grep -q "clon superficial" <<< "$out"; then
    got=shallow
  elif grep -qE "leaks found: [1-9]" <<< "$out"; then
    got=leak
  elif grep -q "^fatal:" <<< "$out" && ! grep -q "sin secretos" <<< "$out"; then
    got=git-error
  else
    got="otro fallo"
  fi
  if [ "$got" = "$want" ]; then
    echo "ok: $name"
  else
    echo "FALLO: $name (se esperaba $want y dio $got)" >&2
    printf '%s\n' "$out" | tail -n 5 >&2
  fi
  chmod -R u+w "$repo"   # algún escenario deja carpetas de solo lectura
  rm -rf "$repo"
  [ "$got" = "$want" ]
}

# Repo limpio.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
expect "repo limpio pasa" pass "$r"

# Secreto en un archivo nuevo sin preparar.
r="$(new_repo)"; echo "x $(new_token)" > "$r/nuevo.txt"
expect "secreto en archivo nuevo" leak "$r"

# Secreto preparado en el índice pero ya corregido en el árbol de trabajo.
r="$(new_repo)"; echo "x $(new_token)" > "$r/p.txt"; git -C "$r" add p.txt; echo limpio > "$r/p.txt"
expect "secreto solo en el índice" leak "$r"

# Archivo versionado borrado sin preparar (no debe abortar el análisis).
r="$(new_repo)"; echo hola > "$r/zzz.txt"; git -C "$r" add -A; git -C "$r" commit -qm base; rm "$r/zzz.txt"
expect "archivo borrado sin preparar" pass "$r"

# Secreto en el historial de otra rama mientras HEAD es una rama huérfana sin commits.
r="$(new_repo)"; echo "x $(new_token)" > "$r/old.txt"; git -C "$r" add -A; git -C "$r" commit -qm viejo
git -C "$r" rm -q old.txt; git -C "$r" commit -qm borrado; git -C "$r" checkout -q --orphan nueva
expect "secreto en otra rama con HEAD huérfano" leak "$r"

# Secreto introducido al resolver un merge y borrado después.
r="$(new_repo)"; echo base > "$r/f.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" checkout -qb b; echo rama-b > "$r/f.txt"; git -C "$r" commit -qam b
git -C "$r" checkout -q main; echo rama-main > "$r/f.txt"; git -C "$r" commit -qam m
git -C "$r" merge -q b >/dev/null 2>&1 || true
echo "resuelto $(new_token)" > "$r/f.txt"; git -C "$r" add f.txt; git -C "$r" commit -qm merge
echo limpio > "$r/f.txt"; git -C "$r" commit -qam limpio
expect "secreto resuelto en un merge" leak "$r"

# Secreto dentro de un archivo binario del historial, ya borrado.
r="$(new_repo)"; { printf 'bin\0\0\0'; echo "x $(new_token)"; } > "$r/datos.bin"
git -C "$r" add -A; git -C "$r" commit -qm bin; git -C "$r" rm -q datos.bin; git -C "$r" commit -qm borrado
expect "secreto en un binario del historial" leak "$r"

# Carpeta versionada sustituida por un enlace que sale del repo: no se lee lo de fuera.
r="$(new_repo)"; mkdir -p "$r/docs"; echo hola > "$r/docs/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
fuera="$(mktemp -d)"; echo "x $(new_token)" > "$fuera/a.txt"; rm -rf "$r/docs"; ln -s "$fuera" "$r/docs"
expect "carpeta sustituida por un enlace externo" pass "$r"; wait; rm -rf "$fuera"

# Carpeta versionada sustituida por un enlace a otra carpeta del repo: el análisis no se rompe.
r="$(new_repo)"; mkdir -p "$r/a" "$r/b"; echo hola > "$r/a/x.txt"; echo adios > "$r/b/y.txt"
git -C "$r" add -A; git -C "$r" commit -qm base; rm -rf "$r/a"; ln -s b "$r/a"
expect "carpeta sustituida por un enlace interno" pass "$r"

# Token en el nombre de un archivo nuevo.
r="$(new_repo)"; echo hola > "$r/copia-$(new_token).txt"
expect "secreto en un nombre de archivo" leak "$r"

# Token en el nombre de un archivo creado al resolver un merge y borrado después.
r="$(new_repo)"; echo base > "$r/f.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" checkout -qb b; echo rama-b > "$r/f.txt"; git -C "$r" commit -qam b
git -C "$r" checkout -q main; echo rama-main > "$r/f.txt"; git -C "$r" commit -qam m
git -C "$r" merge -q b >/dev/null 2>&1 || true
n="copia-$(new_token).txt"; echo resuelto > "$r/f.txt"; echo hola > "$r/$n"; git -C "$r" add -A; git -C "$r" commit -qm merge
git -C "$r" rm -q "$n"; git -C "$r" commit -qm limpio
expect "nombre con secreto creado en un merge" leak "$r"

# Archivo preparado en una carpeta cuyo nombre acaba en salto de línea.
r="$(new_repo)"; d="$r/raro"$'\n'; mkdir -p "$d"; echo hola > "$d/a.txt"; git -C "$r" add -A
expect "carpeta con salto de línea final" pass "$r"

# Comentario gitleaks:allow: gitleaks a secas lo respeta (la excepción funciona), el script no.
r="$(new_repo)"; echo "x $(new_token) # gitleaks:allow" > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
if gitleaks dir "$r/a.txt" --config "$r/.gitleaks.toml" --no-banner --exit-code 42 >/dev/null 2>&1; then
  expect "gitleaks:allow no silencia el control" leak "$r"
else
  echo "FALLO: el escenario gitleaks:allow no es válido: gitleaks ya lo detecta sin la protección" >&2
  fails=$((fails + 1)); rm -rf "$r"
fi

# .gitleaksignore con la huella real del hallazgo del historial: gitleaks a secas lo respeta, el script no.
r="$(new_repo)"; echo "x $(new_token)" > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" rm -q a.txt; git -C "$r" commit -qm borrado
gitleaks git "$r" --config "$r/.gitleaks.toml" --no-banner --report-format json --report-path "$r/.rep.json" \
  --exit-code 0 >/dev/null 2>&1
grep -o '"Fingerprint": *"[^"]*"' "$r/.rep.json" | sed 's/.*: *"//; s/"$//' > "$r/.gitleaksignore"; rm "$r/.rep.json"
if (cd "$r" && gitleaks git . --config .gitleaks.toml --no-banner --exit-code 42 >/dev/null 2>&1); then
  # Desde la carpeta del repo, que es donde gitleaks busca .gitleaksignore por defecto.
  # El fallo debe llegar en la fase de diffs (la que lee .gitleaksignore), no solo en la de blobs.
  pushd "$r" >/dev/null
  out="$(bash "$r/scripts/check-secrets.sh" 2>&1 || true)"
  if grep -E "^-- análisis:" <<< "$out" | tail -n 1 | grep -q "diffs del historial" && grep -qE "leaks found: [1-9]" <<< "$out"; then
    echo "ok: un .gitleaksignore no silencia el análisis de diffs"
  else
    echo "FALLO: un .gitleaksignore silencia el análisis de diffs" >&2; fails=$((fails + 1))
  fi
  popd >/dev/null; rm -rf "$r"
else
  echo "FALLO: el escenario .gitleaksignore no es válido: la huella no excluye el hallazgo" >&2
  fails=$((fails + 1)); rm -rf "$r"
fi

# Secreto pegado solo en un mensaje de commit.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm "token $(new_token)"
expect "secreto en un mensaje de commit" leak "$r"

# Secreto pegado solo en el mensaje de una etiqueta anotada.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" tag -a v0 -m "token $(new_token)"
expect "secreto en una etiqueta anotada" leak "$r"

# El repo se usa a través de un enlace a su carpeta: el árbol de trabajo se sigue analizando.
r="$(new_repo)"; echo "x $(new_token)" > "$r/nuevo.txt"; l="$(mktemp -u)"; ln -s "$r" "$l"
if out="$(cd "$l" && bash scripts/check-secrets.sh 2>&1)"; then echo "FALLO: repo por enlace dio limpio" >&2; fails=$((fails + 1)); \
else grep -qE "leaks found: [1-9]" <<< "$out" && echo "ok: repo usado a través de un enlace" || { echo "FALLO: repo por enlace falló por otra razón" >&2; fails=$((fails + 1)); }; fi
rm -rf "$r" "$l"

# TMPDIR relativo y el script lanzado desde otra carpeta: la suya sigue siendo la misma al moverse.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
fuera="$(mktemp -d)"; mkdir "$fuera/tmp"
if out="$(cd "$fuera" && TMPDIR=tmp bash "$r/scripts/check-secrets.sh" 2>&1)" && grep -q "sin secretos" <<< "$out"; then
  echo "ok: TMPDIR relativo"
else
  echo "FALLO: con un TMPDIR relativo no termina el análisis" >&2; tail -n 3 <<< "$out" >&2; fails=$((fails + 1))
fi
if [ -n "$(ls -A "$fuera/tmp")" ]; then echo "FALLO: con un TMPDIR relativo no recoge lo suyo" >&2; fails=$((fails + 1)); fi
rm -rf "$r" "$fuera"

# Enlace versionado que apunta a un archivo ignorado con un secreto: se analiza el enlace, no el destino.
r="$(new_repo)"; echo "x $(new_token)" > "$r/.secreto"; echo ".secreto" > "$r/.gitignore"
ln -s .secreto "$r/enlace"; git -C "$r" add -A; git -C "$r" commit -qm base
expect "enlace a un archivo ignorado" pass "$r"

# Clon superficial: no se puede afirmar que el historial está limpio.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm uno
echo adios > "$r/a.txt"; git -C "$r" commit -qam dos
s="$(mktemp -d)"; rmdir "$s"; git clone -q --depth 1 "file://$r" "$s"; rm -rf "$r"
mkdir -p "$s/scripts"; cp "$src/scripts/check-secrets.sh" "$s/scripts/"; cp "$src/.gitleaks.toml" "$s/"
expect "clon superficial" shallow "$s"

# Etiqueta anotada que apunta directamente a un blob con un secreto, en un repo sin commits.
r="$(new_repo)"; sha="$(echo "x $(new_token)" | git -C "$r" hash-object -w --stdin)"
git -C "$r" tag -a suelto -m "blob suelto" "$sha"
expect "etiqueta a un blob sin commits" leak "$r"

# Merge con conflicto sin resolver: varias versiones de una ruta en el índice.
r="$(new_repo)"; echo base > "$r/f.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" checkout -qb b; echo "x $(new_token)" > "$r/f.txt"; git -C "$r" commit -qam b
git -C "$r" checkout -q main; echo rama-main > "$r/f.txt"; git -C "$r" commit -qam m
git -C "$r" merge -q b >/dev/null 2>&1 || true
expect "índice con conflictos" conflict "$r"

# Etiqueta a un árbol suelto (sin commits) con un token solo en un nombre de archivo.
r="$(new_repo)"; b="$(echo hola | git -C "$r" hash-object -w --stdin)"
tree="$(printf '100644 blob %s\tcopia-%s.txt\n' "$b" "$(new_token)" | git -C "$r" mktree)"
git -C "$r" tag -a arbol -m "árbol suelto" "$tree"
expect "nombre con secreto en un árbol etiquetado" leak "$r"

# Árbol etiquetado con dos rutas del mismo contenido; el token solo en la segunda.
r="$(new_repo)"; b="$(echo hola | git -C "$r" hash-object -w --stdin)"
tree="$(printf '100644 blob %s\ta.txt\n100644 blob %s\tcopia-%s.txt\n' "$b" "$b" "$(new_token)" | git -C "$r" mktree)"
git -C "$r" tag -a dos -m "dos rutas" "$tree"
expect "dos rutas con el mismo contenido" leak "$r"

# Etiqueta anotada que solo se alcanza a través de otra etiqueta.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" tag -a dentro -m "token $(new_token)"; git -C "$r" tag -a fuera -m "envoltorio" dentro
git -C "$r" tag -d dentro >/dev/null
expect "etiqueta dentro de otra etiqueta" leak "$r"

# Token en el nombre del autor de un commit.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A
git -C "$r" -c user.name="dev $(new_token)" commit -qm base
expect "secreto en el autor de un commit" leak "$r"

# Token en el nombre de una rama.
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
git -C "$r" branch "copia-$(new_token)"
expect "secreto en el nombre de una rama" leak "$r"

# Graft local que corta la ascendencia y oculta un commit antiguo.
r="$(new_repo)"; echo "x $(new_token)" > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm viejo
git -C "$r" rm -q a.txt; git -C "$r" commit -qm nuevo
git -C "$r" rev-parse HEAD > "$r/.git/info/grafts"
expect "graft local" grafts "$r"

# Token solo en una cabecera mergetag de un commit (fuera del mensaje y de los diffs).
r="$(new_repo)"; echo hola > "$r/a.txt"; git -C "$r" add -A; git -C "$r" commit -qm base
tree="$(git -C "$r" rev-parse 'HEAD^{tree}')"; parent="$(git -C "$r" rev-parse HEAD)"
c="$(printf 'tree %s\nparent %s\nauthor t <t@e.invalid> 0 +0000\ncommitter t <t@e.invalid> 0 +0000\nmergetag object %s\n type commit\n tag v1\n tagger t <t@e.invalid> 0 +0000\n \n token %s\n\nmerge\n' \
  "$tree" "$parent" "$parent" "$(new_token)" | git -C "$r" hash-object -t commit -w --stdin)"
git -C "$r" update-ref refs/heads/main "$c"
expect "secreto en una cabecera mergetag" leak "$r"

# Token y clave de AWS en archivos que las reglas de serie excluyen por ruta, sin preparar y preparados.
aws="AKIA""QX7Z2M5W""K3T6Y4PB"
for n in package-lock.json gitleaks.toml; do
  r="$(new_repo)"; echo "x $(new_token)" > "$r/$n"
  expect "token en $n sin preparar" leak "$r"
  r="$(new_repo)"; echo "aws_access_key_id = $aws" > "$r/$n"; git -C "$r" add "$n"
  expect "clave de AWS en $n preparado" leak "$r"
done

# Clave de AWS en un archivo de una extensión que las reglas de serie excluyen.
for e in svg png; do
  r="$(new_repo)"; echo "<!-- aws_access_key_id = $aws -->" > "$r/logo.$e"
  expect "clave de AWS en un .$e" leak "$r"
done

# Grabación de terminal comprimida con un token dentro.
r="$(new_repo)"; echo "\$ foco auth login -> $(new_token)" | gzip > "$r/demo.cast.gz"
expect "token dentro de una grabación comprimida" leak "$r"

# Directorio de solo lectura con varios archivos visibles para git.
r="$(new_repo)"; mkdir "$r/ro"; echo a > "$r/ro/a.txt"; echo b > "$r/ro/b.txt"; chmod a-w "$r/ro"
expect "directorio de solo lectura" pass "$r"

# TMPDIR dentro del clon (carpeta no ignorada): los fixtures no deben aparecer como secretos del repo.
r="$(new_repo)"; mkdir "$r/tmp"
if out="$(TMPDIR="$r/tmp" bash "$r/scripts/check-secrets.sh" 2>&1)"; then
  echo "ok: TMPDIR dentro del clon"
else
  echo "FALLO: TMPDIR dentro del clon" >&2; printf '%s\n' "$out" | tail -n 5 >&2; fails=$((fails + 1))
fi
chmod -R u+w "$r"; rm -rf "$r"

# Secreto a la vez en el autor y en el diff: el autor no se imprime (el análisis de metadatos va antes).
r="$(new_repo)"; tok="$(new_token)"; echo "x $(new_token)" > "$r/a.txt"; git -C "$r" add -A
git -C "$r" -c user.email="dev+$tok@e.invalid" commit -qm base; git -C "$r" rm -q a.txt; git -C "$r" commit -qm borrado
out="$(bash "$r/scripts/check-secrets.sh" 2>&1 || true)"
last_phase="$(grep -E "^-- análisis:" <<< "$out" | tail -n 1)"
if grep -qF "$tok" <<< "$out"; then
  echo "FALLO: el autor con secreto aparece en la salida" >&2; fails=$((fails + 1))
elif [ "$last_phase" != "-- análisis: mensajes" ] || ! grep -qE "leaks found: [1-9]" <<< "$out"; then
  echo "FALLO: el autor con secreto no se detectó en la fase de mensajes" >&2; fails=$((fails + 1))
else
  echo "ok: el autor con secreto se detecta en mensajes y no aparece en la salida"
fi
chmod -R u+w "$r"; rm -rf "$r"

# Git no puede leer el repositorio: nunca debe dar "limpio".
r="$(new_repo)"; rm -rf "$r/.git"; echo "gitdir: /no/existe" > "$r/.git"
expect "git roto" git-error "$r"

# Artefactos de una release (F2-T14): `check-secrets.sh <carpeta>` analiza lo que se va a adjuntar.
# gitleaks puede saltarse un ejecutable por su cabecera: un token dentro de uno debe detectarse igual.
binary() {   # binary <archivo> <cabecera> [texto escondido]
  { printf "$2"; head -c 4096 /dev/zero; printf '%s' "${3:-}"; head -c 4096 /dev/zero; } > "$1"
}
artifacts() {   # artifacts <nombre> <pass|leak|refused> <carpeta>
  local name="$1" want="$2" dir="$3" r out rc=0 got="otro fallo"
  r="$(new_repo)"
  out="$(bash "$r/scripts/check-secrets.sh" "$dir" 2>&1)" || rc=$?
  if grep -E "leaks found: [1-9]" <<< "$out" > /dev/null; then
    [ "$rc" -eq 0 ] || got=leak
  elif [ "$rc" -eq 0 ]; then
    got=pass
  else
    got=refused
  fi
  if [ "$got" = "$want" ]; then
    echo "ok: $name"
  else
    echo "FALLO: $name (se esperaba $want y dio $got)" >&2
    printf '%s\n' "$out" | tail -n 5 >&2
    fails=$((fails + 1))
  fi
  rm -rf "$r"
}
for format in 'ELF:\x7fELF\x02\x01\x01' 'Mach-O:\xcf\xfa\xed\xfe' 'PE:MZ\x90\x00'; do
  a="$(mktemp -d)"; binary "$a/foco" "${format#*:}" "$(new_token)"
  artifacts "token escondido en un artefacto ${format%%:*}" leak "$a"
  rm -rf "$a"
  # Windows guarda muchos textos en UTF-16LE, con un byte nulo tras cada letra.
  a="$(mktemp -d)"; binary "$a/foco" "${format#*:}"
  new_token | tr -d '\n' | sed 's/./&\x00/g' >> "$a/foco"; head -c 64 /dev/zero >> "$a/foco"
  artifacts "token en UTF-16LE en un artefacto ${format%%:*}" leak "$a"
  rm -rf "$a"
  a="$(mktemp -d)"; binary "$a/foco" "${format#*:}"
  artifacts "artefacto ${format%%:*} limpio" pass "$a"
  rm -rf "$a"
done
# Sin artefactos no se ha analizado nada: no vale como limpio.
a="$(mktemp -d)"
artifacts "carpeta de artefactos vacía" refused "$a"
artifacts "carpeta de artefactos que no existe" refused "$a/no-esta"
rm -rf "$a"

wait
for n in $(seq "$cases"); do
  cat "$results/$n"
  # Un escenario que muere a medias tampoco deja su marca: cuenta como fallo.
  [ -e "$results/$n.ok" ] || fails=$((fails + 1))
done
rm -rf "$results"
if [ "$fails" -ne 0 ]; then echo "FALLO: $fails escenarios de check-secrets" >&2; exit 1; fi
echo "ok: todos los escenarios de check-secrets"
