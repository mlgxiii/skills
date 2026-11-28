---
name: agentests-warn-mode
description: Let new agentests Tests report without blocking commits until they are trusted, then promote them to blocking. Wraps the pre-commit hook so only trusted Tests stop a commit, and suggests promotion once a Test has gone N days without a false alarm or override. Use when the user says "don't block on this rule yet", "put this Test in warn mode" or "which Tests can block now?".
---

# agentests warn mode

A new Test reports its findings but doesn't stop a commit. Once it has gone a while without a false
alarm, you promote it and it blocks.

**What it changes.** `.agents/warn.json`, `.agents/agentests-warn.mjs` and one line of the pre-commit
hook, in the repository the user pointed at, only because they asked. It never changes application
code, never commits, pushes or posts.

`SCRIPT` means `node <this skill's folder>/scripts/agentests-warn.mjs`. Once installed, the same
script is `node .agents/agentests-warn.mjs` in the repository. Run both from the repository root.

## 1. Install the wrapper

The hook must exist first: `npx agentests init` writes it, running `npx agentests run --staged`.

```sh
SCRIPT install
```

It copies the script to `.agents/agentests-warn.mjs`, changes that hook line to
`node .agents/agentests-warn.mjs run --staged`, and creates `.agents/warn.json` when missing. A hook
it doesn't recognise is left alone, and it prints the line to add.

## 2. Put new Tests in warn mode

```sh
node .agents/agentests-warn.mjs warn <id> [<id> ...]
```

It adds each Test to `.agents/warn.json` with today's date:
`{"warn": ["test-id"], "since": {"test-id": ISO}}`. Good candidates: a Test just added, or one
with an existing backlog of violations.

## 3. What a commit does now

The wrapper runs `agentests run` with the arguments it gets and splits the findings:

- **Blocking**: Tests not in `warn.json`. Any finding stops the commit (exit 1).
- **Warnings**: Tests in `warn.json`. They print, and the commit goes through (exit 0).
- A setup error, such as a missing key, still stops the commit (exit 2).

agentests-ci reads the same `warn.json`, so CI warns on the same Tests.

## 4. Suggest promotions

```sh
node .agents/agentests-warn.mjs status --days 14
```

For each Test in warn mode it prints how long it has warned, its overrides and false alarms since
then (from `.agents/overrides.jsonl`, when it exists), and its quiet days. A Test quiet for the
given number of days is ready to block. Suggest it to the user with what you checked: the Test's
findings in that time, and whether any were wrong.

## 5. Promote

Only when the user agrees:

```sh
node .agents/agentests-warn.mjs promote <id>
```

It removes the Test from `warn.json`. From the next commit on, it blocks.

## Tested

- `tests/agentests-warn-mode/`: a fixture repo with the hook exactly as `agentests init` 1.0.1
  writes it, one warn-mode Test (TODO without an issue) and one blocking Test (console.log). The
  TODO commit went through, the console.log commit was refused, and after `promote` a FIXME commit
  was refused. `status` excludes overrides older than the Test's warn date.
