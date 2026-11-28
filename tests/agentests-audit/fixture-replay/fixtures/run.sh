#!/bin/sh
# Audits a fixture repo end to end, keyless: setup, evals, replay, judging, report.
# Set AGENTESTS_DIR to a local agentests install to skip the npm download.
set -e
F=$(cd "$(dirname "$0")" && pwd)
S="$F/../../../../plugins/agentests/skills/agentests-audit/scripts/audit.mjs"
t=$(mktemp -d); repo="$t/repo"; out="$t/out"
sh "$F/build-repo.sh" "$repo" >/dev/null
if [ -n "${AGENTESTS_DIR:-}" ]; then mkdir -p "$out/tools/node_modules"; ln -s "$AGENTESTS_DIR" "$out/tools/node_modules/agentests"; fi
node "$S" setup --repo "$repo" --out "$out" >/dev/null 2>&1
cp -R "$F/tests/." "$out/worktree/.agents/tests/"
node "$S" evals --out "$out"
node "$S" replay --out "$out" | tail -1
# The agent's rule list (step 2): the fixture AGENTS.md has one rule, and the audit checks it.
printf '[{"source":"AGENTS.md:3","text":"Code under src/ never calls print().","status":"checked"}]\n' > "$out/rules.json"
# The agent's judging step: every candidate here is a real print() call.
node -e 'const fs=require("fs");const f=process.argv[1];const d=JSON.parse(fs.readFileSync(f));for(const c of d.candidates){c.verdict="violation";c.note="print() call"}fs.writeFileSync(f,JSON.stringify(d))' "$out/candidates.json"
node "$S" report --out "$out" >/dev/null
head -7 "$out/AUDIT.md"
grep -c '| no-print |' "$out/AUDIT.md" | sed 's/^/violation rows: /'
node "$S" cleanup --out "$out" >/dev/null
rm -rf "$t"
