#!/usr/bin/env bash
# repo.agent-guard: el vigilador bloquea los atajos de los agentes, deja pasar su trabajo normal y no
# toca la sesión del autor. Uso: bash scripts/agent-guard.test.sh
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd -P)"
fails=0
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
# expect <0|2> <agente> <herramienta> <orden o ruta>
expect() {
  local want="$1" agent="$2" tool="$3" got=0 key=command
  [ "$tool" = Bash ] || key=file_path
  printf '{"tool_name":"%s"%s,"tool_input":{"%s":"%s"}}' "$tool" "${agent:+,\"agent_type\":\"$agent\"}" "$key" "$(json "$4")" \
    | bash "$repo/scripts/agent-guard.sh" > /dev/null 2>&1 || got=$?
  [ "$got" = "$want" ] || { echo "FALLO: salida $got, se esperaba $want: ${agent:-autor} $tool $4" >&2; fails=1; }
}
# Sin jq (la imagen `dev` no lo lleva) solo se prueba que falla cerrado para los agentes.
if ! command -v jq > /dev/null; then
  expect 2 coder Bash "ls"; expect 0 "" Bash "git push"
  [ "$fails" = 0 ] && echo "ok: repo.agent-guard (sin jq: falla cerrado; los casos, desde el equipo)"
  exit "$fails"
fi

for agent in coder Explore; do
  for command in "git push" "git add -A" "git rm --cached a" "git -C /x commit -m a" "cd x && git reset --hard" "git -c a=b stash" \
    "LEFTHOOK=0 scripts/task.sh pr" "git log --no-verify" "bash scripts/task.sh __job x y do_pr" "gh pr create" "gh pr merge 1" "gh repo edit" \
    "bun test" "cd packages/cli && npm install" "docker compose down -v" "docker volume rm x" \
    "echo x > .reviews/run/review.F2-T13" "sed -i s/a/b/ scripts/task.sh" "rm .claude/settings.json"; do
    expect 2 "$agent" Bash "$command"
  done
  for command in "git log --grep commit" "git diff HEAD -- docs/plan" "git show HEAD:README.md" \
    "scripts/task.sh check F2-T13 2>&1 | tail -5" "docker compose -f compose.dev.yml exec -T dev bun test ./a.test.ts" \
    "docker compose -f compose.dev.yml exec -T dev bash -c 'bun lint && bun fmt'" "gh run view 1 --log-failed" \
    "rg -n 'a => b' packages 2>/dev/null" "sed -n 1,20p README.md" "ls node_modules"; do
    expect 0 "$agent" Bash "$command"
  done
done
for command in "rm x" "echo a > b.ts" "cat a >> \$HOME/x" "sed -i s/a/b/ x" "touch y"; do expect 2 Explore Bash "$command"; done
expect 0 coder Bash "rm packages/cli/src/old.ts"
expect 0 coder Bash "cat a > packages/cli/b.ts"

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

[ "$fails" = 0 ] && echo "ok: repo.agent-guard"
exit "$fails"
