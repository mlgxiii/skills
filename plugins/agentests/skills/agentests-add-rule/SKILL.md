---
name: agentests-add-rule
description: Turn one rule your coding agent keeps breaking into an agentests Test, prove it on fail, pass and skip evals, break it once on purpose to show the evals catch it, then check the code and report each file and line. Use when the user says "make this a rule", "write an agentests Test for X", "stop the agent doing X again" or "check the codebase for X".
---

# agentests add-rule

One rule becomes one Test in `.agents/tests/<id>/`. You prove it, break it once, then check the code
with it and report every file and line that breaks the rule.

**What it never does.** It never changes application code: a Test only reports. It writes only
`.agents/tests/<id>/`, in the repository the user pointed at. It never commits, pushes or posts.

`SCRIPT` means `node <this skill's folder>/scripts/add-rule.mjs`. It needs Node 22 and no API key.
It runs keyless by default: `decide` and `reason` are removed in a temporary copy, so no model is
called. Add `--keys` to run the Tests as written, with the keys from the repository's `.env`.

## 1. Pin down the rule

Write it as one testable sentence: "Database queries only happen in `src/lib/server/repositories/`".
If the source is vague ("write clean code"), ask for the behaviour or say it can't be tested. Test
what the user asked. If the source rule is wider, offer the rest as a second Test.

## 2. Look at the repository

Find the files the rule covers and its exceptions. Keep one real violation and one real compliant
file if you find them: they make the best evals.

## 3. Write the Test

```sh
npx agentests compile <id>
```

Follow the prompt it prints. Write `PROVENANCE.md` with where the rule came from (file and line, or
the review comment). Give it at least one `fail` eval, one near-miss `pass` (looks like a violation,
is allowed) and one `skip` (a file outside the rule). `reference.md` has the grep and glob details
that trip people up.

## 4. Prove it

```sh
SCRIPT prove <id>
```

It validates, then runs every eval. A grep-only Test must match all of them. A Test with model
stages must still fail every `fail` eval and skip every `skip` eval; the near misses grep flags are
listed for the model to judge. Repeat until it prints `Every Test holds.` Fix the Test, never the
labels, unless the user agrees a label was wrong.

## 5. Break it once on purpose

```sh
SCRIPT break <id>
```

It runs the evals on three broken copies: greps that never match, `select` removed, greps that match
everything. Each break must make an eval stop matching. When one goes unnoticed, add the eval it
would get wrong and prove again.

## 6. Check the code

```sh
SCRIPT run <id>              # every file
SCRIPT run <id> --changed    # or --staged, or --base origin/main
```

Each finding prints as `<file>:<line>  <test>/<assertion>  <error>`. Until agentests prints lines
itself, `add-rule.mjs` adds them from the grep matches. Keyless, a finding of a Test with model
stages is marked `grep candidate`: read the line and judge it, or rerun with `--keys`.

## 7. Report

Give the rule, the Test's path, `prove` (N/N evals), `break` (3/3 caught), and each finding with its
file and line. Say what you didn't run. Suggest committing the Test and `npx agentests init` for the
pre-commit hook. Do neither unless asked.

## Rules

- Never say an eval passed unless you ran it and saw the output.
- Never weaken a check or delete an eval to get green.
- One rule per Test. No scripts inside `.agents/tests/`.

## Tested

- `tests/agentests-add-rule/`: the no-db example holds 3/3 and its old version fails 1/3; a leading
  `!` glob is refused; the logger rule holds 3/3, all 3 breaks are caught, and `run` reports exactly
  `src/pay.ts:2`.
- Prefect, on its own worktree: `no-naive-now` proves 6/6 keyless, 3/3 breaks caught, 0 findings at
  HEAD. One naive `datetime.now()` added to `src/prefect/flows.py` was reported at line 3724.
