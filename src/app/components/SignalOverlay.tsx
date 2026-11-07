"use client";

import { useEffect, useRef, useState } from "react";
import { uiText } from "@/lib/strings";

// S8b (owner, 7 Nov 2026; W8's flash and tone, built here): while signalling, the screen flashes, the phone beeps and
// (where supported) vibrates, so a team nearby can find the person. Only while this page is open; a big Stop ends it.
// The flash is 2 per second, under the 3-per-second limit for flashing content (WCAG 2.3.1). No new dependency: Web
// Audio and the Vibration API. With "reduce motion" set, the screen stays bright white instead of flashing.

const t = (key: string, lang: "en" | "bn" = "en") => uiText(key, lang) ?? key;

export default function SignalOverlay({ onStop }: { onStop: () => void }) {
  const [on, setOn] = useState(true);
  const stop = useRef<HTMLButtonElement>(null);
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null; // focus returns here when signalling stops
    stop.current?.focus();
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const flash = still ? null : setInterval(() => setOn((x) => !x), 250); // 2 flashes per second
    let audio: AudioContext | null = null;
    try {
      audio = new AudioContext();
    } catch {
      audio = null; // no sound on this browser; the flash still works
    }
    const beep = () => {
      if (!audio) return;
      if (audio.state === "suspended") void audio.resume(); // some browsers start audio suspended until a tap
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 2800; // a whistle-like pitch that carries through rubble noise
      gain.gain.value = 0.6;
      osc.connect(gain).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + 0.25);
    };
    beep();
    const tone = setInterval(beep, 600);
    const vibrate = () => navigator.vibrate?.([400, 200, 400]);
    vibrate();
    const buzz = setInterval(vibrate, 1200);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onStopRef.current(); }
      if (e.key === "Tab") { e.preventDefault(); stop.current?.focus(); } // the only control: keep focus on it
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      back?.focus?.();
      if (flash) clearInterval(flash);
      clearInterval(tone);
      clearInterval(buzz);
      navigator.vibrate?.(0);
      void audio?.close();
    };
  }, []);
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="signal-h" className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 p-6 text-center ${on ? "bg-white text-black" : "bg-black text-white"}`} data-testid="signal-overlay">
      <h2 id="signal-h" className="text-2xl font-bold">{t("tv_signalling")}</h2>
      <p lang="bn" className="text-xl">{t("tv_signalling", "bn")}</p>
      <button ref={stop} type="button" onClick={onStop} className="min-h-16 w-full max-w-sm rounded-xl border-4 border-current px-6 text-2xl font-bold" data-testid="signal-stop">
        {t("tv_signal_stop")} · <span lang="bn">{t("tv_signal_stop", "bn")}</span>
      </button>
    </div>
  );
}
