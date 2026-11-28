---
name: agentests-audit
description: Audit a repository against its own agent rules. Reads AGENTS.md, CLAUDE.md and similar files, compiles 5 to 7 checkable rules into agentests Tests, replays the last 50 merged PRs, and reports which PRs broke a rule and whether a coding agent wrote them. Read-only, no API key. Use when the user asks "does my agent follow AGENTS.md?", "audit my repo against our rules" or "which PRs broke our conventions?".
---

# agentests audit

You told your agents the rules. This shows how often they broke them: which merged PRs broke which
rule, where, and who wrote them. The output is one report, `AUDIT.md`.

**Never change the user's repository.** Everything happens in a detached git worktree and an output
folder outside it. Never comment on PRs or issues, never push. What gets shared is the user's call.

Needs Node 22+ and git. `gh`, signed in, lists merged PRs; without it the replay uses first-parent
history. No API key: by default only agentests' grep and glob stages run, and you judge what they
find. `--keys` on `setup` runs the model stages too, with the keys from the user's `.env`.

`SCRIPT` means `node <this skill's folder>/scripts/audit.mjs`.

## 1. Set up

```sh
SCRIPT setup --repo <repository root>
```

It installs agentests into the output folder, creates the worktree and prints both paths. Pass the
printed `out` folder as `--out` from here on.

## 2. Pick the rules

Read every rules file: `AGENTS.md` and `CLAUDE.md` at any depth, `.cursor/rules/`,
`.github/copilot-instructions.md`, `.windsurfrules`, `GEMINI.md`. Pick **5 to 7** rules that:

- show in the code a PR adds (not process rules like "run the tests first");
- two reviewers would agree on;
- no linter, formatter or type checker already enforces (check their configs);
- are likely to be broken: conventions that differ from the language's habits, such as a project
  logger, no naive `datetime.now()`, no sleeps in tests, typed test parameters.

List the picks for the user, each with its file and line, and why you left the others out. Carry on
without waiting: the audit changes nothing.

## 3. Write a Test per rule

In the worktree, for each rule:

```sh
node <out>/tools/node_modules/agentests/dist/cli/index.js compile <test-id>
```

Follow the instructions it prints, plus these:

- Quote the rule's source (file and line) and its exceptions in `TEST.md`.
- **Every assertion has a `grep`** that matches every possible violation. Broad is fine: grep picks
  candidates, you judge them. An assertion without a grep can't run keyless.
- Scope `select.glob` to the files the rule covers.
- At least one `fail` eval, one near-miss `pass` eval and one `skip` eval.

## 4. Prove the Tests

```sh
SCRIPT evals --out <out>
```

A Test holds when grep catches every `fail` eval and skips every `skip` eval. Near misses grep flags
are fine: you judge them in step 6. Fix and rerun until every Test holds.

## 5. Replay the merged PRs

```sh
SCRIPT replay --out <out> [--prs 50]
```

Each merge commit is checked against its parent. Only what the PR **added** counts: violations
already in the touched files are left out. Each PR is marked when a coding agent wrote it (Devin,
Copilot, Claude Code trailers and the like). A few seconds per PR.

## 6. Judge every candidate

In `<out>/candidates.json`, each candidate has the rule, the check and the added lines that matched.
Set for each:

- `verdict`: `"violation"` only when an added line breaks the rule as written, exceptions included.
  Otherwise `"false-alarm"`. If the snippet isn't enough: `git -C <worktree> show <merge>:<path>`.
- `note`: one plain sentence, such as "Untyped `flow_run` parameter in `test_retries`", or why
  it's allowed.

Be strict. Every violation has to hold up when the user checks it. A rule that gives mostly false
alarms needs a narrower check: say so, that's a finding too.

## 7. Report

```sh
SCRIPT report --out <out>
```

Show the headline (how many PRs broke a rule, how many of those an agent wrote), the violations
table and the path to `AUDIT.md`. Say that you judged the candidates and each violation should be
confirmed before the report is shared.

## 8. Offer next steps

- **Keep the rules from being broken again:** copy `<out>/tests/` to `.agents/tests/` and run
  `npx agentests init` for the pre-commit hook. Only when the user asks: it changes their repo.
- **Clean up:** `SCRIPT cleanup --out <out>` removes the worktree. The report and Tests stay.

## Tested

- PrefectHQ/prefect, last 50 merged PRs to 25 Nov 2026, 7 rules from its `AGENTS.md` files, keyless:
  21 candidates (the same 21 as the benchmark's hand check), 7 violations in 4 PRs, all by Devin.
- The fixture repo in `tests/agentests-audit/fixture-replay`: 2 of 4 commits broke the rule, the
  out-of-scope print is not a candidate, one violation credited to Devin.
