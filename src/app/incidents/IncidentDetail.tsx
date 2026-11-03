"use client";

import { ageText, priorityColor, type AssessmentWire, type IncidentWire } from "@/lib/incident-view";
import { chipText, uiText } from "@/lib/strings";

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;

export function PriorityBadge({ a }: { a: AssessmentWire | null }) {
  const p = a?.status === "ok" ? a.assessment.priority : "unknown";
  const label = a ? t(`priority_${p}`) : t("not_assessed");
  return (
    <span className="inline-block rounded px-2 py-0.5 text-xs font-bold text-white" style={{ background: priorityColor(a ? p : null) }} data-testid="priority-badge">
      {label}
    </span>
  );
}

function List({ items }: { items: string[] }) {
  if (items.length === 0) return <p className="text-gray-600">{t("none_listed")}</p>;
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

// The AI assessment: priority, type, confidence as the AI's own estimate, evidence, missing information. Always hedged
// and always says a human must review it. Used by /report (the result), /incidents and the map's detail panel.
export function AssessmentPanel({ a }: { a: AssessmentWire | null }) {
  if (!a) return <p className="rounded bg-gray-100 p-3 text-sm" data-testid="assessment-none">{t("ai_not_run")}</p>;
  const x = a.assessment;
  if (a.status !== "ok") {
    return (
      <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm" data-testid="assessment-unavailable">
        <p>{t("ai_unavailable", { reason: a.failure_reason ?? "unknown" })}</p>
        <p className="font-semibold">{t("human_review_required")}</p>
      </div>
    );
  }
  return (
    <div className="space-y-3 text-sm" data-testid="assessment">
      <div className="flex flex-wrap items-center gap-2">
        <PriorityBadge a={a} />
        <span className="font-semibold" data-testid="assessment-type">{t(`type_${x.incident_type}`)}</span>
      </div>
      <p className="text-gray-700" data-testid="assessment-confidence">{t("ai_confidence", { pct: Math.round(x.confidence * 100) })}</p>
      <section>
        <h4 className="font-semibold">{t("section_evidence")}</h4>
        <List items={x.evidence} />
      </section>
      <section>
        <h4 className="font-semibold">{t("section_missing")}</h4>
        <List items={x.missing_information} />
      </section>
      <section>
        <h4 className="font-semibold">{t("section_action")}</h4>
        <p>{x.recommended_human_action}</p>
      </section>
      {x.possible_related_report_ids.length > 0 && (
        <section>
          <h4 className="font-semibold">{t("section_related")}</h4>
          <List items={x.possible_related_report_ids.map((id) => id.slice(0, 8))} />
        </section>
      )}
      <p className="rounded bg-gray-100 p-2 text-xs text-gray-700">
        {t("ai_advisory")} {t("human_review_required")}
        {a.provider === "mock" && <> {t("ai_mock_note")}</>}
        {a.provider && a.provider !== "mock" && <> {t("ai_provider", { provider: a.provider, model: a.model ?? "" })}</>}
      </p>
    </div>
  );
}

// The incident detail panel: the report as received (with its state and age, invariant 8) and its assessment.
export function IncidentDetail({ incident: i, onClose }: { incident: IncidentWire; onClose?: () => void }) {
  const gateway = i.state === "received" ? chipText("gateway", "en", i.received_at) : null;
  return (
    <article className="space-y-3 p-4" data-testid="incident-detail" aria-label="Incident detail">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-bold">{t(`kind_${i.kind}`)}</h3>
          <p className="text-xs text-gray-600">
            {t("unverified")} · {t("received_ago", { age: ageText(i.received_at, Date.now()) })}
          </p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="rounded border px-2 py-1 text-sm" data-testid="detail-close">
            {t("detail_close")}
          </button>
        )}
      </header>
      <AssessmentPanel a={i.assessment} />
      <section className="space-y-1 border-t pt-3 text-sm">
        <h4 className="font-semibold">{t("section_report")}</h4>
        {gateway && <p data-testid="detail-receipt">{gateway}</p>}
        {i.state !== "received" && <p>{chipText(i.state === "acknowledged" || i.state === "confirmed" || i.state === "cleared" ? i.state : "gateway", "en", i.received_at) ?? i.state}</p>}
        {i.situation && <p>{t("field_situation")}: {i.situation}</p>}
        {i.people && <p>{t("field_people")}: {i.people}</p>}
        {i.hazard_type && <p>{t("field_hazard")}: {i.hazard_type}{i.edge_id ? ` (${i.edge_id})` : ""}</p>}
        {i.note && <p data-testid="detail-note">{t("field_note")}: {i.note}</p>}
        <p className="text-gray-600">
          {t("field_where")}: {i.lat.toFixed(5)}, {i.lon.toFixed(5)} ({i.location_source === "gnss" ? `from the device, about ±${Math.round(i.accuracy_m)} m` : "entered by hand, accuracy unknown"})
        </p>
      </section>
    </article>
  );
}
