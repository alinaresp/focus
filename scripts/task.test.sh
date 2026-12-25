#!/usr/bin/env bash
# repo.task-gate: scripts/task.sh no deja commitear una tarea sin comprobaciones y revisión de Codex
# sobre el mismo contenido, ni subir una rama que no toca. Docker, Codex y gh son dobles: aquí se
# prueba la puerta, no lo que hay detrás.
# Uso (dentro del contenedor dev): bash scripts/task.test.sh
set -euo pipefail

src="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fails=0

new_repo() {
  repo="$(mktemp -d -p "$work")"
  mkdir -p "$repo/scripts" "$repo/docs/plan" "$repo/bin" "$repo/packages/core"
  cp "$src/scripts/task.sh" "$repo/scripts/"
  printf '.reviews/\nbin/\ncalls\nfake-*\n' > "$repo/.gitignore"
  cat > "$repo/docs/plan/fase-2.md" <<'MD'
### Hito 3 · Binario
#### F2-T12 · Una
- [x] Hecha
#### F2-T13 · Dos
- [ ] Hecha
#### F2-T13b · Tres
- [ ] Hecha
### Hito 4 · Otro
#### F2-T15 · Cuatro
- [ ] Hecha
MD
  touch "$repo/packages/core/a.test.ts"
  # `docker compose … exec -T dev <orden>`: git se ejecuta de verdad; lo demás, según fake-check.
  cat > "$repo/bin/docker" <<'SH'
#!/usr/bin/env bash
case "$*" in stop* | *" run "*) echo "docker $*" >> calls; exit 0 ;; esac
while [ "$1" != dev ]; do shift; done; shift
echo "dev $*" >> calls
case "$1" in git | env) exec "$@" ;; esac
exit "$(cat fake-check 2>/dev/null || echo 0)"
SH
  cat > "$repo/bin/codex" <<'SH'
#!/usr/bin/env bash
root="${PWD%%/.reviews/*}"
echo "codex $*" >> "$root/calls"
[ "$PWD" != "$root" ] || echo "FALLO: revisa la carpeta de trabajo" >> "$root/calls"
# Lo que alguien escribe mientras revisa no debe verse aquí.
echo tarde >> "$root/tarde.ts"; ls > "$root/fake-seen"; git status --porcelain >> "$root/fake-seen"; rm "$root/tarde.ts"
printf -- '- [P1] texto del diff, no un hallazgo\ncodex\nResumen.\n\n'
cat "$root/fake-review" 2>/dev/null
exit "$(cat "$root/fake-codex" 2>/dev/null || echo 0)"
SH
  cat > "$repo/bin/gh" <<'SH'
#!/usr/bin/env bash
echo "gh $*" >> calls
[ "$1 $2" = "pr list" ] && cat fake-pr 2>/dev/null
# `pr checks` da los del commit que GitHub crea que es el último: aquí, siempre los del anterior en verde.
# fake-ci: el estado de la CI del commit por el que se pregunta, una línea por consulta.
case "$*" in
  "pr view"*) cat fake-head ;;
  "pr checks"*) echo "checks de GitHub" ;;
  "api graphql"*"sha=$(git rev-parse HEAD) "*)
    [ ! -f fake-down ] || { echo "HTTP 502" >&2; exit 1; }
    head -n 1 fake-ci
    [ "$(wc -l < fake-ci)" = 1 ] || sed -i 1d fake-ci ;;
  "api "*) echo "FALLO: pregunta por otro commit" >&2; exit 1 ;;
esac
SH
  chmod +x "$repo"/bin/*
  git -C "$repo" init -q -b fase-2/hito-3
  git -C "$repo" config user.email test@example.invalid
  git -C "$repo" config user.name test
  git -C "$repo" add -A && git -C "$repo" commit -qm inicio
  echo codigo > "$repo/nuevo.ts"
  echo mensaje > "$repo/.git/F2-T13.msg"
}

task() { (cd "$repo" && PATH="$repo/bin:$PATH" bash scripts/task.sh "$@") > "$work/out" 2>&1; }

# expect <nombre> <código de salida> <texto que debe salir> <argumentos de task.sh…>
expect() {
  local name="$1" want="$2" text="$3" got=0
  shift 3
  task "$@" || got=$?
  if [ "$got" = "$want" ] && grep -qF -- "$text" "$work/out"; then echo "ok: $name"; else
    echo "FALLO: $name (salida $got, se esperaba $want con «$text»)" >&2
    sed 's/^/    /' "$work/out" >&2; fails=1
  fi
}
# never <nombre> <texto>: ninguna orden registrada lo contiene.
never() {
  if grep -qF -- "$2" "$repo/calls" 2>/dev/null; then echo "FALLO: $1" >&2; fails=1; else echo "ok: $1"; fi
}
mark() { sed -i "/F2-T13 /{n;s/\[ \]/[x]/}" "$repo/docs/plan/fase-2.md"; }

new_repo
expect "status: solo lo pendiente del hito de la rama" 0 '"pending":["F2-T13","F2-T13b"]' status
expect "una tarea con nombre inválido no llega a ninguna orden" 2 "uso:" check 'F2-T13;id'
expect "sin comprobaciones, Codex no recibe el diff" 1 "faltan las comprobaciones" review F2-T13
never "codex no se ha ejecutado" "codex review"
expect "sin comprobaciones no hay commit" 1 "faltan las comprobaciones" commit F2-T13

echo 1 > "$repo/fake-check"
expect "una comprobación en rojo sale con 1" 1 "FALLA" check F2-T13
expect "y no cuenta como hecha" 1 "faltan las comprobaciones" review F2-T13
rm "$repo/fake-check"

expect "comprobaciones en verde" 0 "comprobaciones en verde" check F2-T13
expect "sin revisión no hay commit" 1 "falta la revisión" commit F2-T13
echo 'credencial' >> "$repo/docs/plan/fase-2.md"
expect "un cambio en el plan tras comprobar no sale hacia Codex" 1 "faltan las comprobaciones" review F2-T13
sed -i '/credencial/d' "$repo/docs/plan/fase-2.md"
echo "*.log" >> "$repo/.git/info/exclude"; echo ignorado > "$repo/a-la-fuerza.log"; git -C "$repo" add -f a-la-fuerza.log
expect "repetir con un archivo añadido a la fuerza" 0 "comprobaciones en verde" check F2-T13
echo credencial > "$repo/solo-indice"; git -C "$repo" add solo-indice; rm "$repo/solo-indice"
expect "ni algo que solo está preparado" 1 "faltan las comprobaciones" review F2-T13
git -C "$repo" rm -q --cached solo-indice
expect "revisión limpia" 0 "0 bloqueantes" review F2-T13
never "Codex revisa una copia, no la carpeta de trabajo" "FALLO"
if grep -qx 'A  nuevo.ts' "$repo/fake-seen" && grep -qx 'A  a-la-fuerza.log' "$repo/fake-seen" && ! grep -q tarde "$repo/fake-seen"; then
  echo "ok: la copia tiene los cambios y nada posterior"; else echo "FALLO: copia" >&2; cat "$repo/fake-seen" >&2; fails=1; fi
[ ! -d "$repo/.reviews/run/copy.F2-T13" ] || { echo "FALLO: la copia queda" >&2; fails=1; }
echo '- [P1] Falla — a.ts:1' > "$repo/fake-review"
expect "un P1 bloquea, también tras una ronda limpia" 10 "1 bloqueantes" review F2-T13
expect "y su sello anterior ya no vale" 1 "falta la revisión" commit F2-T13
expect "repetir comprobaciones" 0 "comprobaciones en verde" check F2-T13
mark
cp "$repo/packages/core/a.test.ts" "$repo/packages/core/c.spec.ts"
expect "un .spec.ts también se ejecuta" 0 "comprobaciones en verde" check F2-T13
grep -q "c.spec.ts" "$repo/calls" || { echo "FALLO: no ejecuta c.spec.ts" >&2; fails=1; }
touch "$repo/packages/core/sesión.test.ts"
expect "y uno con tilde en el nombre" 0 "comprobaciones en verde" check F2-T13
grep -q "sesión.test.ts" "$repo/calls" || { echo "FALLO: no ejecuta sesión.test.ts" >&2; fails=1; }
expect "y no deja commitear" 1 "falta la revisión" commit F2-T13
printf '%s\n' '- [P2] Menor — a.ts:1' '- [P2] Menor — a.ts:1' > "$repo/fake-review"
echo 1 > "$repo/fake-codex"
expect "comprobar con el plan marcado" 0 "comprobaciones en verde" check F2-T13
expect "si Codex falla, no hay revisión" 1 "Codex terminó con error" review F2-T13
rm "$repo/fake-codex"
expect "solo P2: revisión superada; el P1 del diff no cuenta" 0 "0 bloqueantes, 1 menores" review F2-T13

echo cambio >> "$repo/nuevo.ts"
expect "un cambio posterior invalida lo anterior" 1 "faltan las comprobaciones" commit F2-T13
expect "comprobar otra vez" 0 "comprobaciones en verde" check F2-T13
expect "y revisar otra vez" 0 "0 bloqueantes" review F2-T13
for i in $(seq 41); do echo "- lección $i"; done > "$repo/docs/plan/lecciones.md"
expect "un cerebro demasiado largo no entra" 1 "pasa de 40" commit F2-T13
echo "- una lección" > "$repo/docs/plan/lecciones.md"
cp "$repo/docs/plan/fase-2.md" "$work/plan"
sed -i '/F2-T13b /{n;s/\[ \]/[x]/}' "$repo/docs/plan/fase-2.md"
expect "otra tarea marcada tras la revisión no entra" 1 "solo F2-T13" commit F2-T13
cp "$work/plan" "$repo/docs/plan/fase-2.md"; echo 'Criterio nuevo' >> "$repo/docs/plan/fase-2.md"
expect "ni un criterio nuevo" 1 "el plan cambió" commit F2-T13
cp "$work/plan" "$repo/docs/plan/fase-2.md"
echo '| 1 | P2 anotado |' >> "$repo/docs/plan/fase-2.md"
expect "anotar en el plan no obliga a otra ronda" 0 "commit de F2-T13" commit F2-T13
[ -z "$(git -C "$repo" status --porcelain)" ] || { echo "FALLO: el commit deja cambios" >&2; fails=1; }

new_repo
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes, 0 menores" review F2-T13
expect "sin marcar la tarea no hay commit" 1 "no está marcada" commit F2-T13
git -C "$repo" switch -qc fase-2/hito-4
expect "una tarea de otro hito no se commitea" 1 "no es una tarea de este hito" commit F2-T13
expect "ni una inventada" 1 "no es una tarea de este hito" commit F2-T99
git -C "$repo" switch -qc fase-2/hito-9
expect "un hito que no está en el plan no parece cerrado" 1 "no tiene el hito" status
git -C "$repo" switch -qc develop
expect "nunca en develop" 1 "rama de hito" commit F2-T13

new_repo
mark
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes" review F2-T13
sed -i 's/env) exec/env) case "$*" in *" add "*) echo tarde >> nuevo.ts ;; esac; exec/' "$repo/bin/docker"
expect "lo que se cuela al preparar el commit lo para" 1 "cambió al preparar" commit F2-T13
[ "$(git -C "$repo" rev-list --count HEAD)" = 1 ] || { echo "FALLO: ha commiteado" >&2; fails=1; }

# Alguien prepara otro archivo, y una versión propia de uno del commit, justo cuando se commitea: no
# entran, y se quedan preparados como los dejó.
new_repo
mark
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes" review F2-T13
sed -i 's/env) exec/env) case "$*" in *" commit "*) (unset GIT_INDEX_FILE; cp nuevo.ts sigue; echo suyo >> nuevo.ts; echo x > "tarde ñ.ts"; git add nuevo.ts tarde*; mv sigue nuevo.ts) ;; esac; exec/' "$repo/bin/docker"
expect "lo que otro prepara mientras tanto no entra" 0 "commit de F2-T13" commit F2-T13
[ "$(git -C "$repo" show --format= --name-only HEAD | paste -sd' ' -)" = "docs/plan/fase-2.md nuevo.ts" ] \
  || { echo "FALLO: el commit lleva otra cosa" >&2; git -C "$repo" show --stat HEAD >&2; fails=1; }
[ "$(git -C "$repo" -c core.quotePath=false diff --cached --name-status | paste -sd' ' - | tr '\t' ' ')" = "M nuevo.ts A tarde ñ.ts" ] \
  && [ "$(git -C "$repo" show :nuevo.ts | tail -n 1)" = suyo ] && ! grep -q suyo "$repo/nuevo.ts" \
  || { echo "FALLO: se ha perdido lo preparado" >&2; git -C "$repo" status --short >&2; fails=1; }

# Y si lo prepara mientras el índice pasa al commit, git no le deja: tendrá que repetirlo, sin perder nada.
new_repo
mark
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes" review F2-T13
cat > "$repo/bin/git" <<SH
#!/usr/bin/env bash
if [ "\$1" = diff-tree ]; then
  echo x > tarde.ts
  env -u GIT_INDEX_FILE "$(command -v git)" add tarde.ts 2>/dev/null || touch negado
fi
exec "$(command -v git)" "\$@"
SH
chmod +x "$repo/bin/git"
expect "se commitea igual" 0 "commit de F2-T13" commit F2-T13
rm "$repo/bin/git"
[ -e "$repo/negado" ] || git -C "$repo" ls-files --error-unmatch tarde.ts > /dev/null 2>&1 \
  || { echo "FALLO: se ha perdido lo preparado al final" >&2; fails=1; }
[ -z "$(git -C "$repo" status --porcelain -uno)" ] && [ ! -e "$repo/.git/index.lock" ] \
  || { echo "FALLO: el índice no queda en el commit" >&2; git -C "$repo" status --short >&2; fails=1; }

# O justo después de la foto que pasa la puerta: tampoco se da por visto. Hay dos `git show` a la vez, y
# solo uno lo prepara.
new_repo
mark
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes" review F2-T13
cat > "$repo/bin/git" <<SH
#!/usr/bin/env bash
if [ "\$1" = show ] && mkdir .git/hecho 2> /dev/null; then
  (unset GIT_INDEX_FILE; cp nuevo.ts .git/sigue; echo suyo >> nuevo.ts; "$(command -v git)" add nuevo.ts; mv .git/sigue nuevo.ts)
fi
exec "$(command -v git)" "\$@"
SH
chmod +x "$repo/bin/git"
expect "se commitea lo revisado" 0 "commit de F2-T13" commit F2-T13
rm "$repo/bin/git"
[ -e "$repo/.git/hecho" ] && [ "$(git -C "$repo" show :nuevo.ts | tail -n 1)" = suyo ] \
  || { echo "FALLO: se ha perdido lo preparado tras la foto" >&2; fails=1; }

# Un hook que cambia lo revisado: el commit no se queda.
new_repo
mark
printf '#!/bin/sh\necho otro >> nuevo.ts\ngit add nuevo.ts\n' > "$repo/.git/hooks/pre-commit"; chmod +x "$repo/.git/hooks/pre-commit"
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes" review F2-T13
expect "lo que un hook cambia al commitear lo deshace" 1 "se ha deshecho" commit F2-T13
[ "$(git -C "$repo" rev-list --count HEAD)" = 1 ] || { echo "FALLO: el commit sigue ahí" >&2; fails=1; }

# Los E2E levantan la instalación entera: los pide cualquier cambio en lo que corre, no solo en la web.
new_repo
mark
echo 'test("otro", () => {});' > "$repo/packages/core/b.test.ts"
expect "comprobaciones" 0 "comprobaciones en verde" check F2-T13
expect "revisión" 0 "0 bloqueantes" review F2-T13
expect "un test de un paquete no pide los E2E" 0 "no hacen falta" e2e F2-T13
expect "ni para commitear" 0 "commit de F2-T13" commit F2-T13
for file in packages/core/x.ts apps/worker/x.ts apps/web/e2e/x.e2e.ts packages/cli/test/x.ts bun.lock scripts/e2e.ts scripts/e2e-run.ts; do
  new_repo
  mark; mkdir -p "$(dirname "$repo/$file")"; echo x > "$repo/$file"
  task check F2-T13; task review F2-T13
  expect "$file pide los E2E" 1 "faltan los E2E" commit F2-T13
done
expect "y con ellos, pasa" 0 "E2E en verde" e2e F2-T13
expect "y se commitea" 0 "commit de F2-T13" commit F2-T13

new_repo
mkdir -p "$repo/docs/x"
got=0; (cd "$repo/docs/x" && PATH="$repo/bin:$PATH" bash ../../scripts/task.sh check F2-T13) > "$work/out" 2>&1 || got=$?
[ "$got" = 0 ] && echo "ok: desde otra carpeta" || { echo "FALLO: desde otra carpeta" >&2; cat "$work/out" >&2; fails=1; }

new_repo
echo test > "$repo/packages/core/b.test.ts"
expect "red guarda los tests" 0 "tests guardados" red F2-T13
echo codigo2 >> "$repo/nuevo.ts"
printf '\ntest("otro", () => {\n  expect(1).toBe(1);\n});\n' >> "$repo/packages/core/b.test.ts"
expect "añadir casos no es debilitar" 0 "solo hay casos nuevos" tests-changed F2-T13
cp "$repo/packages/core/b.test.ts" "$work/b"
sed -i '1i import "./otros-mocks";' "$repo/packages/core/b.test.ts"
expect "un import nuevo puede cambiar los tests que ya había" 10 "+import" tests-changed F2-T13
cp "$work/b" "$repo/packages/core/b.test.ts"
printf 'test.skip("x", () => {\n});\n' >> "$repo/packages/core/b.test.ts"
expect "salvo que salten el test" 10 "+test.skip" tests-changed F2-T13
cp "$work/b" "$repo/packages/core/b.test.ts"
sed -i '/expect(1)/i\  if (listo) throw null;' "$repo/packages/core/b.test.ts"
task red F2-T13
sed -i '/expect(1)/i\  if (otro) throw null;' "$repo/packages/core/b.test.ts"
expect "ni una línea nueva dentro de un test" 10 "+  if (otro)" tests-changed F2-T13
cp "$work/b" "$repo/packages/core/b.test.ts"
mkdir "$repo/packages/core/test"; echo estricto > "$repo/packages/core/test/datos.ts"; task red F2-T13
cp "$repo/packages/core/b.test.ts" "$repo/packages/core/d.spec.ts"; task red F2-T13
echo cambiado > "$repo/packages/core/d.spec.ts"
expect "un .spec.ts se vigila igual" 10 "+cambiado" tests-changed F2-T13
task red F2-T13
echo laxo > "$repo/packages/core/test/datos.ts"
expect "los datos de apoyo también son tests" 10 "+laxo" tests-changed F2-T13
task red F2-T13
expect "cambiar código no toca los tests" 0 "tests intactos" tests-changed F2-T13
echo debil > "$repo/packages/core/b.test.ts"
expect "debilitar un test se ve" 10 "+debil" tests-changed F2-T13

new_repo
expect "con cambios sin commitear no hay PR" 1 "sin commitear" pr fase-2/hito-3
rm "$repo/nuevo.ts"
expect "con tareas pendientes no hay PR" 1 "F2-T13 F2-T13b" pr fase-2/hito-3
sed -i 's/\[ \]/[x]/' "$repo/docs/plan/fase-2.md"
git -C "$repo" commit -qam cierre
mkdir -p "$repo/.reviews"; echo cuerpo > "$repo/.reviews/pr-fase-2-hito-3.md"
git init -q --bare "$work/remoto.git"
git -C "$repo" remote add origin "$work/remoto.git"
expect "sin permiso del autor no hay PR" 1 "no lo ha autorizado" pr fase-2/hito-3
expect "status dice que falta" 0 '"prAllowed":false' status
expect "el autor da permiso" 0 "autorizado" allow-pr fase-2/hito-3
expect "y status lo dice" 0 '"prAllowed":true' status
expect "sin develop en el remoto no se sube nada" 1 "no tiene develop" pr fase-2/hito-3
[ -z "$(git -C "$work/remoto.git" for-each-ref)" ] || { echo "FALLO: ha subido algo" >&2; fails=1; }
git -C "$repo" push -q origin HEAD~1:refs/heads/develop
echo 1 > "$repo/fake-check"
expect "si falla una comprobación previa, no se sube" 1 "no se sube" pr fase-2/hito-3
[ -z "$(git -C "$work/remoto.git" for-each-ref refs/heads/fase-2)" ] || { echo "FALLO: ha subido la rama" >&2; fails=1; }
rm "$repo/fake-check"
# Mientras corre pre-push, alguien cambia de rama: lo que pasó el control no es lo que se sube.
cp "$repo/bin/docker" "$work/docker"
sed -i '2i case "$*" in *pre-push*) git switch -qc otra; git commit -q --allow-empty -m otro ;; esac' "$repo/bin/docker"
expect "si la carpeta cambia durante pre-push, no se sube" 1 "cambió" pr fase-2/hito-3
[ -z "$(git -C "$work/remoto.git" for-each-ref refs/heads/fase-2)" ] || { echo "FALLO: ha subido la rama" >&2; fails=1; }
cp "$work/docker" "$repo/bin/docker"; git -C "$repo" switch -q fase-2/hito-3
expect "el permiso es de una rama, no de la activa" 1 "autorizada" pr fase-2/hito-4
expect "con todo cerrado sube solo su rama y abre el PR" 0 "PR abierto" pr fase-2/hito-3
refs="$(git -C "$work/remoto.git" for-each-ref --format='%(refname)' | tr '\n' ' ')"
[ "$refs" = "refs/heads/develop refs/heads/fase-2/hito-3 " ] || { echo "FALLO: refs subidas: $refs" >&2; fails=1; }

mkdir "$repo/.reviews/run/x"; pushes="$(grep -c 'lefthook run pre-push' "$repo/calls")"
(cd "$repo" && PATH="$repo/bin:$PATH" bash scripts/task.sh __job .reviews/run/x fase-2/hito-3 do_pr) > "$work/out" 2>&1 || true
if grep -q "no lo ha autorizado" "$work/out" && [ "$(grep -c 'lefthook run pre-push' "$repo/calls")" = "$pushes" ]; then
  echo "ok: por la entrada interna tampoco se sube sin permiso"; else echo "FALLO: entrada interna" >&2; fails=1; fi
rm -r "$repo/.reviews/run/x"
grep "gitleaks stdin" "$repo/calls" | grep -q -- "--ignore-gitleaks-allow" || { echo "FALLO: el texto del PR no se analiza" >&2; fails=1; }
expect "el permiso sirve una vez" 1 "no lo ha autorizado" pr fase-2/hito-3
task allow-pr fase-2/hito-3; echo https://example.invalid/7 > "$repo/fake-pr"
expect "un PR abierto a develop se reutiliza" 0 "PR ya abierto" pr fase-2/hito-3
grep -q "gh pr list --head fase-2/hito-3 --base develop --state open" "$repo/calls" || { echo "FALLO: no filtra el PR" >&2; fails=1; }

# Al actualizar un PR, GitHub sigue dando un momento los checks del commit anterior, o ninguno: solo
# cuenta lo que dice del commit subido.
export CI_PAUSE=0
git -C "$repo" rev-parse HEAD > "$repo/fake-head"
printf '%s\n' PENDING PENDING FAILURE > "$repo/fake-ci"
expect "la CI del commit anterior no cuenta como la del subido" 1 "no está en verde" ci fase-2/hito-3
printf '%s\n' NONE PENDING PENDING SUCCESS > "$repo/fake-ci"
expect "espera a que GitHub registre los del subido" 0 "CI en verde" ci fase-2/hito-3
echo NONE > "$repo/fake-ci"
expect "si no los registra, no hay CI en verde" 1 "no ha registrado" ci fase-2/hito-3
echo SUCCESS > "$repo/fake-ci"; touch "$repo/fake-down"
expect "si GitHub no responde, lo dice" 1 "GitHub no responde" ci fase-2/hito-3
rm "$repo/fake-down"; git -C "$repo" rev-parse HEAD~1 > "$repo/fake-head"
expect "si el PR está en otro commit, tampoco" 1 "cambió" ci fase-2/hito-3
git -C "$repo" commit -q --allow-empty -m "sin subir"
expect "ni vale para commits sin subir" 1 "sin subir" ci fase-2/hito-3
unset CI_PAUSE

new_repo
echo 'sleep 60' > "$repo/fake-slow"
sed -i '2i[ -f fake-slow ] \&\& . ./fake-slow' "$repo/bin/docker"
got=0; (cd "$repo" && PATH="$repo/bin:$PATH" TASK_WAIT=1 bash scripts/task.sh check F2-T13) > "$work/out" 2>&1 || got=$?
[ "$got" = 75 ] && echo "ok: lo largo sale con 75" || { echo "FALLO: salida $got, se esperaba 75" >&2; fails=1; }
pid="$(cat "$repo/.reviews/run/check.F2-T13.job/pid")"
rm "$repo/fake-slow"
expect "stop para lo que corre" 0 "parado: check.F2-T13" stop
sleep 1
# Sin contar los difuntos: en `dev` nadie los recoge.
if ps -o stat=,pgid= -A | grep -v '^Z' | grep -qw "$pid"; then echo "FALLO: el trabajo sigue vivo" >&2; fails=1; else echo "ok: y no queda nada"; fi

[ "$fails" = 0 ] && echo "ok: repo.task-gate"
exit "$fails"
