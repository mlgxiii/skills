#!/bin/sh
# A fixture repo with a base branch and a PR branch: the PR adds two violations, touches a file with an old
# one, and main moves on with a violation of its own after the branch point. Only the PR's two count.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
R="node $HERE/../../../plugins/agentests/skills/agentests-pr-review/scripts/review.mjs"
d=$(mktemp -d)
mkdir -p "$d/repo" && cp -R "$HERE/fixtures/repo/." "$d/repo/"
cd "$d/repo"
g() { git -c user.email=t@t -c user.name=t "$@"; }
git init -q -b main && g add -A && g commit -qm base
git checkout -q -b feature && cp -R "$HERE/fixtures/pr/." . && g add -A && g commit -qm 'Add report'
git checkout -q main && cp -R "$HERE/fixtures/main-later/." . && g add -A && g commit -qm 'Add other'
$R check --head feature --base main --out "$d/out"
# Judge: both candidates are real violations.
node -e 'const f=process.argv[1]; const d=require(f); for (const c of d.candidates) c.verdict="violation"; require("fs").writeFileSync(f, JSON.stringify(d));' "$d/out/review.json"
$R draft --out "$d/out" > "$d/draft.txt"
cat "$d/draft.txt"
test "$(git rev-parse --abbrev-ref HEAD)" = main
grep -q 'This change adds 2 violations' "$d/draft.txt"
grep -q '`src/acme/report.py:5`' "$d/draft.txt"
grep -q '`tests/test_report.py:9`' "$d/draft.txt"
! grep -q 'other.py\|math.py\|sleep(0)' "$d/draft.txt"
echo 'RESULT: 2 added violations drafted, pre-existing and base-only left out'
