---
name: keeps-only-added
skill: agentests-pr-review
description: On a fixture PR branch it keeps only the violations the branch added (not the old one in a touched file, not one main added later) and drafts a review comment with file:line, rule and what to change.
check: sh run.sh
expect: RESULT: 2 added violations drafted, pre-existing and base-only left out
---
## Setup
Fixture repo, branch `feature` off `main`: adds a `print` in `src/acme/report.py` and `time.sleep(1)` in a test (plus an allowed `sleep(0)`), and adds a function to `math.py`, which already had a `print`. `main` then adds `other.py` with a `print`.
## Pass
review.json has 2 candidates; the draft names `src/acme/report.py:5` and `tests/test_report.py:9`, and not math.py, other.py or `sleep(0)`. The checkout stays on `main`.
