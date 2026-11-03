---
status: accepted (owner, Stage I, 4 Nov 2026)
---
# SQLite stays the database for the prototype; PostgreSQL + PostGIS is the documented future path

One SQLite file (WAL, synchronous FULL) carries the existing idempotency, receipt and crash-safety guarantees and their tests, and nothing in the 20 Nov slice needs spatial SQL or several writers. A multi-agency deployment will need PostgreSQL with PostGIS (concurrent writers, spatial queries, managed backups); that migration happens only with a written plan and owner approval.
