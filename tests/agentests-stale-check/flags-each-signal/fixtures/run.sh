#!/bin/sh
# Builds a fixture repo with six Tests and dated commits, then runs the stale check as of 2026-11-28.
set -e
S="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
d=$(mktemp -d)
cd "$d"
git init -q -b main
git config user.email t@t
git config user.name t
at() { GIT_AUTHOR_DATE="$1T12:00:00Z" GIT_COMMITTER_DATE="$1T12:00:00Z" git commit -qm "$2"; }
mk() { # id glob grep failfile failtext rule
	mkdir -p .agents/tests/$1/evals/bad/$(dirname "$4")
	printf '# %s\n\nFrom `AGENTS.md`:\n\n> %s\n' "$1" "$6" > .agents/tests/$1/TEST.md
	printf "version: 1\nid: %s\ntitle: %s\ndescription: fixture rule\nselect:\n  glob: '%s'\nassert:\n  - id: main\n    description: fixture\n    error: fixture\n    grep: '%s'\n" "$1" "$1" "$2" "$3" > .agents/tests/$1/test.yaml
	echo 'expect: fail' > .agents/tests/$1/evals/bad/eval.yaml
	printf '%s\n' "$5" > .agents/tests/$1/evals/bad/$4
}
cat > AGENTS.md <<'X'
# Rules
- Use the project logger, never console.log in application code.
- Never read process.env outside the config module.
- Never call the payments API directly, go through the billing client.
- Legacy widgets must not use jQuery.
- Dates are always formatted with the shared formatter helper.
- Never use eval in application code at all.
X
mkdir -p src lib
echo 'export const a = 1;' > src/a.js
mk fresh-rule 'src/**/*.js' 'console\.log\(' src/x.js 'console.log(1)' 'Use the project logger, never console.log in application code.'
mk edited-rule 'src/**/*.js' 'process\.env\.' src/x.js 'const k = process.env.KEY' 'Never read process.env outside the config module.'
mk rule-gone 'src/**/*.js' 'fetch\(.payments' src/x.js 'fetch("payments/charge")' 'Never call the payments API directly, go through the billing client.'
mk dead-glob 'legacy/**/*.js' '\$\(' legacy/w.js '$(".w")' 'Legacy widgets must not use jQuery.'
mk blind-grep 'src/**/*.js' 'formatDate\(' src/x.js 'd.toLocaleDateString()' 'Dates are always formatted with the shared formatter helper.'
mk quiet-rule 'src/**/*.js' '\beval\(' src/x.js 'eval(code)' 'Never use eval in application code at all.'
git add -A && at 2025-01-10 "rules and tests"
echo 'eval(userCode);' > src/old.js && git add -A && at 2025-03-01 "old eval"
echo 'console.log("debug");' > src/b.js && git add -A && at 2026-10-01 "debug log"
echo 'const k = process.env.KEY;' > src/c.js && git add -A && at 2026-10-02 "env read"
echo 'fetch("payments/refund");' > src/d.js && git add -A && at 2026-10-03 "refund"
echo 'formatDate(d); // via helper' > src/e.js && git add -A && at 2026-10-04 "dates"
printf '\nException: the CLI entry point may read process.env.\n' >> .agents/tests/edited-rule/TEST.md && git add -A && at 2026-10-05 "edit rule text only"
sed -i.bak '/payments API/d' AGENTS.md && rm AGENTS.md.bak && git add -A && at 2026-10-06 "drop payments rule"
set +e
node "$S" check --repo . --months 6 --now 2026-11-28T00:00:00Z
echo "exit $?"
