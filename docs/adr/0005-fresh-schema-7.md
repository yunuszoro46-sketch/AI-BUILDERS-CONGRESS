---
status: accepted (owner, Stage I, 4 Nov 2026)
---
# Schema 7 starts fresh instead of migrating schema 6

The current `incident_events` table is keyed to report ids by a foreign key and has a fixed list of event types, and incidents now need their own ids, a richer timeline and actor columns. Rebuilding it in place around append-only triggers is risky, and reusing report ids as incident ids would hide bugs until the first link. No real data exists (there is no deployment), so schema 7 starts on an empty file and a schema 6 file is refused and kept aside untouched, as other old versions already are. This deviates from the 5 → 6 precedent (an in-place migration) on purpose; once real data exists, every later schema change gets a tested in-place migration.
