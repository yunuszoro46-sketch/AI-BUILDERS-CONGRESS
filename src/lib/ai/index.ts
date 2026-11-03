// Chooses the provider from configuration (AI-triage slice, task 2). The caller passes the environment in, so
// provider code never reads process.env itself. Off by default: with nothing configured there is NO assessment and
// no pretend one. A real provider that is not built yet is reported as such, never quietly replaced by the mock.

import { createMockProvider } from "./mock";
import type { AiAssessmentProvider } from "./provider";

export type ProviderChoice = { provider: AiAssessmentProvider | null; reason: "not_configured" | "not_implemented" | "unknown_provider" | null };

export function getProvider(env: Record<string, string | undefined>): ProviderChoice {
  const name = (env.AI_PROVIDER ?? "").trim().toLowerCase();
  if (name === "" || name === "off") return { provider: null, reason: "not_configured" };
  if (name === "mock") return { provider: createMockProvider(), reason: null };
  if (name === "gemini" || name === "groq") return { provider: null, reason: "not_implemented" };
  return { provider: null, reason: "unknown_provider" };
}
