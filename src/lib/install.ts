"use client";
/*
 * Install Kairos as an app (PWA).
 * Chrome, Edge and Android fire `beforeinstallprompt`; a tiny script in the page head keeps that event in window.__kInstall
 * even if it fires before React is up. iPhone and iPad have no prompt: Safari's Share › Add to Home Screen is the only way.
 */
import { useEffect, useState } from "react";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
declare global { interface Window { __kInstall?: BIP | null } }

export const isStandalone = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
export const isIOS = () => typeof navigator !== "undefined" && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/** "installed" · "ready" (the browser will show its prompt) · "ios" (show the Share steps) · "manual" (use the browser menu) */
export function useInstall() {
  const [state, setState] = useState<"installed" | "ready" | "ios" | "manual">("manual");
  useEffect(() => {
    const read = () => setState(isStandalone() ? "installed" : window.__kInstall ? "ready" : isIOS() ? "ios" : "manual");
    read();
    const got = (e: Event) => { e.preventDefault(); window.__kInstall = e as BIP; read(); };
    const done = () => { window.__kInstall = null; setState("installed"); };
    window.addEventListener("beforeinstallprompt", got);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("beforeinstallprompt", got); window.removeEventListener("appinstalled", done); };
  }, []);
  const install = async () => {
    const ev = window.__kInstall;
    if (!ev) return false;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    window.__kInstall = null;
    setState(outcome === "accepted" ? "installed" : "manual");
    return outcome === "accepted";
  };
  return { state, install };
}
