// Test helper (S3): a signed-in coordinator for route tests that used the retired verifier PIN.
import { createUser, login } from "@/lib/access";
import { getDb } from "@/lib/db";

export const TEST_PASSWORD = "correct horse battery";
export const TEST_ORIGIN = "http://localhost:3000";

// Creates the user if needed and returns the headers a signed-in coordinator's browser would send on a write.
export function signedIn(role: "coordinator" | "field_responder" = "coordinator"): { cookie: string; origin: string } {
  const username = role === "coordinator" ? "test.coordinator" : "test.responder";
  const db = getDb();
  if (!db.prepare("select 1 from users where username = ?").get(username)) {
    createUser(db, { username, password: TEST_PASSWORD, role, organisation: "Test Organisation (simulated)", team: role === "field_responder" ? "Test Team (simulated)" : null });
  }
  const r = login(db, { username, password: TEST_PASSWORD, ip: `test-${Math.random()}` });
  if (r.kind !== "ok") throw new Error(`test login failed: ${r.kind}`);
  return { cookie: `qs_session=${r.token}`, origin: TEST_ORIGIN };
}
