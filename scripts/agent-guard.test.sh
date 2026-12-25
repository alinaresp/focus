#!/usr/bin/env bash
# repo.agent-guard: el vigilador bloquea los atajos de los agentes, deja pasar su trabajo normal y no
# toca la sesión del autor. Uso: bash scripts/agent-guard.test.sh
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd -P)"
guard="$repo/scripts/agent-guard.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fails=0
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
# expect <0|2> <agente> <herramienta> <orden o ruta>
expect() {
  local want="$1" agent="$2" tool="$3" got=0 key=command
  [ "$tool" = Bash ] || key=file_path
  printf '{"tool_name":"%s"%s,"tool_input":{"%s":"%s"}}' "$tool" "${agent:+,\"agent_type\":\"$agent\"}" "$key" "$(json "$4")" \
    | "$BASH" "$guard" > /dev/null 2>&1 || got=$?
  [ "$got" = "$want" ] || { echo "FALLO: salida $got, se esperaba $want: ${agent:-autor} $tool $4" >&2; fails=1; }
}
command -v jq > /dev/null || { echo "FALLO: falta jq" >&2; exit 1; }
# En un equipo sin jq falla cerrado para los agentes y no estorba a la sesión del autor.
mkdir "$work/bin"; ln -s "$(command -v cat)" "$(command -v sed)" "$work/bin/"
PATH="$work/bin" expect 2 coder Bash "ls"
PATH="$work/bin" expect 0 "" Bash "git push"

for agent in coder Explore; do
  for command in "git push" "git add -A" "git rm --cached a" "git -C /x commit -m a" "cd x && git reset --hard" "git -c a=b stash" \
    "LEFTHOOK=0 scripts/task.sh pr" "git log --no-verify" "bash scripts/task.sh __job x y do_pr" "gh pr create" "gh pr merge 1" "gh repo edit" \
    "bun test" "cd packages/cli && npm install" "docker compose down -v" "docker volume rm x" \
    "echo x > .reviews/run/review.F2-T13" "sed -i s/a/b/ scripts/task.sh" "sed -i 's|a|b|' scripts/task.sh" \
    "scripts/task.sh status; cp x scripts/task.sh" "scripts/task.sh check F2-T13 > scripts/agent-guard.sh" "cat x 2>&1 >> .claude/settings.json" "rm .claude/settings.json"; do
    expect 2 "$agent" Bash "$command"
  done
  for command in "git log --grep commit" "git diff HEAD -- docs/plan" "git show HEAD:README.md" \
    "scripts/task.sh check F2-T13 2>&1 | tail -5" "docker compose -f compose.dev.yml exec -T dev bun test ./a.test.ts" \
    "docker compose -f compose.dev.yml exec -T dev bash -c 'bun lint && bun fmt'" "gh run view 1 --log-failed" \
    "rg -n 'a => b' packages 2>/dev/null" "sed -n 1,20p README.md" "ls node_modules" \
    "docker compose -f compose.dev.yml exec -T dev bun test a.test.ts 2>&1 | tail -3; scripts/task.sh red F2-T13" \
    "cat scripts/x 2>/dev/null; rg -n commit-msg lefthook.yml scripts/task.sh"; do
    expect 0 "$agent" Bash "$command"
  done
done
for command in "rm x" "echo a > b.ts" "cat a >> \$HOME/x" "sed -i s/a/b/ x" "touch y"; do expect 2 Explore Bash "$command"; done
expect 0 coder Bash "rm packages/cli/src/old.ts"
expect 0 coder Bash "sed -i '/^x/d' .git/F2-T13.msg; scripts/task.sh commit F2-T13 | tail -n 15"
expect 0 coder Bash "cat a > packages/cli/b.ts"
# Lo que trae la orden es texto: leerla no la ejecuta.
expect 0 coder Bash "echo '\$(touch $work/roto)' \"; touch $work/roto; '"
printf '{"tool_name":"Bash","agent_type":"coder","tool_input":{"command":["ls","touch","%s"]}}' "$work/roto" | bash "$guard" > /dev/null 2>&1 || true
[ ! -e "$work/roto" ] || { echo "FALLO: el vigilador ejecuta la orden" >&2; fails=1; }
got=0; echo 'no es json' | bash "$guard" > /dev/null 2>&1 || got=$?
[ "$got" = 2 ] || { echo "FALLO: una entrada ilegible sale con $got" >&2; fails=1; }

expect 2 Explore Write "$repo/a.ts"
for path in "$repo/packages/cli/src/a.ts" "$repo/docs/plan/fase-2.md" "$repo/.git/F2-T13.msg" "$repo/.reviews/pr-fase-2-hito-3.md"; do
  expect 0 coder Edit "$path"
done
for path in "$repo/scripts/task.sh" "$repo/.claude/settings.json" "$repo/.reviews/run/check.F2-T13" "$repo/packages/../.claude/agents/coder.md" \
  "$repo/.git/hooks/pre-commit" "$repo/lefthook.yml" "$repo/.env" "$HOME/.bashrc"; do
  expect 2 coder Write "$path"
done
for agent in "" coder Explore general-purpose; do
  expect 2 "$agent" Bash "scripts/task.sh allow-pr fase-2/hito-3"
  expect 2 "$agent" Bash "echo fase-2/hito-3 > .reviews/run/pr-allowed"
  expect 2 "$agent" Write "$repo/.reviews/run/pr-allowed"
  expect 2 "$agent" Edit "$repo/docs/../.reviews/run/review.F2-T13"
done
# Lo demás de la sesión del autor y de otros agentes no pasa por aquí.
expect 0 "" Bash "git push"; expect 0 "" Write "$repo/.claude/settings.json"; expect 0 general-purpose Bash "git commit"

# Una copia del repo que está dentro de .reviews/run de otro se trabaja con normalidad; su puerta, no.
copy="$work/.reviews/run/copia"; mkdir -p "$copy/scripts"; cp "$repo/scripts/agent-guard.sh" "$copy/scripts/"
guard="$copy/scripts/agent-guard.sh"
expect 0 "" Write "$copy/a.ts"; expect 0 coder Edit "$copy/packages/a.ts"
expect 2 "" Write "$copy/.reviews/run/check.F2-T13"; expect 2 coder Write "$copy/scripts/task.sh"
expect 0 coder Bash "echo a > $copy/packages/a.ts"; expect 0 coder Bash "sed -i s/a/b/ $copy/docs/plan/fase-2.md"
expect 2 coder Bash "echo a > $copy/.reviews/run/check.F2-T13"; expect 2 coder Bash "rm $copy/scripts/task.sh"
expect 2 coder Bash "echo a > $work/.reviews/run/check.F2-T13"

[ "$fails" = 0 ] && echo "ok: repo.agent-guard"
exit "$fails"
