"use client";
/* In-app time tracking: while someone is signed in, past the passkey lock and the tab is visible,
   one heartbeat a minute goes to app_activity with the screen they are on. The lock screen, a hidden tab
   or signing out stops it. Heartbeats under 3 minutes apart make one visit; each heartbeat is one minute.
   Only admins can read the table (Settings › Screen time). */
import { useEffect, useRef } from "react";
import { sb } from "./sb";

const BEAT_MS = 60_000;

export function useScreenTime(screen: string, active: boolean) {
  const screenRef = useRef(screen);
  useEffect(() => { screenRef.current = screen; }, [screen]);

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let session: string | null = null;
    let signedIn = true;
    const beat = () => {
      if (!signedIn || !session) return;
      sb().from("app_activity").insert({ session_started_at: session, screen: screenRef.current }).then(() => {}, () => {});
    };
    const start = () => {
      if (timer || !signedIn || document.visibilityState !== "visible") return;
      session = new Date().toISOString();
      timer = setInterval(beat, BEAT_MS);
    };
    const stop = () => { if (timer) clearInterval(timer); timer = null; session = null; };
    const vis = () => (document.visibilityState === "visible" ? start() : stop());
    const { data } = sb().auth.onAuthStateChange((e, s) => { signedIn = !!s && e !== "SIGNED_OUT"; if (!signedIn) stop(); else start(); });
    document.addEventListener("visibilitychange", vis);
    start();
    return () => { stop(); document.removeEventListener("visibilitychange", vis); data.subscription.unsubscribe(); };
  }, [active]);
}
