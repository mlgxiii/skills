#!/bin/sh
# The author check on PRs with no GitHub: body markers and the PR's own commits, read from a JSON file.
set -e
F=$(cd "$(dirname "$0")" && pwd)
S="$F/../../../../plugins/agentests/skills/agentests-audit/scripts/audit.mjs"
out=$(node "$S" classify --input "$F/prs.json" --agents acme-coder)
echo "$out"
want='cursor-body  agent  cursor  body marker
codex-assisted  agent  codex  body marker
cursor-position  person
agent-commit  agent  mastra-platform  commit co-author
renovate-commit  person
named-agent-commit  agent  acme-coder  commit co-author'
[ "$(echo "$out" | head -6)" = "$want" ] && echo 'types and reasons: ok'
