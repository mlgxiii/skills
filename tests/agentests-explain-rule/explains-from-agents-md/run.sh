#!/bin/sh
# Explains a finding line for a Test with no PROVENANCE.md: the source must be found in AGENTS.md.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
E="node $HERE/../../../plugins/agentests/skills/agentests-explain-rule/scripts/explain.mjs"
d=$(mktemp -d)
cp -R "$HERE/fixtures/repo/." "$d/"
cd "$d"
g() { git -c user.email=t@t -c user.name=t "$@"; }
git init -q && g add -A && g commit -qm 'Add the acme Tests'
printf '\n' >> .agents/tests/no-print/TEST.md && g commit -qam 'Tune no-print'
cp "$HERE/fixtures/overrides.jsonl" .agents/overrides.jsonl
$E --audit "$HERE/fixtures/audit" 'src/acme/math.py  no-print/no-print-call  Use log() from acme.log instead of print().' | tee out.txt
grep -q 'src/acme/math.py:5  print("adding")' out.txt
grep -q '`AGENTS.md:3`' out.txt
grep -q 'Near misses' out.txt
grep -q 'print-in-main-block-pass' out.txt
grep -q 'Tune no-print' out.txt
grep -q '1 recorded in `.agents/overrides.jsonl`' out.txt
grep -q '1 violation(s) and 1 false alarm(s)' out.txt
echo 'RESULT: rule, AGENTS.md source, evals, history, 1 override and 1 violation shown'
