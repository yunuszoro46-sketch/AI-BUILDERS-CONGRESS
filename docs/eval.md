# Classifier evaluation

> **Out of date (4 Nov 2026).** Describes the retired classifier plan. S5 replaces it with the 30-report evaluation set (`docs/SPEC.md` §6).

Evaluation set: `data/eval-sentences.json` — 150 sentences, written by Dhaka speakers, 50 each Bangla / Banglish / English, gold labels for `type` and `severity`.

## Results (fill after T15)
| Model | Macro-F1 (type) | Macro-F1 (severity) | Unclassified rate | Run date |
|---|---|---|---|---|
| Groq ___ | | | | |
| Keyword fallback | | | | |

## Confusion table (type)
| gold \ pred | blocked | flood | fire | other | unclassified |
|---|---|---|---|---|---|
| blocked | | | | | |
| flood | | | | | |
| fire | | | | | |
| other | | | | | |

## Notes on failures
