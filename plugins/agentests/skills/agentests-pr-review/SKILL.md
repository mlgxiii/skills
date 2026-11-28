---
name: agentests-pr-review
description: Review one pull request or branch against the repository's agentests Tests. Keeps only the violations the change added, not ones already in the base, and drafts a review comment in markdown with file:line, the rule and what to change. Writes it to a file and prints it; never posts. No API key needed. Use when the user says "review this PR against our rules", "does my branch break AGENTS.md?", "draft a review for PR 123".
---

# agentests PR review

Draft a review comment listing every rule violation one PR or branch adds, ready for the user to post.

**Never post, comment or push.** The draft is written to a file and printed; posting it is the user's
decision. The repository's checkout is never changed: the script reads files with `git show` and runs
agentests in its own process. It may `git fetch` a PR's commits that are not local yet.

`SCRIPT` below means `node <this skill's folder>/scripts/review.mjs`. It needs Node 22+, git, Tests in
`.agents/tests/`, and the GitHub CLI only for `--pr`. It uses the repository's `node_modules/agentests` (or
installs agentests into a temp folder outside the repo). Until agentests counts only the lines a change adds
itself, `scripts/review.mjs` does it.

## 1. Check the change

A pull request (open or merged), through `gh`:

```sh
SCRIPT check --pr <number>
```

Or a branch against its base:

```sh
SCRIPT check --head <branch> --base main
```

It runs the Tests on the files the change touched, at its head, and compares with the merge base. A
finding counts only when the head has more grep matches than the base; then each match that touches an
added line becomes a candidate with its `file:line`. Old violations in touched files are left out and
counted. It prints the candidates and an `out` folder holding `review.json`.

Keyless by default: the model stages do not run, so each candidate is a grep match you judge. Add `--keys`
to run the Tests as written with the keys in the repository's `.env` (loaded in a child process only);
candidates then start as violations.

## 2. Judge every candidate

In `<out>/review.json`, set for each candidate:

- `verdict`: `"violation"` only when an added line breaks the rule as written, exceptions included
  (read `.agents/tests/<id>/TEST.md`). Otherwise `"false-alarm"`. When the snippet is not enough, read
  the file: `git show <head>:<path>`.
- `note`: for a violation, one plain sentence saying what is wrong, such as "Untyped `schema_type`
  parameter". It goes into the comment before the Test's error text.

Be strict: every point in the comment should hold up when the PR author checks it.

## 3. Draft the comment

```sh
SCRIPT draft --out <out>
```

It writes `<out>/REVIEW.md` and prints it: one numbered point per violation with `file:line`, the rule,
the added lines, and what to change. Show it to the user with the path. Say that you judged the
candidates, and that nothing was posted. If false alarms came from one rule, say that its Test needs a
narrower check.

## Tested

- `tests/agentests-pr-review/keeps-only-added/`: a fixture repo with a `feature` branch off `main`. 2
  candidates (`src/acme/report.py:5`, `tests/test_report.py:9`); the old `print` in a touched file and a
  violation `main` added after the branch point were left out; the checkout stayed on `main`.
- Prefect PR #24080 (optional run, keyless, `--pr 24080` and the 7 Prefect Tests): 5 files, 4 old findings
  left out, 3 candidates, exactly the audit's 3 violations (`validators.py:498` deferred
  `import dateutil.rrule`, untyped `deployment` and `schema_type` parameters).
