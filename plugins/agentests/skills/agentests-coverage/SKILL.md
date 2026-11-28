---
name: agentests-coverage
description: Show how well each agentests Test is proven by its evals. Counts fail, pass and skip evals, finds missing near-miss and skip cases, assertions no fail eval exercises, greps that match nothing in the repo and globs that select nothing, then lists the evals to add. Read-only, no API key. Use when the user asks "how good are our Tests?", "which checks are under-tested?" or "what evals should we add?".
---

# agentests coverage

See which Tests are well proven and which evals to add to the rest.

Read-only. It never edits a Test or an eval. Write new evals only when the user asks. Never posts
anywhere.

`SCRIPT` below means `node <this skill's folder>/scripts/coverage.mjs`. It needs Node 22, and
finds agentests in the repository's `node_modules` (or installs 1.0.1 into the system temp folder).
Until agentests reports eval coverage itself, `scripts/coverage.mjs` does.

## 1. Run the report

```sh
SCRIPT report --repo . [--tests .agents/tests]
```

It runs each Test's grep and glob on its evals and on the repository's files (git-listed, or every
file when the folder is not a git repository). `--json` gives the same data as JSON.

## 2. Read the table

One row per Test:

- **fail / pass / skip**: evals per expect.
- **near-miss pass**: pass evals the grep flags. They prove the Test tells an allowed case from a
  violation. Without one, nothing shows the decide stage (or a narrow grep) clears allowed code.
- **assertions exercised**: assertions with a fail eval their own grep matches. An assertion with
  no grep can't be counted keyless and is listed as a gap.
- **files selected / files grep matches**: what the Test looks at in the repository today. A grep
  that matches nothing may mean the rule is followed, or the grep is too narrow.
- **gaps**: how many problems the section below lists.

Fail evals the Test doesn't catch, and skip evals it selects, are gaps too: run `npx agentests eval <id>`.

## 3. Add the evals

Under the table, each Test with gaps gets the evals to add. Where the repository has a matching
line, the report names it (`path:line`). Read that line and judge it: a violation becomes a `fail`
eval, an allowed case becomes a near-miss `pass` eval. A skip eval is a file outside the glob that
the grep still matches.

Write an eval as `.agents/tests/<id>/evals/<case>/eval.yaml` (`expect: fail|pass|skip`) plus the
file at its real path. Keep it to the lines that matter. Prove with `npx agentests eval <id>` and
run the report again.

## 4. Report

Give the user the table, the Tests fully covered, and the evals you suggest for the others, most
important first: fail evals that aren't caught, unexercised assertions, then missing near misses
and skip cases.

## Tested

- Fixture repo (`tests/agentests-coverage/finds-gaps`): 4 Tests. `full` had no gap; the other three
  had 2, 2 and 3, each named, with a real repo line suggested where one existed.
- Prefect's 7 Tests against the Prefect clone (5561 files, under a second, read-only): 4 fully
  covered. `no-naive-now`: both greps match nothing in the 863 files it selects, and no near miss.
  `tests-fully-typed` and `tests-mock-only-externals`: no pass eval their grep flags.
