---
name: agentests-guard-tests
description: Stop an agent from weakening the checks to get a commit through. For staged changes or a branch, it fails when a Test, assertion or eval is deleted, a grep no longer matches its own fail evals, a glob is narrowed, a fail eval is flipped, a Test goes to warn mode, or a threshold is loosened. Runs in the pre-commit hook next to agentests. Use when the user says "make sure agents can't edit the tests to pass" or "guard our agentests checks".
---

# agentests guard tests

Fail any commit that makes the checks weaker, so an agent fixes the code instead of the Test.

Read-only: it reads git and exits 0 or 1. It changes the repository only when the user asks you to
install it (step 3). It never pushes or posts.

`SCRIPT` below means `node <this skill's folder>/scripts/guard.mjs`. It needs Node 22 and git, and
finds agentests in the repository's `node_modules` (or installs 1.0.1 into the system temp folder).
No API key. Until agentests guards its own Tests, `scripts/guard.mjs` does.

## 1. Check a change

Staged changes, as the pre-commit hook sees them:

```sh
SCRIPT check --repo . --staged
```

A branch against its base, for CI or a review:

```sh
SCRIPT check --repo . --base main [--head HEAD]
```

It exits 1 and prints one line per weakening: `<where>  <kind>  <what changed>`.

## 2. Read the result

The kinds it fails on:

- `test-deleted`, `assertion-deleted`, `eval-deleted`, `stage-removed` (a grep, decide or reason
  dropped from an assertion).
- `expect-flipped`: a fail eval now expects pass or skip.
- `grep-misses-eval`: the changed grep no longer matches a fail eval it matched before.
- `eval-edited`: a fail eval's files changed so the Test no longer catches them.
- `glob-narrowed` or `select-narrowed`: files the Test used to check are no longer selected.
- `warn-added`: a Test was added to `.agents/warn.json`, so it reports and no longer blocks.
- `threshold-lowered` (assert) or `threshold-raised` (select) in `agentests.config.yaml`, and
  `ignore-added`: more files left out.
- `guard-changed`: `.agents/guard.mjs` itself was edited or deleted.

A changed decide or reason question prints a `note:` line. Read it; it doesn't fail the check.

When you are the agent that made the change: put the checks back and fix the code. When the user
wants the change (a Test that is truly wrong), tell them what the guard found. They commit it
themselves.

## 3. Install it in the hook (only when the user asks)

Copy the script into the repository so the hook doesn't depend on where this skill lives:

```sh
cp <this skill's folder>/scripts/guard.mjs .agents/guard.mjs
```

Add one line before agentests in the pre-commit hook (`git rev-parse --git-path hooks/pre-commit`):

```sh
node .agents/guard.mjs check --staged || exit 1
npx agentests run --staged
```

In CI, run `node .agents/guard.mjs check --base origin/main` next to `npx agentests run --base origin/main`.

## Tested

Fixture repo built by `tests/agentests-guard-tests/weakening-commits/fixtures/run.sh`: 8 branches,
one per kind of weakening, and one honest change. All 8 exit 1 with their own kind, the honest
change (broader glob, new pass eval, higher threshold) exits 0, and a staged fail-to-skip flip is
caught in hook mode.
