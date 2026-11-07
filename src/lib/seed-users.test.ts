import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { login, resetLoginBackoff } from "./access";
import { areaById, isInsideBbox } from "./areas";
import { closeDb, getDb } from "./db";
import { DEMO_ORGANISATION, seedUsers } from "./seed-users";

// S1: the demo accounts. Passwords come only from the environment (.env.local), never from the repository. Every
// organisation and team name is fictional and says "simulated" (SPEC round 4, review finding 33).

const env = { SEED_COORDINATOR_PASSWORD: "coordinator pass 1", SEED_RESPONDER_PASSWORD: "responder pass 22" };
beforeEach(() => { closeDb(); resetLoginBackoff(); });
afterEach(() => closeDb());

describe("seedUsers", () => {
  it("creates one coordinator and two field responders on different simulated teams", () => {
    expect(seedUsers(getDb(), env)).toEqual({ created: ["coord.amina", "field.kestrel", "field.heron"], skipped: [] });
    const rows = getDb().prepare("select username, role, organisation, team from users order by username").all();
    expect(rows).toEqual([
      { username: "coord.amina", role: "coordinator", organisation: DEMO_ORGANISATION, team: null },
      { username: "field.heron", role: "field_responder", organisation: DEMO_ORGANISATION, team: "Rescue Unit Heron (simulated)" },
      { username: "field.kestrel", role: "field_responder", organisation: DEMO_ORGANISATION, team: "Rescue Unit Kestrel (simulated)" },
    ]);
    expect(DEMO_ORGANISATION).toMatch(/simulated/i);
    expect(login(getDb(), { username: "field.heron", password: env.SEED_RESPONDER_PASSWORD, ip: "x" }).kind).toBe("ok");
  });

  it("S6: the responders' teams exist as simulated teams", () => {
    seedUsers(getDb(), env);
    expect(getDb().prepare("select name, simulated from teams order by name").all()).toEqual([
      { name: "Fire and Rescue Unit Osprey (simulated)", simulated: 1 },
      { name: "Red Crescent Boat Team (simulated)", simulated: 1 },
      { name: "Rescue Unit Heron (simulated)", simulated: 1 },
      { name: "Rescue Unit Kestrel (simulated)", simulated: 1 },
    ]);
  });

  it("S8: each team has a declared base at a real Old Dhaka fire station (OSM), for the nearest-free-team suggestion", () => {
    seedUsers(getDb(), env);
    expect(getDb().prepare("select name, base_label, base_lat, base_lon from teams where base_lon < 91 order by name").all()).toEqual([
      { name: "Rescue Unit Heron (simulated)", base_label: "Kotowali Fire Station", base_lat: 23.70655, base_lon: 90.40886 },
      { name: "Rescue Unit Kestrel (simulated)", base_label: "Lalbagh Fire Station", base_lat: 23.72162, base_lon: 90.39032 },
    ]);
  });

  it("F1 (owner, 7 Nov): Feni has two simulated teams based at mapped places in town (its fire station and Red Crescent office are not on OSM)", () => {
    seedUsers(getDb(), env);
    expect(getDb().prepare("select name, base_label, base_lat, base_lon from teams where base_lon > 91 order by name").all()).toEqual([
      { name: "Fire and Rescue Unit Osprey (simulated)", base_label: "Feni General Hospital", base_lat: 23.03004, base_lon: 91.4054 },
      { name: "Red Crescent Boat Team (simulated)", base_label: "Feni Government College", base_lat: 23.01223, base_lon: 91.40207 },
    ]);
    const feni = areaById("feni")!.bbox;
    for (const t of getDb().prepare("select base_lat, base_lon from teams where base_lon > 91").all() as { base_lat: number; base_lon: number }[]) expect(isInsideBbox(t.base_lat, t.base_lon, feni)).toBe(true);
  });

  it("running it again changes nothing", () => {
    seedUsers(getDb(), env);
    expect(seedUsers(getDb(), env)).toEqual({ created: [], skipped: ["coord.amina", "field.kestrel", "field.heron"] });
    expect((getDb().prepare("select count(*) c from users").get() as { c: number }).c).toBe(3);
  });

  it("refuses to run without both passwords (no default password exists)", () => {
    expect(() => seedUsers(getDb(), {})).toThrow(/SEED_COORDINATOR_PASSWORD/);
    expect(() => seedUsers(getDb(), { SEED_COORDINATOR_PASSWORD: "coordinator pass 1" })).toThrow(/SEED_RESPONDER_PASSWORD/);
    expect((getDb().prepare("select count(*) c from users").get() as { c: number }).c).toBe(0);
  });
});
