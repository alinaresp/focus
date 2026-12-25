#!/usr/bin/env bash
# La puerta del ciclo de una tarea (docs/plan/README.md): ejecuta los pasos 4, 5 y 7 y guarda sobre qué
# contenido pasaron. Quien trabaja la tarea, persona o agente, no puede commitear lo que no ha pasado.
# Corre en el equipo, desde cualquier carpeta del repo; lo del proyecto va en el contenedor `dev`.
#
#   scripts/task.sh status                rama, árbol y tareas pendientes del hito, en JSON
#   scripts/task.sh red <tarea>           guarda los tests recién escritos (paso 2)
#   scripts/task.sh tests-changed <tarea> 0 si siguen igual o solo hay casos nuevos; 10 y el diff si no
#   scripts/task.sh check <tarea>         comprobaciones del paso 4, en paralelo
#   scripts/task.sh e2e <tarea>           E2E, si la tarea toca algo que corre en ellos
#   scripts/task.sh review <tarea>        Codex: 0 sin P0 ni P1; 10 con ellos
#   scripts/task.sh commit <tarea>        commit con .git/<tarea>.msg
#   scripts/task.sh pr <rama>             sube esa rama de hito, si es la activa, y abre su PR a develop
#   scripts/task.sh allow-pr <rama>       solo el autor, en su terminal: permite un `pr` de esa rama
#   scripts/task.sh ci <rama>             espera a la CI del PR
#   scripts/task.sh stop                  para lo que siga corriendo, también dentro de `dev`
#
# Lo largo sigue por detrás: si a los nueve minutos no ha acabado sale con 75, y repetir la misma orden
# vuelve a esperar. `pr` necesita el permiso de `allow-pr`, que el vigilador (scripts/agent-guard.sh)
# niega a todo agente (ESTANDARES §9).
# Tests: scripts/task.test.sh (repo.task-gate).
set -euo pipefail

self="$(cd "$(dirname "$0")" && pwd -P)/$(basename "$0")"
cd "$(dirname "$self")/.."
run=.reviews/run
lessons=docs/plan/lecciones.md
# Lo que corre en los E2E: la instalación entera, con el binario y sin los tests de cada paquete.
in_e2e=(apps packages package.json bun.lock compose.dev.yml docker/e2e.Dockerfile
  'scripts/e2e*.ts' scripts/smoke-cli.sh ':(exclude)*.test.*' ':(exclude)*.spec.*')
e2e_name="$(basename "$PWD" | tr -c 'A-Za-z0-9_\n' -)-e2e-task"
mkdir -p "$run"
# La marca deja encontrar luego lo que corre en `dev`: cortar `docker exec` no lo para.
dc() { docker compose -f compose.dev.yml exec -T -e "FOCO_JOB=${FOCO_JOB:-}" dev "$@"; }
die() { echo "$*" >&2; exit 1; }
usage() { sed -n '6,17p' "$self" | sed 's/^# *//; 1s/^/uso:\n/' >&2; exit 2; }

branch="$(git branch --show-current)"
hito_branch() {
  [[ "$branch" =~ ^fase-([0-9]+)/hito-([0-9]+)$ ]] || die "«$branch» no es una rama de hito (fase-N/hito-M)"
  # Un hito que no existe no tiene tareas pendientes: parecería cerrado.
  grep "^### Hito ${BASH_REMATCH[2]} " "docs/plan/fase-${BASH_REMATCH[1]}.md" > /dev/null 2>&1 \
    || die "el plan no tiene el hito de la rama «$branch»"
}

# tree <todo|tests>: huella del árbol de trabajo, con lo nuevo, y del commit del que parte.
#   todo       tal cual, más la del índice real: Codex recibe las dos cosas
#   tests      los tests y sus datos y ayudas
tree() {
  local index real=; index="$(mktemp)"
  cp "$(git rev-parse --git-path index)" "$index"
  [ "$1" != todo ] || real="-$(GIT_INDEX_FILE="$index" git write-tree)"
  GIT_INDEX_FILE="$index" git add -A
  if [ "$1" = tests ]; then
    GIT_INDEX_FILE="$index" git ls-files -s -z -- '*.test.*' '*.spec.*' '*_test.*' '*_spec.*' '*.e2e.*' \
      '*/test/*' '*/e2e/*' '*/fixtures/*' > "$index.keep"
    GIT_INDEX_FILE="$index" git read-tree --empty
    GIT_INDEX_FILE="$index" git update-index -z --index-info < "$index.keep"
  fi
  local base=; [ "$1" = tests ] || base="-$(git rev-parse HEAD)"
  echo "$(GIT_INDEX_FILE="$index" git write-tree)$real$base"
  rm -f "$index" "$index.keep"
}
# code_of <huella de `todo`>: lo mismo sin el plan ni el índice. Marcar la tarea y anotar los P2 en el plan
# va después de la revisión. Se deriva de la huella, sin volver a leer la carpeta.
code_of() {
  local index; index="$(mktemp -u)"
  GIT_INDEX_FILE="$index" git read-tree "${1%%-*}"
  GIT_INDEX_FILE="$index" git rm -rq --cached --ignore-unmatch docs/plan
  echo "$(GIT_INDEX_FILE="$index" git write-tree)-${1##*-}"
  rm -f "$index"
}

# tasks <x| >: las tareas hechas o las pendientes del hito de la rama.
tasks() {
  local phase hito
  phase="${branch#fase-}"; phase="${phase%%/*}"; hito="${branch##*-}"
  awk -v hito="### Hito $hito " -v box="- [$1] Hecha" '
    /^### / { on = index($0, hito) == 1 }
    /^## / { on = 0 }
    on && /^#### F[0-9]+-T/ { task = $2 }
    on && index($0, box) == 1 { print task }' "docs/plan/fase-$phase.md"
}
pending() { tasks " "; }
# Lee todo antes de responder: `grep -q` corta la tubería y, con pipefail, un acierto parecería un fallo.
listed() { grep -x "$1" > /dev/null; }

# job <nombre> <función> [argumentos]: la lanza por detrás (o se engancha a la que ya corre), espera y
# devuelve su salida y su código. El resultado se entrega una vez: la orden siguiente empieza otra.
job() {
  local name="$1" state="$run/$1.job" waited=0 code
  shift
  if [ ! -d "$state" ]; then
    mkdir "$state"
    FOCO_JOB=task setsid nohup bash "$self" __job "$state" "$branch" "$@" > "$state/log" 2>&1 < /dev/null &
    echo $! > "$state/pid"
  fi
  until [ -f "$state/exit" ]; do
    if ! kill -0 "$(cat "$state/pid")" 2>/dev/null && [ ! -f "$state/exit" ]; then
      cat "$state/log"; rm -rf "$state"; die "$name se interrumpió; repite la orden"
    fi
    [ "$waited" -lt "${TASK_WAIT:-540}" ] || { echo "$name sigue en marcha: repite la misma orden"; exit 75; }
    sleep 1; waited=$((waited + 1))
  done
  code="$(cat "$state/exit")"; cat "$state/log"; rm -rf "$state"
  return "$code"
}

# passed <paso> <tarea> <huella>
passed() { [ "$(cat "$run/$1.$2" 2>/dev/null)" = "$3" ]; }
# begin <paso> <tarea>: olvida el resultado anterior, para que una ronda mala no herede uno bueno.
begin() { rm -f "$run/$1.$2" "$run/$1-todo.$2"; before="$(tree todo)"; }
# stamp <paso> <tarea>: solo vale si nada cambió mientras corría.
stamp() {
  [ "$(tree todo)" = "$before" ] || die "el código cambió mientras corría: repite la orden"
  code_of "$before" > "$run/$1.$2"
  echo "$before" > "$run/$1-todo.$2"
}

do_check() {
  local task="$1" before logs name failed=0
  begin check "$task"; logs="$(mktemp -d)"
  local -a names=() pids=() core rest
  part() {
    names+=("$1")
    (
      since=$SECONDS; code=0
      "${@:2}" > "$logs/$1" 2>&1 || code=$?
      echo "$code $((SECONDS - since))" > "$logs/$1.exit"
    ) &
    pids+=($!)
  }
  # Cada archivo de test, en un grupo: core, en tres procesos que toman lotes; el
  # resto, aparte. Más procesos saturan el equipo y hacen fallar los tests que miden tiempos.
  # Los mismos nombres que descubre `bun test`.
  local tests='[._](test|spec)\.[cm]?[jt]sx?$'
  # Con -z: sin él, git escribe entre comillas una ruta con tildes.
  mapfile -d '' -t core < <(git ls-files -z -co --exclude-standard -- packages/core | grep -zE "$tests")
  mapfile -d '' -t rest < <(git ls-files -z -co --exclude-standard -- . ':!packages/core' | grep -zE "$tests")
  local -a heavy=() light=() present=()
  local file
  for file in "${rest[@]}"; do
    [ -f "$file" ] || continue
    case "$file" in apps/worker/* | scripts/*) heavy+=("./$file") ;; *) light+=("./$file") ;; esac
  done
  part formato dc bun fmt --check
  part lint dc bun lint
  part secretos dc bash scripts/check-secrets.sh
  [ ${#heavy[@]} = 0 ] || part tests-worker dc bun test --timeout 30000 "${heavy[@]}"
  [ ${#light[@]} = 0 ] || part tests-clientes dc bun test --timeout 30000 "${light[@]}"
  local -a timed=("${pids[@]}")
  for file in "${core[@]}"; do [ ! -f "$file" ] || present+=("./$file"); done
  # shellcheck disable=SC2016
  [ ${#present[@]} = 0 ] || part tests-core dc bash -c 'printf "%s\0" "$@" | xargs -0 -P 3 -n 8 bash -c '"'"'
    out="$(bun test --timeout 30000 "$@" 2>&1)"; code=$?; printf "%s\n" "$out"; exit "$code"'"'"' lote' core "${present[@]}"
  # Lo que carga la CPU sin medir tiempos espera a los tests con límite (latencia, textos hostiles).
  wait "${timed[@]}" || true
  part tipos dc bun run typecheck
  for file in scripts/*.test.sh; do
    # Como en scripts/ci.sh: los que necesitan Docker en el equipo van aparte.
    case "$file" in */ci.test.sh | */restore.test.sh) continue ;; esac
    [ ! -f "$file" ] || part "$(basename "$file")" dc bash "$file"
  done
  wait
  local code took
  for name in "${names[@]}"; do
    read -r code took < "$logs/$name.exit" || code=1
    if [ "$code" = 0 ]; then echo "ok: $name (${took}s)"; else
      echo "FALLA: $name"; failed=1
      # bun escribe el error antes de la línea (fail).
      { grep -B 15 '^(fail)' "$logs/$name" || grep -A 5 'FALLO' "$logs/$name" || tail -n 40 "$logs/$name"; } | head -n 80
    fi
  done
  rm -rf "$logs"
  [ "$failed" = 0 ] || exit 1
  stamp check "$task"
  echo "comprobaciones en verde"
}

runs_in_e2e() { [ -n "$(git status --porcelain -uall -- "${in_e2e[@]}")" ]; }
do_e2e() {
  local before
  runs_in_e2e || { echo "la tarea no cambia nada que corra en los E2E: no hacen falta"; return; }
  begin e2e "$1"
  # CI=true, como en scripts/ci.sh: Playwright rechaza un test.only olvidado.
  docker compose -f compose.dev.yml --profile e2e run --build --rm --name "$e2e_name" -e CI=true e2e 2>&1 | tail -n 120
  stamp e2e "$1"
  echo "E2E en verde"
}

do_review() {
  local task="$1" before n=1 out findings blocking minor
  begin review "$task"
  # Con el plan incluido: Codex también lo recibe, y los secretos se buscaron en lo que había entonces.
  passed check-todo "$task" "$before" || die "faltan las comprobaciones sobre este código: scripts/task.sh check $task"
  while [ -e ".reviews/$task-r$n.md" ]; do n=$((n + 1)); done
  out=".reviews/$task-r$n.md"
  # Codex lee una copia congelada de lo que se analizó, no la carpeta en la que alguien puede estar escribiendo.
  local code=0 copy="$PWD/$run/copy.$task"
  [ ! -d "$copy" ] || rm -rf "$copy"
  git clone -q --shared --no-checkout . "$copy"
  echo node_modules >> "$copy/.git/info/exclude"
  git -C "$copy" checkout -q --detach "${before##*-}"
  # Los cambios quedan preparados: así se ve también un archivo ignorado que alguien añadió a la fuerza.
  git -C "$copy" read-tree -u --reset "${before%%-*}"
  [ ! -d node_modules ] || ln -s "$PWD/node_modules" "$copy/node_modules"
  (cd "$copy" && codex review --uncommitted) > "$out" 2>&1 || code=$?
  sed -i "s|$copy|$PWD|g" "$out"
  rm -rf "$copy"
  [ "$code" = 0 ] || { tail -n 20 "$out"; die "Codex terminó con error: la tarea espera"; }
  # Lo último que dice Codex: antes va el diff, que puede contener cualquier texto. Lo escribe dos veces.
  findings="$(awk '/^codex$/ { text = ""; on = 1; next } on { text = text $0 "\n" } END { printf "%s", text }' "$out" \
    | awk 'NF == 0 || !seen[$0]++')"
  [ -n "$findings" ] || die "no encuentro la respuesta de Codex en $out"
  blocking="$(grep -cE '^- \[P[01]\]' <<< "$findings" || true)"
  minor="$(grep -cE '^- \[P[2-9]\]' <<< "$findings" || true)"
  printf '%s\n\nRonda %s (%s): %s bloqueantes, %s menores\n' "$findings" "$n" "$out" "$blocking" "$minor"
  [ "$blocking" = 0 ] || exit 10
  stamp review "$task"
}

permitted() { [ "$(cat "$run/pr-allowed" 2>/dev/null)" = "$branch" ]; }
# El PR abierto de la rama a develop: puede haber otros cerrados, contra otra base o desde un fork.
open_pr() { gh pr list --head "$branch" --base develop --state open \
  --json url,isCrossRepository --jq '[.[] | select(.isCrossRepository | not)][0].url // empty'; }

# Todo se valida aquí, en el mismo proceso que sube: ninguna otra entrada llega al push.
do_pr() {
  local body text sha left commits url
  hito_branch
  [ "$(git branch --show-current)" = "$branch" ] || die "la rama activa ya no es $branch"
  sha="$(git rev-parse HEAD)"
  [ -z "$(git status --porcelain)" ] || die "hay cambios sin commitear"
  left="$(pending | paste -sd' ' -)"
  [ -z "$left" ] || die "quedan tareas del hito: $left"
  permitted || die "el autor no lo ha autorizado: en su terminal, scripts/task.sh allow-pr $branch"
  body=".reviews/pr-${branch//\//-}.md"
  [ -s "$body" ] || die "falta el texto del PR en $body (la primera línea es el título)"
  # Se lee una vez: lo que se analiza es lo que se publica.
  text="$(cat "$body")"
  [ -n "$(git ls-remote origin refs/heads/develop)" ] \
    || die "el remoto no tiene develop: la primera subida la decide el autor"
  git fetch -q origin develop
  git merge-base --is-ancestor FETCH_HEAD "$sha" || die "la rama no parte de develop: rebásala"
  dc bash scripts/check-secrets.sh || die "no se sube: falla el análisis de secretos"
  # Sin excepciones, como check-secrets.sh: ni comentarios gitleaks:allow ni .gitleaksignore.
  dc gitleaks stdin --config .gitleaks.toml --redact --no-banner --ignore-gitleaks-allow \
    --gitleaks-ignore-path /dev/null <<< "$text" \
    || die "no se sube: el texto del PR tiene un secreto"
  # Los hooks usan el Bun del contenedor, que no tiene la sesión de GitHub: pre-push corre allí y el
  # push, desde el equipo, no lo repite.
  dc bunx lefthook run pre-push || die "no se sube: falla pre-push"
  # pre-push corre sobre la carpeta: solo vale si sigue siendo el commit que se sube.
  [ "$(git rev-parse HEAD)" = "$sha" ] && [ "$(git branch --show-current)" = "$branch" ] && [ -z "$(git status --porcelain)" ] \
    || die "no se sube: la carpeta cambió durante las comprobaciones"
  # El permiso vale una vez, y pudo retirarse mientras tanto.
  permitted || die "el permiso del autor ya no está"
  rm -f "$run/pr-allowed"
  # El commit que se validó, aunque la rama avance justo ahora.
  LEFTHOOK=0 git push -q origin "$sha:refs/heads/$branch"
  git branch -q --set-upstream-to="origin/$branch" "$branch"
  url="$(open_pr)"
  if [ -n "$url" ]; then echo "PR ya abierto, actualizado: $url"; return; fi
  commits="$(git rev-list --count "origin/develop..$sha")"
  gh pr create --base develop --head "$branch" --title "$(head -n 1 <<< "$text")" \
    --body "$(tail -n +2 <<< "$text")"
  echo "PR abierto con $commits commits"
}

# El estado de la CI de un commit, preguntando por él: `gh pr checks` no dice de cuál son los que da.
ci_state() {
  # shellcheck disable=SC2016
  gh api graphql -F owner='{owner}' -F name='{repo}' -f sha="$1" -f query='
    query($owner: String!, $name: String!, $sha: GitObjectID!) {
      repository(owner: $owner, name: $name) {
        object(oid: $sha) { ... on Commit { statusCheckRollup { state } } }
      }
    }' --jq '.data.repository.object.statusCheckRollup.state // "NONE"'
}

do_ci() {
  local url sha state tries=0
  url="$(open_pr)"
  [ -n "$url" ] || die "no hay un PR abierto de $branch a develop"
  sha="$(git rev-parse HEAD)"
  [ "$(git ls-remote origin "refs/heads/$branch" | cut -f1)" = "$sha" ] \
    || die "hay commits sin subir: la CI no los ha visto"
  while :; do
    state="$(ci_state "$sha")" || die "GitHub no responde: repite la CI"
    case "$state" in
      # Tarda un poco en registrar los checks de un PR recién abierto o actualizado.
      NONE) tries=$((tries + 1)); [ "$tries" -lt 8 ] || die "GitHub no ha registrado ningún check de ${sha:0:7} en $url" ;;
      # Solo espera: puede estar mirando aún los del commit anterior, y entonces se vuelve a preguntar.
      PENDING | EXPECTED) gh pr checks "$url" --watch --interval 30 > /dev/null 2>&1 || true ;;
      *) break ;;
    esac
    sleep "${CI_PAUSE:-15}"
  done
  gh pr checks "$url" || true
  [ "$state" = SUCCESS ] || die "la CI de ${sha:0:7} no está en verde: $state"
  [ "$(gh pr view "$url" --json headRefOid --jq .headRefOid)" = "$sha" ] \
    || die "el PR cambió durante la espera: repite la CI"
  echo "CI en verde: ${sha:0:7}"
}

action="${1:-}"
if [ "$action" = __job ]; then
  state="$2"; branch="$3"; shift 3
  # Sin `|| code=$?`: ahí bash ignora set -e dentro del paréntesis y un paso fallido seguiría adelante.
  set +e; ( set -e; "$@" ); code=$?; set -e
  echo "$code" > "$state/exit.tmp"; mv "$state/exit.tmp" "$state/exit"
  exit 0
fi
case "$action" in
  status | stop) [ $# = 1 ] || usage ;;
  pr | ci | allow-pr)
    [ $# = 2 ] || usage
    hito_branch
    [ "$2" = "$branch" ] || die "la rama autorizada es $2 y la activa es $branch"
    ;;
  red | tests-changed | check | e2e | review | commit)
    [ $# = 2 ] || usage
    task="$2"
    [[ "$task" =~ ^F[0-9]+-T[0-9]+[a-z]?$ ]] || usage
    ;;
  *) usage ;;
esac

case "$action" in
  status)
    hito_branch
    list="$(pending | sed 's/.*/"&"/' | paste -sd, -)"
    clean=true; [ -z "$(git status --porcelain)" ] || clean=false
    allowed=false; [ "$(cat "$run/pr-allowed" 2>/dev/null)" != "$branch" ] || allowed=true
    printf '{"branch":"%s","clean":%s,"pending":[%s],"prAllowed":%s}\n' "$branch" "$clean" "$list" "$allowed"
    ;;
  red) tree tests > "$run/red.$task"; echo "tests guardados" ;;
  tests-changed)
    [ -f "$run/red.$task" ] || die "no hay tests guardados: scripts/task.sh red $task"
    now="$(tree tests)"
    [ "$now" != "$(cat "$run/red.$task")" ] || { echo "tests intactos"; exit 0; }
    changes="$(git diff --no-renames "$(cat "$run/red.$task")" "$now")"
    # Solo se da por bueno lo que se reconoce como casos nuevos: archivos nuevos y bloques que
    # empiezan en test( y se cierran, sin nada que los salte. Un import (puede cambiar los mocks de los demás)
    # o una línea suelta dentro de un test los mira alguien.
    if git diff --no-renames -U0 "$(cat "$run/red.$task")" "$now" | awk '
      function close_hunk() { if (lines && !fresh && !(opens && shuts)) bad = 1; lines = 0 }
      /^diff / { close_hunk(); fresh = 0; body = 0; next }
      !body && /^new file/ { fresh = 1 }
      !body && /^(deleted file|old mode)/ { bad = 1 }
      /^@@/ { close_hunk(); body = 1; next }
      body && /^-/ { bad = 1 }
      body && /^\+[ \t]*[^ \t]/ {
        if (!lines++) opens = /^\+[ \t]*(test|it|describe)(\.each)?\(/
        shuts = /^\+[ \t]*\}\);$/
      }
      END { close_hunk(); exit bad }' && ! grep -qE '^\+.*(\b(skip|todo|only|skipIf|todoIf|failing)\b|^\+\s*return;)' <<< "$changes"; then
      echo "tests intactos: solo hay casos nuevos"; exit 0
    fi
    echo "$changes"
    exit 10
    ;;
  check | review | e2e) job "$action.$task" "do_$action" "$task" ;;
  commit)
    hito_branch
    { tasks x; pending; } | listed "$task" || die "$task no es una tarea de este hito"
    # gate <huella>: ese contenido pasó todo lo que le toca.
    gate() {
      passed check "$task" "$1" || die "faltan las comprobaciones sobre este código: scripts/task.sh check $task"
      passed review "$task" "$1" || die "falta la revisión de Codex sobre este código: scripts/task.sh review $task"
      ! runs_in_e2e || passed e2e "$task" "$1" \
        || die "la tarea cambia lo que corre en los E2E, y faltan los E2E: scripts/task.sh e2e $task"
    }
    # Una sola lectura de la carpeta: lo que pasa la puerta es lo que se compara al preparar y al commitear.
    whole="$(tree todo)"
    # Con el índice que había entonces se compara luego lo que alguien haya preparado.
    prepared="${whole#*-}"; prepared="${prepared%%-*}"
    gate "$(code_of "$whole")"
    if pending | listed "$task"; then die "$task no está marcada en su plan"; fi
    # Tras la revisión, en el plan solo se marca esta tarea y se añaden filas y lecciones.
    seen="$(cat "$run/review-todo.$task")"
    seen="${seen%%-*}"; whole="${whole%%-*}"
    plan="docs/plan/fase-${branch//[^0-9\/]/}"; plan="${plan%/*}.md"
    marked() { git show "$1:$plan" | awk '/^#### F/ { task = $2 } /^- \[x\] Hecha/ { print task }' | sort; }
    # Una tarea, un commit: respecto al anterior solo se cierra esta.
    closed="$(comm -3 <(marked HEAD) <(marked "$whole") | tr -d '\t' | paste -sd' ' -)"
    [ "$closed" = "$task" ] || die "el commit debe cerrar solo $task, y cierra: ${closed:-ninguna}"
    git diff --quiet "$seen" "$whole" -- docs/plan ":!$plan" ":!$lessons" \
      && git diff --no-renames -U0 "$seen" "$whole" -- docs/plan | awk -v lessons="$lessons" '
      /^diff / { body = 0; in_lessons = index($0, " b/" lessons) > 0; next }
      /^@@/ { body = 1; next }
      !body { if (/^deleted file/) bad = 1; next }
      in_lessons { next }
      $0 == "-- [ ] Hecha" || $0 == "+- [x] Hecha" { next }
      /^\+\| / { next }
      { bad = 1 }
      END { exit bad }' \
      || die "el plan cambió tras la revisión en algo más que cerrar $task: repite las comprobaciones"
    # El cerebro lo lee un agente en cada tarea: corto o deja de ahorrar.
    if [ -f "$lessons" ]; then
      [ "$(grep -c '^- ' "$lessons")" -le 40 ] || die "$lessons pasa de 40 lecciones: fusiona o borra las que ya no sirven"
      ! grep -nE '^- .{301,}' "$lessons" || die "$lessons tiene lecciones de más de 300 caracteres"
    fi
    [ -s ".git/$task.msg" ] || die "falta el mensaje en .git/$task.msg"
    # Con un índice propio, que nadie más prepara. Lo preparado es lo que se commitea: tiene que ser lo
    # mismo que pasó la puerta.
    index=".git/index.$task"; parent="$(git rev-parse HEAD)"; locked=
    trap 'rm -f "$index" "$index.lock" "$index.theirs"; [ -z "$locked" ] || rm -f .git/index.lock' EXIT
    cp .git/index "$index"
    dc env "GIT_INDEX_FILE=$index" git add -A
    [ "$(GIT_INDEX_FILE="$index" git write-tree)" = "$whole" ] || die "el código cambió al preparar el commit: repite las comprobaciones"
    dc env "GIT_INDEX_FILE=$index" git commit -q -F ".git/$task.msg"
    # El formateador u otro hook aún puede cambiar algo: ese commit no se queda.
    if [ "$(git rev-parse "HEAD^{tree}")" != "$whole" ]; then
      git update-ref "refs/heads/$branch" "$parent"
      die "un hook cambió lo revisado y el commit se ha deshecho: repite las comprobaciones"
    fi
    rm -f ".git/$task.msg" "$run"/*."$task"
    echo "commit de $task: $(git log -1 --format='%h %s')"
    # El índice de todos pasa al commit, y lo que alguien preparara mientras tanto sigue preparado. Con el
    # cerrojo de git cogido: entre leerlo y dejarlo, nadie prepara nada que se pierda.
    for _ in {1..100}; do
      if (set -C; : > .git/index.lock) 2>/dev/null; then locked=1; break; fi
      sleep 0.1
    done
    [ -n "$locked" ] || die "el commit está hecho, pero otro proceso tiene el índice: cuando acabe, ponlo al día con git reset"
    cp .git/index "$index"
    git diff-tree -r --no-renames "$prepared" "$(GIT_INDEX_FILE="$index" git write-tree)" \
      | awk '{ entry = $2 " " $4 " 0"; sub(/^[^\t]*/, ""); print entry $0 }' > "$index.theirs"
    GIT_INDEX_FILE="$index" git read-tree --reset HEAD
    GIT_INDEX_FILE="$index" git update-index --index-info < "$index.theirs"
    cp "$index" .git/index.lock; mv -f .git/index.lock .git/index; locked=
    ;;
  pr) job "pr.${branch//\//-}" do_pr ;;
  ci) job "ci.${branch//\//-}" do_ci ;;
  allow-pr) echo "$branch" > "$run/pr-allowed"; echo "autorizado un PR de $branch" ;;
  stop)
    for state in "$run"/*.job; do
      [ -d "$state" ] || continue
      # Cada trabajo es el líder de su sesión (setsid): se para su grupo entero.
      pid="$(cat "$state/pid" 2>/dev/null || true)"
      [ -z "$pid" ] || kill -- "-$pid" 2>/dev/null || true
      case "$state" in */e2e.*) docker stop "$e2e_name" > /dev/null 2>&1 || true ;; esac
      rm -rf "$state"; echo "parado: $(basename "$state" .job)"
    done
    # shellcheck disable=SC2016
    dc bash -c 'unset FOCO_JOB; for p in /proc/[0-9]*; do
      [ "$p" = "/proc/$$" ] && continue
      if { tr "\0" "\n" < "$p/environ"; } 2>/dev/null | grep -x FOCO_JOB=task > /dev/null; then kill "${p#/proc/}" 2>/dev/null; fi
    done; true'
    ;;
esac
