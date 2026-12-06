"use client";
/* Screen time: like a web analytics "engaged time", kept inside Kairos.
   The clock runs only while a screen is open, the app is unlocked, the tab is visible and the person has
   done something (tap, key, scroll) in the last 2 minutes. Each stretch is saved as one row in screen_time;
   only admins can read the totals (kairos_screen_time). */
import { useEffect, useRef } from "react";
import { sb } from "./sb";

const IDLE_MS = 120_000;
const MIN_S = 2;

export function useScreenTime(screen: string, active: boolean, device: "phone" | "desktop") {
  const seg = useRef<{ screen: string; start: number; last: number } | null>(null);
  const token = useRef<string | null>(null);
  const live = useRef({ screen, active, device });
  useEffect(() => { live.current = { screen, active, device }; });

  useEffect(() => {
    const keep = () => sb().auth.getSession().then(({ data }) => { token.current = data.session?.access_token ?? null; });
    keep();
    const { data } = sb().auth.onAuthStateChange((_e, s) => { token.current = s?.access_token ?? null; });
    return () => data.subscription.unsubscribe();
  }, []);

  const flush = (unloading = false) => {
    const s = seg.current;
    seg.current = null;
    if (!s || !token.current) return;
    const end = Math.min(Date.now(), s.last + IDLE_MS);
    const seconds = Math.round((end - s.start) / 1000);
    if (seconds < MIN_S) return;
    const row = { screen: s.screen, started_at: new Date(s.start).toISOString(), seconds: Math.min(seconds, 14400), device: live.current.device };
    // keepalive lets the last stretch reach the server even as the tab closes
    fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/screen_time`, {
      method: "POST", keepalive: unloading,
      headers: { "Content-Type": "application/json", apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${token.current}`, Prefer: "return=minimal" },
      body: JSON.stringify(row),
    }).catch(() => {});
  };
  const begin = () => {
    const { screen: sc, active: on } = live.current;
    if (!on || document.visibilityState !== "visible") return;
    const now = Date.now();
    seg.current = { screen: sc, start: now, last: now };
  };

  // a new screen, or the lock opening/closing, ends one stretch and starts the next
  useEffect(() => { flush(); begin(); }, [screen, active]);

  useEffect(() => {
    const touch = () => {
      const s = seg.current, now = Date.now();
      if (!s) { begin(); return; }
      if (now - s.last > IDLE_MS) { flush(); begin(); } else s.last = now; // back from idle: a fresh stretch
    };
    const vis = () => (document.visibilityState === "visible" ? begin() : flush(true));
    const bye = () => flush(true);
    const ev = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    ev.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("pagehide", bye);
    const t = setInterval(() => { const s = seg.current; if (s && Date.now() - s.start > 600_000) { flush(); begin(); } }, 60_000); // save long stays every 10 min
    return () => {
      ev.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("pagehide", bye);
      clearInterval(t);
      flush(true);
    };
  }, []);
}
