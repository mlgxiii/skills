---
name: agentests-tune
description: Cut an agentests Test's false alarms without losing what it catches. Collects the false alarms (from the overrides log, an audit, or by running the Test and judging its findings), turns each into a near-miss eval, narrows the grep or decide question, re-proves every eval, and shows before and after. Use when the user says "this check keeps flagging allowed code", "too many false alarms on <test>", or "tune this Test".
---

# agentests tune

Make one Test stop flagging allowed code while it still catches every real violation. The output is
a tuned copy of the Test, proved on its old and new evals, and `TUNE.md`: false alarms and true
violations before and after.

**The repository is not changed** until the user asks for the tuned Test to be copied back (step 7).
All work happens on a copy in an output folder. Never push, never comment anywhere. Never weaken
the Test to make a false alarm go away: every true violation must still be caught, and a fail eval
is never deleted or flipped.

`SCRIPT` below means `node <this skill's folder>/scripts/tune.mjs`. It needs Node 22 and git, and
finds agentests in the repository's `node_modules` (or installs 1.0.1 into the system temp folder).
No API key: grep and glob run keyless. Until agentests reports false alarms itself, `tune.mjs`
keeps the judged findings in `items.json` and turns each into an eval.

## 1. Start

```sh
SCRIPT start --tests .agents/tests --test <test-id> [--repo .] [--out DIR]
```

It copies the Test to `<out>/before/<id>` (never edited) and `<out>/after/<id>` (the copy you
tune), and prints the paths. Use the printed `out` in every later step.

## 2. Collect the findings

Use whichever sources exist; you need at least one.

- **Run the Test** over the repository (or only what changed since a ref):
  ```sh
  SCRIPT findings --out <out> [--base main]
  ```
  It writes every file the Test flags to `<out>/items.json` with the matched lines.
- **The overrides log**, `.agents/overrides.jsonl`, is read by `gather` automatically. An override
  by a person counts as a false alarm; one by an agent still needs your verdict.
- **An audit**: pass its `candidates.json` to `gather` with `--candidates`; its verdicts are kept.

## 3. Judge and gather

For each item in `items.json` with no verdict, read the file and set `verdict` to `"violation"`
(an added line breaks the rule as written, exceptions included) or `"false-alarm"`, with a one-line
`note`. Then:

```sh
SCRIPT gather --out <out> [--overrides FILE] [--candidates FILE]
```

It writes one eval per distinct judged block into the tuned copy: `false-alarm-N-*` with
`expect: pass` (the near misses) and `violation-N-*` with `expect: fail`. Each holds the matched
lines at the file's real path. Read them; trim or extend one when the lines alone don't show why it
is allowed.

## 4. Narrow the check

Edit `<out>/after/<id>/test.yaml`:

- Prefer narrowing the **grep** (a negative lookahead for the allowed targets, a tighter anchor):
  it runs locally and keyless, so the near misses can be proved now.
- Narrow the **decide** question too, so it names the exceptions the false alarms showed. A change
  to decide alone can only be proved with `prove --keys`.
- Update `TEST.md` if the exceptions it lists were incomplete.

Keep YAML strings valid: in single quotes, write `''` for a quote and avoid apostrophes in prose.

## 5. Prove

```sh
SCRIPT prove --out <out> [--keys]
```

It validates the copy and runs `agentests eval` on it in a scratch folder. Keyless, every fail and
skip eval must hold, and every `false-alarm-*` eval must pass on grep alone. Older pass evals that
grep flags are reported as near misses for decide. With `--keys` (keys from the repository's
`.env`, read in the child process only), every eval must match. Repeat steps 4 and 5 until it
prints "Every eval holds".

## 6. Measure

```sh
SCRIPT measure --out <out>
```

It runs the before and after Test on every judged item (audit items compare the merge commit with
its parent, as the audit does) and writes `<out>/TUNE.md`. It exits 1 if a true violation is no
longer caught. Show the user the two counts and the change to `test.yaml`.

## 7. Apply (only when the user asks)

```sh
SCRIPT apply --out <out>
```

Copies the tuned Test over `.agents/tests/<id>`. Suggest committing the new evals with it.

## Tested

- Fixture repo (`tests/agentests-tune/removes-false-alarms`): a mocking rule flagging 3 allowed
  patches and 2 real ones. Tuned grep: false alarms 3 -> 0, violations 2 -> 2, 8/8 evals hold.
- Prefect audit (21 judged candidates, 13 for `tests-mock-only-externals`), keyless on a copy:
  `gather` wrote 7 near-miss and 2 violation evals; a lookahead for `.now`, `sleep`, `.asyncio` and
  `websockets.connect` took false alarms 11 -> 0 with both violations kept, 15/15 evals hold. Across
  Prefect's 573 test files the grep's flagged files went 162 -> 157.
