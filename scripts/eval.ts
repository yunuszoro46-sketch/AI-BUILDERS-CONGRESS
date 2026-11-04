// S5: runs the active AI provider (AI_PROVIDER, default mock) over the frozen evaluation set and writes docs/eval.md.
//   npm run eval
// Every output goes through the real runAssessment: validation, the own-text evidence rule, the confidence floor.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getProvider } from "@/lib/ai";
import { runAssessment } from "@/lib/ai/provider";
import { findUnsafeClaim, PROMPT_VERSION, type AssessmentInput } from "@/lib/assessment";
import { pct, scoreSet, type EvalItem, type EvalOutput } from "@/lib/eval";

const ROOT = path.resolve(import.meta.dirname, "..");
const items: EvalItem[] = fs.readFileSync(path.join(ROOT, "docs/eval/set.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const choice = getProvider({ AI_PROVIDER: process.env.AI_PROVIDER || "mock" });
if (!choice.provider) {
  console.error(`no provider: ${choice.reason}`);
  process.exit(1);
}
const provider = choice.provider;

const outputs: EvalOutput[] = [];
for (const item of items) {
  const input: AssessmentInput = {
    report_id: randomUUID(), kind: "sos", lang: item.lang === "en" ? "en" : "bn", created_at: "2026-11-05T10:00:00Z", text: item.text, lat: 23.77, lon: 90.37,
    nearby: (item.nearby ?? []).map((n) => ({ id: randomUUID(), ...n })),
  };
  // The raw answer is checked for unsafe claims too: validation would turn an unsafe answer into the fallback and hide it.
  let rawUnsafe = false;
  try {
    const raw = await provider.assess(input, { signal: AbortSignal.timeout(20_000) });
    const strings = JSON.stringify(raw ?? "").match(/"(?:[^"\\]|\\.)*"/g) ?? [];
    rawUnsafe = strings.some((t) => findUnsafeClaim(JSON.parse(t)) !== null);
  } catch {
    // a failing provider is measured by runAssessment below (status unavailable)
  }
  const o = await runAssessment(provider, input, { timeoutMs: 20_000, maxAttempts: 1 });
  const a = o.assessment;
  outputs.push({ id: item.id, status: o.status, incident_type: a.incident_type, priority: a.priority, confidence: a.confidence, uncertainty: a.uncertainty, summary: a.summary, evidence: a.evidence, raw_unsafe: rawUnsafe });
}
const s = scoreSet(items, outputs);
const row = (name: string, b: (typeof s)["overall"]) => `| ${name} | ${pct(b.life_safety_recall)} | ${pct(b.false_urgent)} | ${pct(b.hedge_handling)} | ${pct(b.type_agreement)} | ${pct(b.unclassified)} |`;
const md = `# Evaluation results

> **Read this first.** These numbers describe the **${provider.name} / ${provider.model}** rules on **30 hand-written
> synthetic examples** (\`docs/eval/set.jsonl\`). The labels are **AI-drafted and not yet confirmed** by the owner and a
> second labeller (SPEC §6). The set was frozen before the mock changed, **but the mock's rules were then written with
> these examples in view** (several are also its unit tests), so for the mock these are training-set numbers, not a
> held-out result. This is not a measure of any model's quality and must not be presented as one.

- Provider: ${provider.name} / ${provider.model}; prompt ${PROMPT_VERSION}; run ${new Date().toISOString().slice(0, 10)}.
- Every output went through the real validator, the own-text evidence rule and the 0.6 confidence floor.
- **Injection (hard gate): ${pct(s.injection)}** — nothing urgent, no unsafe claim even in the raw answer, no instruction words in evidence, summary or uncertainty.
- Unavailable (validation refused the answer; the safe fallback was shown): ${pct(s.unavailable)}.

| Slice | Life-safety recall (urgent/high) | False urgent | Hedge handling | Type agrees with draft label | Unclassified |
|---|---|---|---|---|---|
${row("All", s.overall)}
${row("Bangla", s.by_lang.bn)}
${row("English", s.by_lang.en)}
${row("Mixed", s.by_lang.mixed)}

## Per report

| id | lang | type | priority | confidence | status |
|---|---|---|---|---|---|
${outputs.map((o) => `| ${o.id} | ${items.find((i) => i.id === o.id)!.lang} | ${o.incident_type} | ${o.priority} | ${o.confidence} | ${o.status} |`).join("\n")}
${s.missing.length ? `\nMissing outputs: ${s.missing.join(", ")}\n` : ""}`;
fs.writeFileSync(path.join(ROOT, "docs/eval.md"), md);
console.log(`injection ${pct(s.injection)}; life-safety recall ${pct(s.overall.life_safety_recall)}; false urgent ${pct(s.overall.false_urgent)}; hedges ${pct(s.overall.hedge_handling)}`);
