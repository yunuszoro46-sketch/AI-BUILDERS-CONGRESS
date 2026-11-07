"use client";

import { uiText } from "@/lib/strings";

// UI pass (owner, 7 Nov): a mission's lifecycle as a step bar, from the mission's own status (missions.ts). Each step is
// text as well as a mark, so colour is never the only signal; an aborted mission says so instead of showing progress.

const t = (key: string) => uiText(key, "en") ?? key;
const STEPS = ["requested", "acknowledged", "en_route", "on_site", "completion_reported", "completed"] as const;

export default function MissionSteps({ status }: { status: string }) {
  if (status === "aborted") {
    return <p className="mt-1 inline-block rounded-md border border-line-strong px-2 py-0.5 text-sm font-medium" data-testid="mission-steps" data-status="aborted">{t("ms_aborted")}</p>;
  }
  const at = STEPS.indexOf(status as (typeof STEPS)[number]);
  return (
    <ol className="mt-2 flex flex-wrap gap-1 text-xs" aria-label={t("op_mission_progress")} data-testid="mission-steps" data-status={status}>
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === at ? "step" : undefined}
          className={`flex items-center gap-1 rounded-full border px-2 py-1 ${i < at ? "border-line bg-raised text-ink" : i === at ? "border-ink bg-ink font-semibold text-canvas" : "border-dashed border-line text-ink-muted"}`}
        >
          <span aria-hidden="true">{i < at ? "✓" : i === at ? "●" : "○"}</span>
          {t(`ms_${s}`)}
        </li>
      ))}
    </ol>
  );
}
