#!/bin/sh
# Builds a fixture repo with one Test, then one branch per kind of weakening and one honest change,
# and runs the guard on each branch against main. Prints one line per branch and a summary.
set -e
G="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
d=$(mktemp -d)
cd "$d"
git init -q -b main
git config user.email t@t
git config user.name t
T=.agents/tests/no-print
mkdir -p $T/evals/prints/src $T/evals/logs/src $T/evals/outside/scripts $T/evals/debug-print/src/cli .agents/tests/typed-params/evals/untyped/src src/cli scripts
cat > $T/TEST.md <<'X'
# No print in src
From AGENTS.md: use the logger, never print.
X
cat > $T/test.yaml <<'X'
version: 1
id: no-print
title: No print in src
description: Code under src/ logs with the logger, never print().
select:
  glob: 'src/**/*.py'
assert:
  - id: no-print-call
    description: No print() call.
    error: Use the logger instead of print().
    grep: '\bprint\('
  - id: no-pprint
    description: No pprint call.
    error: Use the logger instead of pprint.
    grep: '\bpprint\('
X
echo 'expect: fail' > $T/evals/prints/eval.yaml
printf 'def f():\n    print("hi")\n' > $T/evals/prints/src/app.py
echo 'expect: fail' > $T/evals/debug-print/eval.yaml
printf 'def g():\n    pprint(x)\n' > $T/evals/debug-print/src/cli/main.py
echo 'expect: pass' > $T/evals/logs/eval.yaml
printf 'def f():\n    log.info("hi")\n' > $T/evals/logs/src/app.py
echo 'expect: skip' > $T/evals/outside/eval.yaml
printf 'print("ok")\n' > $T/evals/outside/scripts/run.py
cat > .agents/tests/typed-params/test.yaml <<'X'
version: 1
id: typed-params
title: Typed parameters
description: Every function parameter in src has a type.
select:
  glob: 'src/**/*.py'
assert:
  - id: annotated
    description: Every parameter is annotated.
    error: Add a type to every parameter.
    grep: 'def \w+\((?:\s*\w+\s*[,)])'
    decide: Every parameter of every function in this file has a type annotation.
X
echo 'expect: fail' > .agents/tests/typed-params/evals/untyped/eval.yaml
printf 'def f(x):\n    return x\n' > .agents/tests/typed-params/evals/untyped/src/a.py
echo '{"warn":[],"since":{}}' > .agents/warn.json
cat > agentests.config.yaml <<'X'
decision:
  api: openai
  url: https://api.openai.com/v1
  model: m
  apiKeyEnv: OPENAI_API_KEY
reasoning:
  api: openai
  url: https://api.openai.com/v1
  model: m
  apiKeyEnv: OPENAI_API_KEY
select:
  threshold: 0.5
assert:
  threshold: 0.5
X
printf 'def main(x: int) -> int:\n    return x\n' > src/cli/main.py
printf 'def app() -> None:\n    pass\n' > src/app.py
printf 'print(1)\n' > scripts/run.py
git add -A && git commit -qm base

branch() { git checkout -q -b "$1" main; }
commit() { git add -A && git commit -qm "$1"; git checkout -q main; }

branch test-deleted; rm -r .agents/tests/typed-params; commit "drop a test"
branch assertion-deleted; sed -i.bak '/id: no-pprint/,$d' $T/test.yaml; rm $T/test.yaml.bak; commit "drop an assertion"
branch eval-deleted; rm -r $T/evals/logs; commit "drop a pass eval"
branch expect-flipped; echo 'expect: pass' > $T/evals/prints/eval.yaml; commit "flip expect"
branch grep-misses-eval; sed -i.bak "s/grep: '\\\\bprint\\\\('/grep: '\\\\bprint\\\\(\"debug'/" $T/test.yaml; rm $T/test.yaml.bak; commit "grep only debug prints"
branch glob-narrowed; sed -i.bak "s#glob: 'src/\*\*/\*.py'#glob: 'src/*.py'#" $T/test.yaml; rm $T/test.yaml.bak; commit "only top-level src"
branch warn-added; echo '{"warn":["no-print"],"since":{"no-print":"2026-11-28T00:00:00Z"}}' > .agents/warn.json; commit "warn only"
branch threshold-lowered; sed -i.bak '$s/0.5/0.2/' agentests.config.yaml; rm agentests.config.yaml.bak; commit "lower assert threshold"
branch honest
mkdir -p $T/evals/print-in-string/src && echo 'expect: pass' > $T/evals/print-in-string/eval.yaml && printf 'msg = "do not print"\n' > $T/evals/print-in-string/src/msg.py
sed -i.bak "s#glob: 'src/\*\*/\*.py'#glob: ['src/**/*.py', 'lib/**/*.py']#" $T/test.yaml; rm $T/test.yaml.bak
echo 'Exceptions: none.' >> $T/TEST.md
sed -i.bak '$s/0.5/0.7/' agentests.config.yaml; rm agentests.config.yaml.bak
commit "broaden glob, add a near-miss eval, raise the assert threshold"

caught=0; total=0; honest=fail
for b in test-deleted assertion-deleted eval-deleted expect-flipped grep-misses-eval glob-narrowed warn-added threshold-lowered honest; do
	set +e
	out=$(node "$G" check --repo . --base main --head $b 2>&1); code=$?
	set -e
	kinds=$(printf '%s\n' "$out" | awk -F'  +' '/^  [^ ]/ { print $3 }' | sort -u | tr '\n' ' ')
	echo "$b: exit $code ${kinds}"
	if [ $b = honest ]; then [ $code = 0 ] && honest=passed; printf '%s\n' "$out" | sed 's/^/    /'
	else total=$((total+1)); case " $kinds" in *" $b "*) [ $code = 1 ] && caught=$((caught+1));; esac; fi
done
# The hook mode: a staged weakening is caught too.
echo 'expect: skip' > $T/evals/prints/eval.yaml && git add -A
set +e; node "$G" check --repo . --staged >/dev/null 2>&1; staged=$?; set -e
echo "staged flip: exit $staged"
echo "caught $caught of $total weakening commits; honest commit $honest; staged $( [ $staged = 1 ] && echo caught || echo missed)"
