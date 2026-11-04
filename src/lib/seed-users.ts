// S1: the demonstration accounts. Every organisation and team here is fictional and labelled "simulated"; QuakeShield
// does not claim that any real agency uses it. Passwords come only from the environment (.env.local).
// Run: node --env-file=.env.local --import ./src/lib/__fixtures__/ts-register.mjs scripts/seed-users.ts

import type Database from "better-sqlite3";
import { createUser, type NewUser } from "./access";
import { ensureTeam } from "./missions";

export const DEMO_ORGANISATION = "Riverside Emergency Coordination (simulated)";

export function seedUsers(db: Database.Database, env: Record<string, string | undefined>): { created: string[]; skipped: string[] } {
  const coordinatorPw = env.SEED_COORDINATOR_PASSWORD;
  const responderPw = env.SEED_RESPONDER_PASSWORD;
  if (!coordinatorPw) throw new Error("SEED_COORDINATOR_PASSWORD is not set (put it in .env.local)");
  if (!responderPw) throw new Error("SEED_RESPONDER_PASSWORD is not set (put it in .env.local)");
  const users: NewUser[] = [
    { username: "coord.amina", password: coordinatorPw, role: "coordinator", organisation: DEMO_ORGANISATION, team: null },
    { username: "field.kestrel", password: responderPw, role: "field_responder", organisation: DEMO_ORGANISATION, team: "Rescue Unit Kestrel (simulated)" },
    { username: "field.heron", password: responderPw, role: "field_responder", organisation: DEMO_ORGANISATION, team: "Rescue Unit Heron (simulated)" },
  ];
  const created: string[] = [];
  const skipped: string[] = [];
  db.transaction(() => {
    // S6: the responders' teams, simulated (the database only accepts simulated teams).
    ensureTeam(db, { name: "Rescue Unit Kestrel (simulated)", organisation: DEMO_ORGANISATION, capabilities: "collapsed-structure search and rescue (simulated)" });
    ensureTeam(db, { name: "Rescue Unit Heron (simulated)", organisation: DEMO_ORGANISATION, capabilities: "first aid and light rescue (simulated)" });
    for (const u of users) {
      if (db.prepare("select 1 from users where username = ?").get(u.username)) skipped.push(u.username);
      else {
        createUser(db, u);
        created.push(u.username);
      }
    }
  })();
  return { created, skipped };
}
