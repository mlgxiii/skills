#!/bin/sh
# Keyless audit of the author-type fixture: classification, the swap case and a message rule.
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
node "$S" replay --out "$out" --agents acme-coder | tail -2
printf '[{"source":"AGENTS.md:3","text":"No print() under src/.","status":"checked"},{"source":"AGENTS.md:4","text":"No AI attribution lines.","status":"checked"},{"source":"AGENTS.md:5","text":"Run the tests before you push.","status":"process"}]\n' > "$out/rules.json"
# Every candidate here is a real violation. Then check who got which type and which PRs gave candidates.
node -e '
const fs = require("fs");
const f = process.argv[1];
const d = JSON.parse(fs.readFileSync(f));
for (const c of d.candidates) { c.verdict = "violation"; c.note = c.kind === "message" ? "Claude trailer" : "print() call"; }
fs.writeFileSync(f, JSON.stringify(d));
const type = Object.fromEntries(d.prs.map((p) => [p.author, p.type + (p.agent ? ":" + p.agent : "")]));
const want = { "openhands-release-bot[bot]": "bot", "sentry-junior[bot]": "agent:sentry-junior", carol: "agent:claude", dave: "person", erin: "person", "renovate[bot]": "bot", "acme-coder": "agent:acme-coder" };
const by = (a) => d.candidates.filter((c) => d.prs.find((p) => p.merge === c.merge).author === a).map((c) => c.kind).join(",");
const got = { types: type, sentry: by("sentry-junior[bot]"), carol: by("carol"), dave: by("dave"), erin: by("erin") };
const ok = Object.entries(want).every(([k, v]) => type[k] === v) && got.sentry === "new" && got.carol === "message" && got.dave === "new" && got.erin === "";
console.log(ok ? "authors, swap and message rule: ok" : "unexpected: " + JSON.stringify(got));
process.exit(ok ? 0 : 1);
' "$out/candidates.json"
node "$S" report --out "$out" >/dev/null
sed -n '3,7p' "$out/AUDIT.md"
grep "^Agent PRs by reason" "$out/AUDIT.md"
node "$S" cleanup --out "$out" >/dev/null
rm -rf "$t"
