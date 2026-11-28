#!/bin/sh
# Builds a repo in $1: main has one console.log already; the branch adds one more, plus a TODO (warn-only Test).
set -e
cd "$1"
g() { git -c user.email=t@t -c user.name=t "$@"; }
git init -q -b main
mkdir -p .agents/tests src
cp -R "$2"/tests/. .agents/tests/
cp "$2"/agentests.config.yaml .
echo '{"warn": ["todo-needs-issue-link"], "since": {"todo-needs-issue-link": "2026-11-01T00:00:00Z"}}' > .agents/warn.json
printf 'export const old = () => {\n\tconsole.log("old");\n};\n' > src/old.ts
g add -A && g commit -qm base
git checkout -q -b feature
printf 'export const old = () => {\n\tconsole.log("old");\n};\nexport const two = 2;\n' > src/old.ts
printf 'export const pay = (n: number) => {\n\tconsole.log("paying", n);\n\treturn n;\n};\n' > src/new.ts
printf '// TODO: retry\nexport const sync = () => 1;\n' > src/sync.ts
g add -A && g commit -qm feature
