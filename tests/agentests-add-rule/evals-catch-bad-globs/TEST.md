---
name: evals-catch-bad-globs
skill: agentests-add-rule
description: A Test that excludes a file with a leading "!" glob is refused by validate; the same Test with an in-segment exclusion holds on its evals.
check: d=$(mktemp -d) && T=$d/.agents/tests/no-console-log && mkdir -p $T && cp {answer} $T/test.yaml && cp -R fixtures/evals $T/ && node ../../../plugins/agentests/skills/agentests-add-rule/scripts/add-rule.mjs prove --repo $d
---
## Setup
A no-console-log rule with one fail, one near-miss pass (console.log in a comment) and one skip eval. The logger may log.
## Pass
good.json excludes the logger with `src/**/!(logger).ts`: 3/3. bad.json lists `'!src/lib/logger.ts'`: agentests 1.0.1 validate refuses it (`Globs cannot start with "!"`), and prove stops there with exit 1.
