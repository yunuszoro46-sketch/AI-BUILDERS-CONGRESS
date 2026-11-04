"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { uiText } from "@/lib/strings";

// S1: sign in for coordinators and field responders. Citizens never need an account (they use /report). The session
// lives in an HttpOnly cookie; this page only ever sees who is signed in, never a token.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
type Who = { kind: "coordinator" | "field_responder"; username: string; organisation: string; team: string | null };
const input = "mt-1 w-full rounded-md border border-line-strong bg-raised px-3 py-2 text-base text-ink";

export default function LoginPage() {
  const [who, setWho] = useState<Who | null | undefined>(undefined); // undefined = still checking
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    fetch("/api/session", { cache: "no-store" })
      .then(async (r) => setWho(r.ok ? ((await r.json()) as { actor: Who }).actor : null))
      .catch(() => setWho(null));
  }, []);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: username.trim(), password }) });
      if (res.ok) {
        setWho(((await res.json()) as { actor: Who }).actor);
        setPassword("");
        requestAnimationFrame(() => heading.current?.focus());
      } else if (res.status === 429) {
        setError(t("lg_backoff", { s: res.headers.get("retry-after") ?? "?" }));
      } else if (res.status === 401) {
        setError(t("lg_invalid"));
      } else {
        setError(t("lg_failed"));
      }
    } catch {
      setError(t("lg_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/session", { method: "DELETE" }).catch(() => {});
    setWho(null);
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <main className="mx-auto max-w-md space-y-4 p-4 pt-10">
        {who === undefined ? null : who ? (
          <section className="space-y-3 rounded-lg border border-line bg-surface p-4" data-testid="signed-in">
            <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">
              {t("lg_signed_in", { user: who.username })}
            </h1>
            <p className="text-sm">
              <strong>{t(`lg_role_${who.kind}`)}</strong> · {who.organisation}
            </p>
            {who.team && <p className="text-sm">{t("lg_team", { team: who.team })}</p>}
            <p className="rounded-md bg-warn-bg p-2 text-sm text-warn-ink">{t("lg_simulated")}</p>
            {who.kind === "coordinator" ? (
              <Link href="/ops" className="inline-block rounded-md bg-action px-4 py-2 font-semibold text-action-ink" data-testid="open-workspace">
                {t("lg_open_workspace")}
              </Link>
            ) : (
              <Link href="/field" className="inline-block rounded-md bg-action px-4 py-2 font-semibold text-action-ink" data-testid="open-field">
                {t("lg_open_field")}
              </Link>
            )}
            <button type="button" onClick={signOut} className="block min-h-11 rounded-md border border-line-strong px-4 py-2 text-sm hover:bg-raised" data-testid="sign-out">
              {t("lg_sign_out")}
            </button>
          </section>
        ) : (
          <>
            <h1 className="text-xl font-semibold">{t("lg_title")}</h1>
            <p className="text-sm text-ink-muted">{t("lg_intro")}</p>
            <p className="text-sm">
              <Link href="/report" className="text-focus underline">
                {t("lg_report_link")}
              </Link>
            </p>
            <form onSubmit={signIn} className="space-y-4 rounded-lg border border-line bg-surface p-4" data-testid="login-form">
              <div>
                <label htmlFor="username" className="block text-sm font-semibold">{t("lg_username")}</label>
                <input id="username" name="username" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} className={input} aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} />
              </div>
              <div>
                <label htmlFor="password" className="block text-sm font-semibold">{t("lg_password")}</label>
                <input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={input} aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} />
              </div>
              {error && (
                <p id="login-error" role="alert" className="rounded-md bg-danger-bg p-2 text-sm text-danger-ink" data-testid="login-error">
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy} className="w-full rounded-md bg-action py-2.5 font-semibold text-action-ink disabled:opacity-60" data-testid="login-submit">
                {busy ? t("lg_signing_in") : t("lg_submit")}
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
