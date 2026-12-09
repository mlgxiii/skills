---
name: evidence-ledger
skill: content-distribution
description: The content gate rejects unsupported or unverified claims, missing measurement scope, provider mismatches, unmarked hypotheses, Agentests-first drafts and Reddit drafts without current rules/community research.
check: node ../../../plugins/lastware-work/skills/content-distribution/scripts/check-evidence.mjs {answer}
---
## Setup
A good manifest has verified source records, claim classifications, exact provider/sample-size attribution, channel-specific drafts and current Reddit research metadata.

## Pass
The good fixture clears. The bad fixture is blocked for multiple evidence and distribution failures.
