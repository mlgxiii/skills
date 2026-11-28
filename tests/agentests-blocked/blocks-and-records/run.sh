#!/bin/sh
# Builds a fixture repo, stages a real violation, a false alarm and a file with a pre-existing match,
# then runs the skill the way an agent would after the hook blocked the commit.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
B="node $HERE/../../../plugins/agentests/skills/agentests-blocked/scripts/blocked.mjs"
d=$(mktemp -d)
cp -R "$HERE/fixtures/repo/." "$d/"
cd "$d"
git init -q && git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -qm init
cp -R "$HERE/fixtures/staged/." "$d/"
git add -A
# What the hook prints, for the grep-only Test (the other one needs a model key).
OPENAI_API_KEY=agentests-keyless node "$($B bin)" run --staged no-sleep-in-tests > hook.txt 2>&1 || true
echo '--- show --from hook output'
$B show --from hook.txt || true
echo '--- show (keyless recheck of the staged files)'
$B show > show.txt || true
cat show.txt
echo '--- false-alarm'
$B false-alarm --test no-print --assertion no-print-call --path src/acme/cli.py --reason 'print is inside the __main__ block, which the rule allows' --by agent
node -e '
const fs = require("fs");
const recs = fs.readFileSync(".agents/overrides.jsonl", "utf8").trim().split("\n").map(JSON.parse);
const r = recs[0];
const keys = Object.keys(r).join(",");
const ev = fs.readFileSync(".agents/tests/no-print/evals/near-miss-cli/eval.yaml", "utf8");
const copied = fs.existsSync(".agents/tests/no-print/evals/near-miss-cli/src/acme/cli.py");
const show = fs.readFileSync("show.txt", "utf8");
const ok = recs.length === 1 && keys === "at,test,assertion,path,reason,by" && /expect: pass/.test(ev) && copied &&
	/3 finding\(s\)/.test(show) && /6 \+     time.sleep\(2\)/.test(show) && /Already in the file before this commit/.test(show);
console.log(ok ? "RESULT: 3 findings shown, 1 pre-existing, override recorded, near-miss eval added" : "RESULT: wrong");
process.exit(ok ? 0 : 1);
'
