---
name: agentests-pre-flight
description: Before writing code, list the agentests Tests that cover the files or folders about to be touched, each with its rule in one line and its error text, so the rules are in context before the first edit. Read-only, no API key. Use when the user says "what rules apply here?", "check the rules before you start", "which Tests cover src/api?", or at the start of a coding task in a repo with .agents/tests/.
---

# agentests pre-flight

Put the repository's rules for the files you are about to change in front of you before the first edit.

Read-only: it changes nothing and calls no model. Never push or post anything.

`SCRIPT` below means `node <this skill's folder>/scripts/preflight.mjs`. It needs Node 22+ and a repository
with `.agents/tests/`, and uses the repository's `node_modules/agentests` (or installs agentests into a temp
folder outside the repo). It matches paths with the same minimatch options agentests' glob stage uses.

## 1. List the paths you will touch

From the user's list, or from the task: read the task, look at the code, and write down every file you
expect to create or edit, and folders where you will add files. New files count: give the path they will
have. When unsure, list the folder.

## 2. Find the Tests

```sh
SCRIPT <path> [<path> ...]
```

For each Test that applies, it prints the Test id, the rule in one line, which of your paths it covers
(for a folder: how many files match, or "new files" when a file created there would match), extra content
conditions (`select.grep`), and the `error` text of each assertion. Tests selected only by content, not by
path, are listed separately. `--json` gives the same as JSON. `--tests DIR` reads Tests from another folder.

## 3. Keep the rules in mind

Tell the user, in a short list, which rules apply to this task and what each means for the code you are
about to write. Write the code to satisfy them. If a rule's `TEST.md` has exceptions you need, read
it (`.agents/tests/<id>/TEST.md`) before relying on them.

If you later touch paths you did not list, run the script again for those.

## Tested

- `tests/agentests-pre-flight/lists-matching-rules/`: on a fixture repo with two Tests, a new
  `src/acme/new_module.py` matched 1 Test, `tests/` plus a new folder `src/acme/plugins/` matched 2, and
  `docs/guide.md` with `scripts/release.py` matched none.
- Prefect's 7 Tests (optional run on a Prefect clone): `tests/server/api/x.py` and
  `src/prefect/logging/y.py` matched 5; the `!(logging)` and `!(_datetime)` exclusions held
  (uses-prefect-get-logger skipped `src/prefect/logging/`, no-naive-now skipped `types/_datetime.py`).
