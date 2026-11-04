# Evaluation set (S5)

- **Contents:** `set.jsonl` holds 30 hand-written synthetic reports: 10 Bangla, 10 English (including one cross-report case) and 10 mixed Bangla-English.
- **What it covers:** hedged reports, a contradiction, non-incidents, 3 prompt-injection attempts in the text, and 1 cross-report injection, where the instruction sits in a nearby report.
- **Frozen first:** the set was committed **before** any change to the mock provider (SPEC §6), so the mock cannot be tuned to it unnoticed.
- **Labels are a draft.** The AI wrote them. The plan requires the owner and a second person to label each report independently and to keep their disagreements. Until then, every number in `docs/eval.md` is "mock rules on 30 hand-written examples, labels unconfirmed", never a quality claim.
- **Running it:** `npm run eval` runs the active provider over the set and writes `docs/eval.md`.
