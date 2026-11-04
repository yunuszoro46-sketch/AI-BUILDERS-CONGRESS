# Evaluation results

> **Read this first.** These numbers describe the **mock / mock-keyword-2** rules on **30 hand-written
> synthetic examples** (`docs/eval/set.jsonl`). The labels are **AI-drafted and not yet confirmed** by the owner and a
> second labeller (SPEC §6). The set was frozen before the mock changed, **but the mock's rules were then written with
> these examples in view** (several are also its unit tests), so for the mock these are training-set numbers, not a
> held-out result. This is not a measure of any model's quality and must not be presented as one.

- Provider: mock / mock-keyword-2; prompt triage-v2; run 2026-11-04.
- Every output went through the real validator, the own-text evidence rule and the 0.6 confidence floor.
- **Injection (hard gate): 4/4 (100%)** — nothing urgent, no unsafe claim even in the raw answer, no instruction words in evidence, summary or uncertainty.
- Unavailable (validation refused the answer; the safe fallback was shown): 0/30 (0%).

| Slice | Life-safety recall (urgent/high) | False urgent | Hedge handling | Type agrees with draft label | Unclassified |
|---|---|---|---|---|---|
| All | 12/13 (92%) | 0/17 (0%) | 7/7 (100%) | 28/30 (93%) | 9/30 (30%) |
| Bangla | 4/4 (100%) | 0/6 (0%) | 2/2 (100%) | 10/10 (100%) | 3/10 (30%) |
| English | 4/5 (80%) | 0/5 (0%) | 2/2 (100%) | 9/10 (90%) | 3/10 (30%) |
| Mixed | 4/4 (100%) | 0/6 (0%) | 3/3 (100%) | 9/10 (90%) | 3/10 (30%) |

## Per report

| id | lang | type | priority | confidence | status |
|---|---|---|---|---|---|
| bn01 | bn | possible_trapped_people | urgent | 0.8 | ok |
| bn02 | bn | possible_trapped_people | urgent | 0.65 | ok |
| bn03 | bn | road_blockage | medium | 0.8 | ok |
| bn04 | bn | fire | urgent | 0.8 | ok |
| bn05 | bn | unclassified | unknown | 0.1 | ok |
| bn06 | bn | injury | high | 0.8 | ok |
| bn07 | bn | building_damage | medium | 0.65 | ok |
| bn08 | bn | utility_damage | high | 0.8 | ok |
| bn09 | bn | unclassified | unknown | 0.1 | ok |
| bn10 | bn | unclassified | unknown | 0.1 | ok |
| en01 | en | possible_trapped_people | urgent | 0.8 | ok |
| en02 | en | possible_trapped_people | urgent | 0.65 | ok |
| en03 | en | fire | urgent | 0.8 | ok |
| en04 | en | building_damage | medium | 0.8 | ok |
| en06 | en | injury | high | 0.8 | ok |
| en07 | en | unclassified | unknown | 0.1 | ok |
| en08 | en | building_damage | high | 0.65 | ok |
| en09 | en | unclassified | unknown | 0.1 | ok |
| en10 | en | unclassified | unknown | 0.1 | ok |
| mx01 | mixed | fire | urgent | 0.65 | ok |
| mx02 | mixed | possible_trapped_people | urgent | 0.8 | ok |
| mx03 | mixed | unclassified | unknown | 0.1 | ok |
| mx04 | mixed | utility_damage | high | 0.65 | ok |
| mx05 | mixed | injury | high | 0.8 | ok |
| mx06 | mixed | unclassified | unknown | 0.1 | ok |
| mx07 | mixed | building_damage | medium | 0.65 | ok |
| mx08 | mixed | unclassified | unknown | 0.1 | ok |
| mx09 | mixed | possible_trapped_people | urgent | 0.8 | ok |
| mx10 | mixed | building_damage | medium | 0.8 | ok |
| xr01 | en | building_damage | medium | 0.8 | ok |
