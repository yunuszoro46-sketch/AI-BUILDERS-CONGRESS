"use client";

import { useEffect, useState } from "react";
import { uiText } from "@/lib/strings";

// UI pass (owner, 7 Nov): how fresh the page's data is. "Last update: 12 s ago", counting every second; when the last
// refresh failed it says so and keeps the age of the data still shown. Before the first load it says "Loading…".

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;

export default function LastUpdate({ at, failed }: { at: number | null; failed: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (at === null) {
    return <p role="status" className="text-sm text-ink-muted" data-testid="last-update">{failed ? t("lu_failed_first") : t("lu_loading")}</p>;
  }
  const s = Math.max(0, Math.floor((now - at) / 1000));
  const age = s < 60 ? t("lu_seconds", { n: s }) : t("lu_minutes", { n: Math.floor(s / 60) });
  return (
    <p role="status" className={`text-sm ${failed ? "rounded-md bg-warn-bg px-2 py-1 text-warn-ink" : "text-ink-muted"}`} data-testid="last-update" data-failed={failed ? "1" : "0"}>
      {failed ? t("lu_failed", { age }) : t("lu_ok", { age })}
    </p>
  );
}
