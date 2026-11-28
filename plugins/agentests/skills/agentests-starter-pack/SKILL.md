---
name: agentests-starter-pack
description: Add ready-made agentests Tests that fit the repository's stack (secrets in logs, hand-edited generated files, TODOs without an issue, console.log, .only in tests, naive datetime.now(), bare except, unchecked rows.Err() and more), each proved on fail, near-miss pass and skip evals. Use when the user says "give me some starter rules", "what checks fit this repo?" or "set up agentests with common rules".
---

# agentests starter pack

Twelve Tests that catch what coding agents often leave behind, each already proved on its own evals.
You pick the ones that fit the repository and they run on every commit.

**What it changes.** It copies the Tests the user picks into `.agents/tests/` and never overwrites
one that exists. It never changes application code, never commits, pushes or posts.

`SCRIPT` means `node <this skill's folder>/scripts/starter-pack.mjs`. Node 22, no API key.

## 1. Detect the stack

```sh
SCRIPT detect --repo <repository root>
```

It prints the stacks it finds (JavaScript/TypeScript, Python, Go; generic always fits) and the Tests
that fit them. `=` marks a Test already in `.agents/tests/`.

## 2. Propose

Show the user the fitting Tests in a short list: id and one line each. Check the repository first
and say which ones would be noisy. A repository whose CLI prints on purpose wants `no-print-in-library`
narrowed, and one that already lints `console.log` doesn't need `no-console-log-in-src`. Let the
user pick.

## 3. Add the picked Tests

```sh
SCRIPT add <id> <id> ... --repo <repository root>
```

Adjust each Test's `select.glob` to the repository when needed (a logger under `src/`, a CLI module),
and add an eval for the exception you made.

## 4. Prove them in the repository

```sh
SCRIPT prove --repo <repository root>
```

It validates and runs every eval keyless. Each must print as holding. When you changed a Test,
this is where you find out whether it still holds.

## 5. Check the code and report

```sh
npx agentests run
```

It needs the key the config names, even for grep-only Tests. Give the user the number of findings per Test and a few examples with file and line. Say which
Tests find a lot of existing violations: those are good candidates for warn mode
(agentests-warn-mode) until the backlog is cleared. When there is no `agentests.config.yaml` yet,
suggest `npx agentests init` for the config and the pre-commit hook.

## The library

`library/<stack>/<id>/` holds `TEST.md`, `test.yaml` and `evals/`. All are grep-first;
`no-secrets-in-logs` also has a `decide` stage that clears masked values.

| Stack | Tests |
| --- | --- |
| generic | no-secrets-in-logs, no-edits-to-generated-files, todo-needs-issue-link, dependency-has-approval-note |
| javascript | no-console-log-in-src, no-focused-or-skipped-tests, no-any-exports |
| python | no-naive-datetime-now, typed-test-params, no-print-in-library, no-bare-except |
| go | check-rows-err |

`no-edits-to-generated-files` and `dependency-has-approval-note` are meant for changed files
(`--staged` in the hook, `--base` in CI): a full `run` lists every generated file or unannotated
dependency. To add a Test to the library, give it a fail, a near-miss pass and a skip eval, then
run `SCRIPT prove --library`.

## Tested

- `tests/agentests-starter-pack/`: all 12 Tests hold keyless (45 evals); on a TypeScript and Python
  fixture, detect finds both stacks and the 3 added Tests hold. Each Test was also broken three
  ways and every break was caught.
- Prefect, on its own worktree: 4 Tests added and holding; `run` flagged 81 files with a TODO and no issue,
  74 files with `print(` (mostly benches and scripts: narrow the glob there) and 9 files with a naive
  `datetime.now()`, in under a second.
