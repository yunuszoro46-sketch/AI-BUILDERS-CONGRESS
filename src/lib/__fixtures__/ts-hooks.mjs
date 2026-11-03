// Node module-resolution hook used by the two-process test and by `npm run users` (scripts/seed-users.ts): lets a plain `node` child import the
// project's TypeScript (`@/...` aliases and extensionless relative imports). Not shipped, not a dependency.
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) specifier = pathToFileURL(path.join(ROOT, "src", specifier.slice(2))).href;
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    for (const suffix of [".ts", "/index.ts"]) {
      try {
        return await nextResolve(specifier + suffix, context);
      } catch {
        // try the next suffix
      }
    }
    throw err;
  }
}
