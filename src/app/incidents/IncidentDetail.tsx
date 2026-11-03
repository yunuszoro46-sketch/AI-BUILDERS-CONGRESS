"use client";

import { useEffect, useRef, useState } from "react";
import { effectivePriority } from "@/lib/incident-filter";
import { ageText, priorityColor, priorityLetter, type AssessmentWire, type IncidentWire } from "@/lib/incident-view";
import { chipText, uiText } from "@/lib/strings";
import { distanceM } from "@/lib/ward";

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;

// Priority is always text + letter + colour (never colour alone). Unassessed and unavailable are "unknown".
export function PriorityBadge({ a }: { a: AssessmentWire | null }) {
  const p = a?.status === "ok" ? a.assessment.priority : "unknown";
  const label = a ? t(`priority_${p}`) : t("not_assessed");
  return (
    <span className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-bold text-p-ink" style={{ background: priorityColor(a ? p : null) }} data-testid="priority-badge">
      <span aria-hidden="true" className="tabular">{priorityLetter(a ? p : null)}</span>
      {label}
    </span>
  );
}

function List({ items, empty }: { items: string[]; empty?: string }) {
  if (items.length === 0) return <p className="text-ink-muted">{empty ?? t("none_listed")}</p>;
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((x, i) => <li key={i}>{x}</li>)}
    </ul>
  );
}

function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="space-y-1.5 border-t border-line pt-3" aria-labelledby={id}>
      <h3 id={id} className="text-sm font-semibold text-ink">{title}</h3>
      <div className="text-sm text-ink">{children}</div>
    </section>
  );
}

const clock = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

// The incident detail panel, in the order a reviewer needs it: 1 priority and verification state, 2 what happened,
// 3 where, 4 why the AI said so, 5 what is uncertain, 6 what is missing, 7 similar reports, 8 suggested next step,
// 9 the original report, 10 the timeline. 9 and 10 are collapsed. No control here changes a report.
export function IncidentDetail({ incident: i, all, onSelect, onBack }: { incident: IncidentWire; all: IncidentWire[]; onSelect: (id: string) => void; onBack?: () => void }) {
  const [copied, setCopied] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // Opening a report moves focus to its title, so keyboard and screen-reader users land in the panel.
  useEffect(() => heading.current?.focus(), [i.id]);
  const a = i.assessment;
  const ok = a?.status === "ok" ? a.assessment : null;
  const state = i.state === "received" ? t("state_received") : (chipText(i.state === "acknowledged" || i.state === "confirmed" || i.state === "cleared" ? i.state : "gateway", "en", i.received_at) ?? i.state);
  const link = typeof window === "undefined" ? `/incidents#${i.id}` : `${window.location.origin}/incidents#${i.id}`;
  const related = (ok?.possible_related_report_ids ?? []).map((id) => ({ id, r: all.find((x) => x.id === id) }));
  const timeline = [
    { at: i.created_at, label: t("tl_device") },
    { at: i.received_at, label: i.state === "received" ? chipText("gateway", "en", i.received_at) ?? t("tl_gateway") : t("tl_gateway") },
    a?.assessed_at ? { at: a.assessed_at, label: `${t("tl_ai")}${a.provider ? ` (${a.provider})` : ""}` } : { at: "", label: t("tl_ai_none") },
  ];

  return (
    <article className="space-y-3 p-4" data-testid="incident-detail" aria-label="Incident detail">
      {onBack && (
        <button type="button" onClick={onBack} className="rounded-md border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-raised" data-testid="detail-back">
          ← {t("back_to_queue")}
        </button>
      )}
      {/* 1. priority and verification state */}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge a={a} />
          <span className="rounded-sm border border-line-strong px-2 py-0.5 text-xs font-semibold text-ink">{t("unverified")}</span>
        </div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-bold text-ink outline-none" data-testid="detail-title">
          {ok ? t(`type_${ok.incident_type}`) : t(`kind_${i.kind}`)}
        </h2>
        <p className="text-sm text-ink-muted">{state} · {t("received_ago", { age: ageText(i.received_at, Date.now()) })}</p>
        <p className="rounded-md bg-raised p-2 text-sm text-ink" data-testid="verification-required">
          <strong>{t("verification_required")}.</strong> {t("verification_note")}
        </p>
      </header>

      {a?.status === "unavailable" && <p className="rounded-md bg-warn-bg p-3 text-sm text-warn-ink" data-testid="assessment-unavailable">{t("ai_unavailable", { reason: a.failure_reason ?? "unknown" })}</p>}
      {!a && i.assessment_status === "unavailable" && <p className="rounded-md bg-warn-bg p-3 text-sm text-warn-ink" data-testid="assessment-unavailable">{t("ai_unavailable", { reason: i.assessment_failure ?? "unknown" })}</p>}
      {!a && i.assessment_status === "pending" && <p role="status" className="rounded-md bg-raised p-3 text-sm" data-testid="assessment-pending">{t("ai_pending")}</p>}

      {/* 2. what happened */}
      <Section title={t("sec_what")} id="sec-what">
        <p data-testid="detail-note">{i.note ?? <span className="text-ink-muted">No description was written.</span>}</p>
        <p className="text-ink-muted">
          {i.situation && i.situation !== "unknown" && <>{t("field_situation")}: {i.situation}. </>}
          {i.people && <>{t("field_people")}: {i.people}. </>}
          {i.hazard_type && <>{t("field_hazard")}: {i.hazard_type}.</>}
        </p>
      </Section>

      {/* 3. where */}
      <Section title={t("sec_where")} id="sec-where">
        <p className="tabular">{i.lat.toFixed(5)}, {i.lon.toFixed(5)}</p>
        <p className="text-ink-muted">{i.location_source === "gnss" ? `From the reporter's device, about ±${Math.round(i.accuracy_m)} m.` : "Chosen by hand on a map. Accuracy unknown."}</p>
      </Section>

      {ok && (
        <>
          {/* 4. why */}
          <Section title={t("sec_why")} id="sec-why">
            <List items={ok.evidence} empty="The AI listed no evidence." />
          </Section>
          {/* 5. uncertainty */}
          <Section title={t("sec_uncertain")} id="sec-uncertain">
            <p data-testid="assessment-confidence" className="font-medium">{t("ai_confidence", { pct: Math.round(ok.confidence * 100) })}</p>
            <div className="h-2 w-full rounded-sm bg-raised" role="presentation"><div className="h-2 rounded-sm bg-ink-muted" style={{ width: `${Math.round(ok.confidence * 100)}%` }} /></div>
            <p className="text-ink-muted">{t("uncertain_text")}</p>
          </Section>
          {/* 6. missing */}
          <Section title={t("sec_missing")} id="sec-missing">
            <List items={ok.missing_information} />
          </Section>
          {/* 7. similar */}
          <Section title={t("sec_similar")} id="sec-similar">
            {related.length === 0 ? (
              <p className="text-ink-muted">{t("similar_none")}</p>
            ) : (
              <ul className="space-y-1.5" data-testid="related-list">
                {related.map(({ id, r }) => (
                  <li key={id}>
                    {r ? (
                      <button type="button" onClick={() => onSelect(id)} className="w-full rounded-md border border-line-strong bg-raised p-2 text-left hover:bg-surface">
                        <span className="font-medium">{r.note?.slice(0, 80) ?? t(`kind_${r.kind}`)}</span>
                        <span className="block text-xs text-ink-muted">{Math.round(distanceM(i.lat, i.lon, r.lat, r.lon))} m away · {t("received_ago", { age: ageText(r.received_at, Date.now()) })}</span>
                      </button>
                    ) : <span className="text-ink-muted">Report {id.slice(0, 8)} (not in the current list)</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-ink-muted">{t("similar_note")}</p>
          </Section>
          {/* 8. suggested next step */}
          <Section title={t("sec_action")} id="sec-action">
            <p data-testid="recommended-action">{ok.recommended_human_action}</p>
          </Section>
        </>
      )}

      <p className="rounded-md bg-raised p-2 text-xs text-ink-muted">
        {t("ai_advisory")}{a?.provider === "mock" && <> {t("ai_mock_note")}</>}{a?.provider && a.provider !== "mock" && <> {t("ai_provider", { provider: a.provider, model: a.model ?? "" })}</>}
      </p>

      {/* 9. original report */}
      <details className="border-t border-line pt-3" data-testid="original-report">
        <summary className="cursor-pointer text-sm font-semibold text-ink">{t("sec_original")}</summary>
        <dl className="mt-2 space-y-1 text-sm">
          <div><dt className="inline text-ink-muted">{t("report_id_label")}: </dt><dd className="inline break-all tabular" data-testid="report-id">{i.id}</dd></div>
          <div><dt className="inline text-ink-muted">Kind: </dt><dd className="inline">{t(`kind_${i.kind}`)}</dd></div>
          {i.edge_id && <div><dt className="inline text-ink-muted">Street: </dt><dd className="inline tabular">{i.edge_id}</dd></div>}
          <div><dt className="inline text-ink-muted">Language: </dt><dd className="inline">{i.lang === "bn" ? t("lang_bn") : t("lang_en")}</dd></div>
        </dl>
        <button
          type="button"
          className="mt-2 rounded-md border border-line-strong px-3 py-1.5 text-sm hover:bg-raised"
          onClick={() => { void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {}); }}
        >
          {copied ? t("link_copied") : t("copy_link")}
        </button>
        <p role="status" className="sr-only">{copied ? t("link_copied") : ""}</p>
      </details>

      {/* 10. timeline */}
      <details className="border-t border-line pt-3" data-testid="timeline">
        <summary className="cursor-pointer text-sm font-semibold text-ink">{t("sec_timeline")}</summary>
        <ol className="mt-2 space-y-1 border-l-2 border-line-strong pl-3 text-sm">
          {timeline.map((e, k) => (
            <li key={k}><span className="tabular text-ink-muted">{e.at ? clock(e.at) : "—"}</span> · {e.label}</li>
          ))}
        </ol>
        {effectivePriority(i) === "unknown" && <p className="mt-2 text-xs text-ink-muted">Priority is unknown until a person reads the report.</p>}
      </details>
    </article>
  );
}
