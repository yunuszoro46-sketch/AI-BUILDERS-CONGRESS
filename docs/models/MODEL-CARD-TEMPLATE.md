# Model card: <id and name> (template)

Copy this file to `docs/models/<id>.md` for every model Rokkha ships (PLAN-v10 §9, ADR 0007). Keep it short; every
line must be checkable.

## 1. What it does
- **Job, in one sentence:**
- **Output on screen, exactly as shown:** (with its label, version and reasons)
- **Who acts on it:** a signed-in coordinator. The model only suggests (invariants 9 and 11).

## 2. Version and files
- **Version:** (as shown on screen)
- **File(s):** e.g. `data/areas/<area>.flood-model.json`
- **Trained by, on:** (person or notebook, date)
- **Code that reads it:** e.g. `src/lib/flood-susceptibility.ts`; what happens when the file fails a check

## 3. Data
- **Inputs (features), with source and licence for each:**
- **Labels: what counts as a positive, where it comes from, how many positives and negatives:**
- **Area and period covered:**
- **Synthetic or real:** real citizen reports never go to an external model until a legal review allows it.

## 4. Method
- **Model type and why it was chosen over the rule it replaces:**
- **Validation:** how the data were split (spatial blocks, by event), so the test is not the training data.

## 5. Results
- **Metric on held-out data** (e.g. AUC, precision at the warning threshold), with the number of cases:
- **Against the rule it replaces**, on the same events:
- **Named events checked:** e.g. Cyclone Remal (Old Dhaka, May 2024), eastern floods (Feni, Aug 2024)

## 6. Known failures and limits
- **Where it is wrong or blind:** (e.g. ADR 0006: the forecast missed Feni; a model cannot see what its inputs miss)
- **Resolution:** e.g. 250 m cells, 30 m DEM; drains and embankments not modelled

## 7. Must never be used for
- Estimating people, casualties or money (invariant 12).
- Saying an area is safe or that help is coming (invariant 7). "Low risk does not mean no flooding."
- Deciding on its own: setting a priority, issuing a warning, assigning a team.

## 8. Contact and review
- **Owner of the model:**
- **Last reviewed:**
