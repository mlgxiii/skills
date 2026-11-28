---
name: agentests-blocked
description: Handle a commit the agentests pre-commit hook blocked. Shows each finding with its rule, the offending staged lines and the Test's error, then either fixes the code (only when asked) or records a false alarm in .agents/overrides.jsonl and adds it to the Test as a near-miss eval. Use when the user says "agentests blocked my commit", "why did the hook fail?", "this finding is wrong, it's a false alarm".
---

# agentests blocked

Turn a blocked commit into a decision: fix the code, or record a false alarm so the Test can be tuned.

**Never bypass the hook.** Do not run `git commit --no-verify`, do not delete or edit the hook, and do not
weaken a Test to make the commit pass. Change application code only when the user asks for a fix. The
user commits past the hook themselves, after reading the finding. Never push or post anything.

`SCRIPT` below means `node <this skill's folder>/scripts/blocked.mjs`. It needs Node 22+ and git, and uses
the repository's `node_modules/agentests` (or installs agentests into a temp folder outside the repo).

## 1. Show the findings

If the hook output is in the conversation, save it to a file outside the repo and pass it:

```sh
SCRIPT show --from /tmp/hook.txt
```

Without the output, check the staged files again. This is keyless: the model stages do not run, so each
grep match is a candidate you judge against the rule. Add `--keys` to run the Tests as written with the
keys in the repository's `.env` (loaded in a child process only).

```sh
SCRIPT show
```

For each finding it prints the file, the Test and assertion, the Test's `error`, the staged lines that
match (`+` marks lines this commit added), whether the commit added the violation or it was already in the
file (agentests checks whole files, not only changed lines), and the rule from `TEST.md`.

## 2. Tell the user what happened

One short block per finding: file and line, the rule in one sentence, the error. Add your judgment:
a real violation, a pre-existing one the commit did not add, or a likely false alarm, and why. Ask what
they want to do. Do not choose for them.

## 3a. Fix the code (only when the user asks)

Change the offending lines to follow the rule, using the Test's `error` as the instruction. Stage the fix
and run `SCRIPT show` again until it is clean. Leave the commit to the user.

## 3b. Record a false alarm

When the user agrees a finding is wrong (the rule as written allows the code):

```sh
SCRIPT false-alarm --test <id> --assertion <id> --path <file> --reason "<why the rule allows it>" --by human|agent
```

`--by` is `human` when the user made the call, `agent` when you did and the user agreed. It:

- appends one line to `.agents/overrides.jsonl`:
  `{"at", "test", "assertion", "path", "reason", "by"}` (and `"commit"` if you pass `--commit <sha>`);
- adds `.agents/tests/<id>/evals/near-miss-<file>/` with the staged file at its real path and
  `expect: pass`, so the Test can be tuned against it later (`npx agentests eval <id>` shows it as a
  mismatch until then).

Tell the user, in these words or close: "The hook will still block this commit. If you are sure, commit
past it yourself with `git commit --no-verify`." If the Test is wrong in general, say so and propose the
change to `test.yaml`; do not make it unless asked.

Both files are changes to the repository: say which were created so the user can commit them.

## Tested

Run by `tests/agentests-blocked/blocks-and-records/run.sh` on a fixture repo with two Tests and three staged
files: the real hook output (`agentests run --staged`) parsed to 1 finding; the keyless recheck showed 3
findings, `time.sleep(2)` on line 6 marked as added, and the old `print` in `math.py` marked pre-existing; the
false alarm (a `print` inside `__main__`) produced one override record with exactly the shared fields and a
near-miss `pass` eval.
