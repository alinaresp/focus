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
repo="$(cd "$(dirname "$0")/.." && pwd -P)"
# Todo en una lectura: el hook corre en cada orden. @sh entrecomilla cada valor.
eval "$(jq -r '@sh "tool=\(.tool_name // "") agent=\(.agent_type // "") command=\(.tool_input.command // "" | tostring) file=\(.tool_input.file_path // .tool_input.notebook_path // "" | tostring)"' <<< "$input" \
  || echo 'block "no entiendo la orden"')"
[ -z "$file" ] || file="$(realpath -m -- "$file")"

# El permiso para subir lo da el autor en su terminal, nunca un agente: tampoco la sesión principal.
if [ "$tool" = Bash ] && grep -E 'allow-pr|pr-allowed' <<< "$command" > /dev/null; then
  block "el permiso del PR solo lo da el autor, en su terminal: scripts/task.sh allow-pr <rama>"
fi
case "$tool" in
  Edit | Write | NotebookEdit)
    case "$file" in
      "$repo"/.reviews/run/*) block "lo que hay en .reviews/run solo lo escribe scripts/task.sh" ;;
    esac
    ;;
esac
case "$agent" in Explore | coder) ;; *) exit 0 ;; esac

case "$tool" in
  Bash)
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
    # Las rutas, desde el repo: el que está dentro de .reviews/run de otro no es la puerta de nadie.
    command="${command//"$repo/"/}"
    # Descartar la salida o llamar a un paso de la puerta no la cambia.
    command="$(sed -E 's#[0-9&]*> *(/dev/null|&[0-9])##g
      s#(^|[;&|] *)(bash +)?scripts/task\.sh +(status|red|tests-changed|check|e2e|review|commit|pr|ci|stop)\b#\1#g' <<< "$command")"
    has '(>|\btee\b|\bsed +-i|\brm\b|\bmv\b|\bcp\b).*(scripts/(task|agent-guard)|\.claude/|\.reviews/run|lefthook\.yml|\.gitleaks\.toml)' \
      && block "los agentes no cambian su propia puerta"
    if [ "$agent" = Explore ]; then
      has "${start}(rm|mv|cp|tee|touch|mkdir|truncate|dd|chmod|ln|sed +-i)\\b" && block "Explore es de solo lectura"
      has '[^0-9&=-]>{1,2} *[A-Za-z./~$"]' && block "Explore es de solo lectura"
    fi
    ;;
  Edit | Write | NotebookEdit)
    [ "$agent" = Explore ] && block "Explore es de solo lectura"
    case "$file" in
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
