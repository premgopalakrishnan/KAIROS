"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Delete, Fingerprint } from "lucide-react";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Mark } from "@/ui/kit";

export async function hashPin(uid: string, pin: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const PK_KEY = (uid: string) => `kairos.passkey.${uid}`;

/** Registers a device passkey used to unlock the idle screen (stays on this device). */
export async function registerPasskey(uid: string, email: string) {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Kairos", id: location.hostname },
      user: { id: new TextEncoder().encode(uid.slice(0, 32)), name: email, displayName: email },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Passkey was not created");
  localStorage.setItem(PK_KEY(uid), btoa(String.fromCharCode(...new Uint8Array(cred.rawId))));
}
export function hasPasskey(uid: string) {
  try { return !!localStorage.getItem(PK_KEY(uid)); } catch { return false; }
}
async function unlockWithPasskey(uid: string) {
  const id = Uint8Array.from(atob(localStorage.getItem(PK_KEY(uid))!), (c) => c.charCodeAt(0));
  const r = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id }], userVerification: "required", timeout: 60000 } });
  return !!r;
}

export function useIdleLock(minutes: number, uid?: string) {
  const [locked, setLocked] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    if (!uid) return;
    try { if (sessionStorage.getItem("kairos.locked") === "1") setLocked(true); } catch {}
    last.current = Date.now();
    const bump = () => { last.current = Date.now(); };
    const evs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"];
    evs.forEach((e) => addEventListener(e, bump, { passive: true }));
    const vis = () => { if (document.visibilityState === "visible" && Date.now() - last.current > minutes * 60000) setLocked(true); };
    document.addEventListener("visibilitychange", vis);
    const iv = setInterval(() => { if (Date.now() - last.current > minutes * 60000) setLocked(true); }, 5000);
    return () => { evs.forEach((e) => removeEventListener(e, bump)); document.removeEventListener("visibilitychange", vis); clearInterval(iv); };
  }, [minutes, uid]);
  useEffect(() => { try { sessionStorage.setItem("kairos.locked", locked ? "1" : "0"); } catch {} }, [locked]);
  const unlock = useCallback(() => { last.current = Date.now(); setLocked(false); }, []);
  return { locked, unlock };
}

export default function Lock({ onUnlock }: { onUnlock: () => void }) {
  const { data } = useStore();
  const uid = data!.profile.id;
  const pinHash = (data!.profile as unknown as { pin_hash?: string | null }).pin_hash;
  const [pin, setPin] = useState("");
  const [shake, setShake] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const pk = hasPasskey(uid);

  const tryPin = useCallback(async (p: string) => {
    if (!pinHash) return;
    if ((await hashPin(uid, p)) === pinHash) onUnlock();
    else { setShake((s) => s + 1); setPin(""); setMsg("That PIN doesn't match"); }
  }, [pinHash, uid, onUnlock]);

  useEffect(() => { if (pin.length >= 4 && pin.length <= 6 && pinHash) { const t = setTimeout(() => tryPin(pin), pin.length === 6 ? 0 : 450); return () => clearTimeout(t); } }, [pin, pinHash, tryPin]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) setPin((p) => (p + e.key).slice(0, 6)); if (e.key === "Backspace") setPin((p) => p.slice(0, -1)); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []);

  const passkey = async () => { try { if (await unlockWithPasskey(uid)) onUnlock(); } catch { setMsg("Passkey cancelled"); } };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center backdrop-blur-xl" style={{ background: "linear-gradient(135deg, rgba(138,68,121,.92), rgba(91,42,94,.94) 55%, rgba(46,21,51,.97))" }}>
      <div className="w-full max-w-[320px] px-6 flex flex-col items-center">
        <Mark size={64} progress={0.72} pulse />
        <div className="serif text-[30px] mt-3">Kairos is locked</div>
        <div className="text-ink2 text-[13px] mb-6">{pinHash ? "Enter your PIN" : "Unlock with your passkey"}</div>
        {pinHash && (
          <motion.div key={shake} animate={shake ? { x: [0, -10, 10, -6, 6, 0] } : {}} transition={{ duration: 0.35 }} className="flex gap-3 mb-6">
            {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => <span key={i} className={`w-3.5 h-3.5 rounded-full border-2 border-ink ${i < pin.length ? "bg-ink" : ""}`} />)}
          </motion.div>
        )}
        {pinHash && (
          <div className="grid grid-cols-3 gap-3 w-full">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => <Key key={n} onClick={() => setPin((p) => (p + n).slice(0, 6))}>{n}</Key>)}
            <Key onClick={passkey} disabled={!pk}><Fingerprint size={22} /></Key>
            <Key onClick={() => setPin((p) => (p + "0").slice(0, 6))}>0</Key>
            <Key onClick={() => setPin((p) => p.slice(0, -1))}><Delete size={20} /></Key>
          </div>
        )}
        {!pinHash && (
          <div className="w-full space-y-2">
            {pk && <button className="btn btn-primary w-full" onClick={passkey}><Fingerprint size={18} /> Unlock with passkey</button>}
            <button className="btn btn-ghost w-full" onClick={onUnlock}>Continue</button>
          </div>
        )}
        <div className="h-6 mt-3 text-[13px] text-ink2">{msg}</div>
        <button className="text-[12px] text-ink2 underline mt-2" onClick={() => sb().auth.signOut()}>Sign out instead</button>
      </div>
    </div>
  );
}

function Key({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button disabled={disabled} onClick={onClick} className="press h-16 rounded-2xl bg-white/10 border border-white/15 text-[24px] font-semibold grid place-items-center disabled:opacity-30">{children}</button>;
}
