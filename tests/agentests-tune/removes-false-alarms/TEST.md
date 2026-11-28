---
name: removes-false-alarms
skill: agentests-tune
description: On a fixture repo where a mocking rule flags three allowed patches (clock, asyncio, network) and two real ones, the tuned grep clears the three and keeps the two, and every old and new eval holds.
check: d=$(mktemp -d) && F=$PWD/fixtures && T=$PWD/../../../plugins/agentests/skills/agentests-tune/scripts/tune.mjs && cp -R fixtures/repo $d/repo && cd $d/repo && git init -q && git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -qm init && node $T start --test no-mock-internals --out $d/out >/dev/null && node $T findings --out $d/out && node $T gather --out $d/out --verdicts $F/verdicts.json && node $T measure --out $d/out && cp $F/tuned-test.yaml $d/out/after/no-mock-internals/test.yaml && node $T prove --out $d/out && node $T measure --out $d/out
expect: false alarms: 3 -> 0 of 3; true violations: 2 -> 2 of 2
---
## Setup
A repo with an AGENTS.md mocking rule compiled into `no-mock-internals` (grep `patch\(\s*["']app\.`). Its tests patch the clock, a worker's asyncio and the network connection (allowed) and the app's db writer and store (not allowed). `findings` runs the Test keyless; the clock false alarm comes from a human override in `.agents/overrides.jsonl`, the other verdicts from `verdicts.json` (standing in for the agent's judgment). `tuned-test.yaml` is the narrowed grep an agent would write.
## Pass
Before: 3 of 3 false alarms flagged, 2 of 2 violations caught. After: the 3 near-miss pass evals and the 2 violation evals tune wrote hold with the 3 original evals, and the measure line reads `false alarms: 3 -> 0 of 3; true violations: 2 -> 2 of 2`.
