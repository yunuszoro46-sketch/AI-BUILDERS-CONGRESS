// Creates the demonstration accounts (S1). Safe to run twice.
//   npm run users          (reads DB_PATH and the SEED_* passwords from .env.local)
import { getDb } from "@/lib/db";
import { seedUsers } from "@/lib/seed-users";

const r = seedUsers(getDb(), process.env);
console.log(`created: ${r.created.join(", ") || "none"}; already there: ${r.skipped.join(", ") || "none"}`);
