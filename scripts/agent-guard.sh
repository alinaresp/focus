#!/usr/bin/env bash
# El vigilador: hook PreToolUse de Claude Code (.claude/settings.json) que mira cada orden de los agentes
# `Explore` y `coder` antes de ejecutarla. No usa ningún modelo, así que no gasta tokens. A la sesión del
# autor solo le niega darse permiso para un PR. Frena descuidos y atajos, no a un atacante: lo que decide es scripts/task.sh.
# Sale con 0 (sigue) o 2 (bloqueado; el agente lee el motivo). Tests: scripts/agent-guard.test.sh.
set -uo pipefail

input="$(cat)"
block() { echo "Vigilador: $*" >&2; exit 2; }
if ! command -v jq > /dev/null; then
  case "$input" in *'"agent_type"'*) block "falta jq en el equipo; avisa al autor" ;; *) exit 0 ;; esac
fi
field() { jq -r "$1 // empty" <<< "$input"; }

# El permiso para subir lo da el autor en su terminal, nunca un agente: tampoco la sesión principal.
if [ "$(field .tool_name)" = Bash ] && field .tool_input.command | grep -E 'allow-pr|pr-allowed' > /dev/null; then
  block "el permiso del PR solo lo da el autor, en su terminal: scripts/task.sh allow-pr <rama>"
fi
case "$(field .tool_name)" in
  Edit | Write | NotebookEdit)
    case "$(realpath -m -- "$(field '.tool_input.file_path // .tool_input.notebook_path')")" in
      */.reviews/run/*) block "lo que hay en .reviews/run solo lo escribe scripts/task.sh" ;;
    esac
    ;;
esac
agent="$(field .agent_type)" || exit 0
case "$agent" in Explore | coder) ;; *) exit 0 ;; esac
repo="$(cd "$(dirname "$0")/.." && pwd -P)"

case "$(field .tool_name)" in
  Bash)
    command="$(field .tool_input.command)"
    has() { grep -qE -- "$1" <<< "$command"; }
    start='(^|[;&|(`]|\b(then|do|else)) *'
    has "\\bgit( +-[^ ]+( +[^ -][^ ]*)?)* +(add|rm|mv|apply|am|update-index|read-tree|commit|push|reset|clean|stash|rebase|merge|checkout|switch|restore|update-ref|config|tag|cherry-pick|revert)\\b" \
      && block "git solo de lectura; el commit y el push van por scripts/task.sh"
    has '\b__job\b' && block "los pasos se lanzan con scripts/task.sh <paso>"
    has '--no-verify|LEFTHOOK=|core\.hooksPath' && block "los hooks no se saltan"
    if has "${start}gh\\b" && ! has "${start}gh +(run +(view|list)|pr +(view|checks|diff))\\b"; then
      block "gh solo de lectura; el PR va por scripts/task.sh pr"
    fi
    if ! has 'docker +compose|scripts/' && has "${start}(sudo|bun|bunx|npm|npx|pnpm|yarn|node|psql)\\b"; then
      block "eso corre en el contenedor: docker compose -f compose.dev.yml exec -T dev …"
    fi
    has 'docker +compose.* down\b|docker +(volume|system) +(rm|prune)' && block "no se borra el entorno del autor"
    has '(>|\btee\b|\bsed +-i|\brm\b|\bmv\b|\bcp\b).*(scripts/(task|agent-guard)|\.claude/|\.reviews/run|lefthook\.yml|\.gitleaks\.toml)' \
      && block "los agentes no cambian su propia puerta"
    if [ "$agent" = Explore ]; then
      has "${start}(rm|mv|cp|tee|touch|mkdir|truncate|dd|chmod|ln|sed +-i)\\b" && block "Explore es de solo lectura"
      has '[^0-9&=-]>{1,2} *[A-Za-z./~$"]' && ! has '> */dev/null' && block "Explore es de solo lectura"
    fi
    ;;
  Edit | Write | NotebookEdit)
    [ "$agent" = Explore ] && block "Explore es de solo lectura"
    path="$(realpath -m -- "$(field '.tool_input.file_path // .tool_input.notebook_path')")"
    case "$path" in
      "$repo"/.reviews/pr-*.md | "$repo"/.git/F*.msg) ;;
      "$repo"/scripts/task.sh | "$repo"/scripts/agent-guard.sh | "$repo"/.claude/* | "$repo"/.reviews/* | "$repo"/.git/* \
        | "$repo"/lefthook.yml | "$repo"/.gitleaks.toml) block "los agentes no cambian su propia puerta" ;;
      "$repo"/.env | "$repo"/.env.local) block "las variables de entorno son del autor" ;;
      "$repo"/* | /tmp/*) ;;
      *) block "fuera del repo no se escribe" ;;
    esac
    ;;
esac
exit 0
