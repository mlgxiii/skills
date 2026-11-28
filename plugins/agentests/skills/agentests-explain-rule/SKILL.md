---
name: agentests-explain-rule
description: Explain one agentests Test, or the finding that blocked a commit. Shows the rule, where it came from (PROVENANCE.md or the matching line in AGENTS.md or CLAUDE.md), its evals as examples, when it last changed, overrides recorded against it, and recent violations. Read-only. Use when the user asks "why does this rule exist?", "why was I blocked?", "what does no-print check?".
---

# agentests explain rule

Tells the user what a rule asks for, where it came from, and how it has played out, from one Test id or one finding line.

Read-only: it changes nothing and calls no model. Never push or post anything.

`SCRIPT` below means `node <this skill's folder>/scripts/explain.mjs`. It needs Node 22+ and a repository with
`.agents/tests/`. It uses the repository's `node_modules/agentests`, or installs agentests into a temp folder
outside the repo.

## 1. Find what to explain

Take the Test id, `test/assertion`, or the whole finding line the hook printed:
`<path>  <test>/<assertion>  <error>`. If the user only describes the rule, run `npx agentests list` and pick
the Test that matches.

## 2. Run it

```sh
SCRIPT '<test-id | test/assertion | finding line>'
```

Add `--audit <folder>` when an agentests audit or PR review output exists (a folder with `candidates.json` or
`review.json`). `--tests DIR` reads Tests from another folder.

It prints, in sections:

- **Why you were blocked** (finding line only): the error, and the lines in the file that match the check.
- **The rule**: the Test's `TEST.md`.
- **How it is checked**: the files it covers, each assertion, whether a grep or a model decides, and the error.
- **Where it came from**: `PROVENANCE.md` if the Test has one. Otherwise the closest lines in `AGENTS.md`,
  `CLAUDE.md` and similar files, with file and line.
- **Examples**: the evals, grouped as fails, near misses (a `pass` eval the grep still matches), passes and
  skipped, each with the line that matters.
- **History**: the last 5 commits that changed the Test.
- **Overrides**: false alarms recorded in `.agents/overrides.jsonl` for this Test.
- **Recent violations**: from `--audit`, the violations and false alarms judged for this Test.

## 3. Answer the user

Answer their question first, in two or three sentences: what the rule asks, why it exists (quote the source
line), and, for a block, what in their file breaks it. Use one fail and one near miss from the evals to show
the line between allowed and not allowed.

Mention overrides and recent violations when they matter. Several overrides on one Test means its check is
too broad: say so and suggest tuning it. Never change the Test yourself.

If "Where it came from" found no source, say the rule has no written origin in the repo.

## Tested

- `tests/agentests-explain-rule/explains-from-agents-md/`: a fixture repo with a Test that has no
  PROVENANCE.md. From a finding line it found `src/acme/math.py:5`, traced the rule to `AGENTS.md:3`, listed
  the `__main__` eval as a near miss, showed 2 commits, 1 of 2 overrides, and 1 violation and 1 false alarm from
  an audit file.
- Prefect's `no-deferred-imports` and `tests-fully-typed` (optional run, with the Prefect audit): PROVENANCE
  reasons shown per eval, 3 near misses, and the audit's violations, including #24080's `import dateutil.rrule`.
