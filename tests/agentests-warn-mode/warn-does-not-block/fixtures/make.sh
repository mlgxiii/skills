#!/bin/sh
# $1: empty folder, $2: these fixtures, $3: the skill's agentests-warn.mjs.
# A repo with one warn-mode Test (todo-needs-issue-link) and one blocking Test (no-console-log-in-src),
# then three commits through the pre-commit hook.
set -e
cd "$1"
g() { git -c user.email=t@t -c user.name=t "$@"; }
git init -q
mkdir -p .agents/tests src
cp -R "$2"/tests/. .agents/tests/
cp "$2"/agentests.config.yaml .
# The hook exactly as `agentests init` 1.0.1 writes it.
printf '#!/bin/sh\nnpx agentests run --staged\n' > .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
node "$3" install
node "$3" warn todo-needs-issue-link
g add -A && g commit -qm setup --no-verify
# Grep-only Tests: agentests only checks that the key variable is set.
export OPENAI_API_KEY=agentests-keyless
commit() { g add -A && if g commit -qm "$1" >/dev/null 2>&1; then printf '%s: committed, ' "$1"; else g reset -q; printf '%s: refused, ' "$1"; fi; }
printf '// TODO: retry\nexport const sync = () => 1;\n' > src/sync.ts
commit warn-only
printf 'export const pay = () => console.log("x");\n' > src/pay.ts
commit blocking
rm src/pay.ts
printf '// FIXME later\nexport const b = 2;\n' > src/b.ts
node "$3" promote todo-needs-issue-link >/dev/null
commit promoted
echo
cat .git/hooks/pre-commit
