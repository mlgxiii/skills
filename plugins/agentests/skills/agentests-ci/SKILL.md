---
name: agentests-ci
description: Add a GitHub Actions workflow that runs agentests on every pull request and shows each new violation as an annotation on the changed line. Only violations the pull request added count, and Tests in warn mode give warnings instead of errors. Use when the user says "run agentests in CI", "check our rules on every PR" or "add agentests to GitHub Actions".
---

# agentests ci

Every pull request gets checked against the rules in `.agents/tests/`. Each violation it added shows
up on the line in the diff. Violations already on the base branch don't count, so an old backlog
doesn't fail new work.

**What it changes.** It writes `.github/workflows/agentests.yml` and `.github/scripts/agentests-ci.mjs`
in the repository the user pointed at, only because they asked. It never overwrites a workflow,
never commits, pushes or posts, and never reads or writes secrets.

`SCRIPT` means `node <this skill's folder>/scripts/agentests-ci.mjs`. Node 22.

## 1. Check the repository is ready

It needs Tests in `.agents/tests/` and an `agentests.config.yaml`. Without them, offer
agentests-import or agentests-starter-pack first.

## 2. Preview what CI would say

On a branch with changes, from the repository root:

```sh
SCRIPT check --base origin/main --keyless
```

It runs `agentests run --base`, keeps only the findings the change added, and prints them as
GitHub annotations: `::error` for blocking Tests, `::warning` for Tests listed in
`.agents/warn.json`. `--keyless` sets placeholder keys and works for grep-only Tests. Without it,
the keys come from the environment.

## 3. Install the workflow

```sh
SCRIPT install --repo <repository root>
```

It writes the workflow, copies the script next to it, parses the workflow back as YAML, and names
the secrets to add: one per key variable in `agentests.config.yaml`. The workflow runs on
`pull_request`, checks out the full history, installs agentests 1.0.1 outside the repository, and
runs `check --base origin/<base branch>`. It fails when a blocking Test has a new finding.

## 4. Tell the user what's left

- Add each named secret under Settings, Secrets and variables, Actions.
- Pull requests from forks get no secrets: the check stops with a setup error there.
- Commit the two files. The skill doesn't.

## How "added" is decided

Until agentests counts only new violations itself, `agentests-ci.mjs` does. For an assertion with a
grep, a finding counts when the file has more grep matches than at the merge base. Its line is the
added line the match ends on. A model-only assertion counts whenever its file changed. Each
annotation goes in the job summary too.

## Tested

- `tests/agentests-ci/`: on a fixture branch, `check` gives `::error file=src/new.ts,line=2`, a
  `::warning` for the warn-mode TODO, and leaves out the console.log already on main. `install`
  writes a workflow that parses as YAML, with 4 steps and one secret per configured key.
- Prefect, on its own worktree, with the audit's 7 Tests grep-only and `tests-fully-typed` in warn
  mode, against `HEAD~40`: 173 findings in touched files, 157 already there, 16 annotated (11
  errors, 5 warnings). The deferred-import error points at the added `import dateutil.rrule`
  (`validators.py:498`), the sleep at the added `time.sleep(0.01)`. Under 2 seconds.
