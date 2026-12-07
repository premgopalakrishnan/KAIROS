"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Delete } from "lucide-react";
import { sb } from "@/lib/sb";
import { CoKindleCredit, Mark } from "@/ui/kit";

/*
  The passkey: a 6-digit code every login must have. It is checked on the server (bcrypt, 5 tries then a 5-minute wait),
  never stored in the browser. An admin gives a starting passkey when creating a login and can reset anyone's;
  a reset passkey must be changed at the next unlock.
*/
type Mode = "checking" | "open" | "locked" | "setup" | "change";
const SEEN = "kairos.seen";
const isPreview = () => typeof window !== "undefined" && (window as unknown as { __kairosPreview?: boolean }).__kairosPreview === true;

export function useLockGate(minutes: number, uid?: string) {
  const [mode, setMode] = useState<Mode>("checking");
  const last = useRef(0);
  const mins = Math.max(1, minutes || 2);
  // only an unlocked screen counts as "in use": taps on the lock screen itself must never keep the session alive,
  // and once Kairos locks, a refresh has to land on the lock again
  const modeRef = useRef<Mode>(mode);
  useEffect(() => { modeRef.current = mode; if (mode === "locked" || mode === "setup" || mode === "change") { try { sessionStorage.removeItem(SEEN); } catch {} } }, [mode]);

  // first look: no passkey yet → set one; a fresh tab or a long gap → locked
  useEffect(() => {
    if (!uid) return;
    if (isPreview()) { setMode("open"); return; }
    let live = true;
    sb().rpc("kairos_pin_status").then(({ data, error }) => {
      if (!live) return;
      if (error) { setMode("locked"); return; }
      const st = data as { has_pin: boolean; must_change: boolean };
      if (!st.has_pin) return setMode("setup");
      let seen = 0; try { seen = Number(sessionStorage.getItem(SEEN) || 0); } catch {}
      setMode(seen && Date.now() - seen < mins * 60000 ? "open" : "locked");
    });
    return () => { live = false; };
  }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // idle: lock after the chosen minutes without a touch, or on coming back to a stale tab
  useEffect(() => {
    if (!uid || isPreview()) return;
    last.current = Date.now();
    const bump = () => { if (modeRef.current !== "open") return; last.current = Date.now(); try { sessionStorage.setItem(SEEN, String(last.current)); } catch {} };
    const evs = ["pointerdown", "keydown", "wheel", "touchstart"];
    evs.forEach((e) => addEventListener(e, bump, { passive: true }));
    const stale = () => Date.now() - last.current > mins * 60000;
    const vis = () => { if (document.visibilityState === "visible" && stale()) setMode((m) => (m === "open" ? "locked" : m)); };
    document.addEventListener("visibilitychange", vis);
    const iv = setInterval(() => { if (stale()) setMode((m) => (m === "open" ? "locked" : m)); }, 5000);
    return () => { evs.forEach((e) => removeEventListener(e, bump)); document.removeEventListener("visibilitychange", vis); clearInterval(iv); };
  }, [mins, uid]);

  // the app is painted again only once the lock begins to fade, so it never flashes through
  const [reveal, setReveal] = useState(false);
  useEffect(() => { if (mode !== "open") setReveal(false); }, [mode]); // eslint-disable-line react-hooks/set-state-in-effect
  const startReveal = useCallback(() => setReveal(true), []);
  const open = useCallback(() => { last.current = Date.now(); try { sessionStorage.setItem(SEEN, String(last.current)); } catch {} setMode("open"); }, []);
  return { mode, setMode, open, reveal, startReveal };
}

export default function Lock({ mode, onOpen, onReveal, onChange }: { mode: Mode; onOpen: () => void; onReveal?: () => void; onChange: (m: Mode) => void }) {
  const [pin, setPin] = useState("");
  const [first, setFirst] = useState<string | null>(null);   // new passkey, waiting for the repeat
  const [old, setOld] = useState<string | null>(null);       // the passkey that just unlocked (for a forced change)
  const [shake, setShake] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false); // the lock fades away instead of vanishing
  const setting = mode === "setup" || mode === "change";
  // a right passkey: the emerald bar finishes, says so, and the lock melts away
  const pass = useCallback(() => { setLeaving(true); onReveal?.(); setTimeout(() => { onOpen(); setLeaving(false); setPin(""); }, 520); }, [onOpen, onReveal]);

  // a wrong passkey: the filled dots turn a soft red and shake, then clear for the next try
  const [bad, setBad] = useState(false);
  const fail = (m: string) => { setShake((s) => s + 1); setMsg(m); setBad(true); setTimeout(() => { setBad(false); setPin(""); }, 650); };

  const submit = useCallback(async (p: string) => {
    setBusy(true);
    try {
      if (mode === "locked") {
        // never hang on a slow network: after 12 seconds the dots clear and it says so, instead of freezing
        const res = await Promise.race([
          sb().rpc("kairos_pin_check", { pin: p }),
          new Promise<{ data: null; error: { message: string } }>((ok) => setTimeout(() => ok({ data: null, error: { message: "Couldn't reach Kairos to check it. Try again." } }), 12000)),
        ]);
        const { data, error } = res as { data: unknown; error: { message: string } | null };
        if (error) return fail(error.message);
        const r = data as { ok: boolean; must_change?: boolean; wait?: number; left?: number; reason?: string };
        if (r.ok && r.must_change) { setOld(p); setPin(""); setMsg(null); onChange("change"); return; }
        if (r.ok) { setMsg(null); pass(); return; }
        if (r.reason === "no_pin") { setPin(""); onChange("setup"); return; }
        return fail(r.wait ? `Too many tries. Wait ${Math.ceil(r.wait / 60)} min.` : `That passkey doesn't match · ${r.left} ${r.left === 1 ? "try" : "tries"} left`);
      }
      // setup / change: type it, then repeat it
      if (!first) { setFirst(p); setPin(""); setMsg(null); return; }
      if (p !== first) { setFirst(null); return fail("They didn't match. Start again."); }
      const { data: set, error } = await sb().rpc("kairos_pin_set", { old_pin: old, new_pin: p });
      const why = error?.message ?? ((set as { ok?: boolean; error?: string } | null)?.ok === false ? (set as { error?: string }).error ?? "That didn't work" : null);
      if (why) { setFirst(null); return fail(why); }
      setFirst(null); setOld(null); setMsg(null); pass();
    } finally { setBusy(false); }
  }, [mode, first, old, pass, onChange]);

  useEffect(() => { if (pin.length === 6 && !busy && !leaving) submit(pin); }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps
  // keys are ignored while the passkey is being checked, so a fast typist never overfills or restarts it
  const lockedOut = busy || leaving || bad;
  // while the server checks, the dots only pulse in their own colour; green is earned by a right passkey, red by a wrong one
  const checking = busy || leaving;
  const press = useCallback((d: string) => { if (!lockedOut) setPin((p) => (p.length >= 6 ? p : p + d)); }, [lockedOut]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.repeat) return; if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); } if (e.key === "Backspace" && !lockedOut) setPin((p) => p.slice(0, -1)); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [press, lockedOut]);

  const title = mode === "setup" ? "Set your passkey" : mode === "change" ? "Make it yours" : "Kairos is locked";
  const sub = setting
    ? first ? "Type it once more" : mode === "change" ? "Your admin gave you a starting passkey. Pick your own 6 digits." : "Pick 6 digits. You'll use them every time Kairos locks."
    : "Enter your 6-digit passkey";

  return (
    <div className="scene-dark fixed inset-0 z-[80] grid place-items-center lock-scene" data-leaving={leaving} style={{ visibility: "visible" }}>
      <div className="w-full max-w-[320px] px-6 flex flex-col items-center">
        <Mark size={64} progress={0.72} pulse />
        <div className="serif text-[30px] mt-3 text-center">{title}</div>
        <div className="text-ink2 text-[13px] mb-6 text-center">{sub}</div>
        {/* once all six are in, the dots turn a soft emerald and ripple along the row while the passkey is checked, then Kairos opens */}
        <motion.div key={shake} animate={shake ? { x: [0, -10, 10, -6, 6, 0] } : {}} transition={{ duration: 0.35 }} className="flex gap-3 mb-6 h-[22px] items-center pin-dots" data-wait={busy && !leaving} data-check={leaving} data-bad={bad} role="status" aria-label={checking ? "Checking your passkey" : undefined}>
          {Array.from({ length: 6 }).map((_, i) => <span key={i} className="pin-dot" data-on={i < pin.length || checking} style={{ animationDelay: `${i * 90}ms` }} />)}
        </motion.div>
        <div className="grid grid-cols-3 gap-3 w-full">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => <Key key={n} onPress={() => press(n)}>{n}</Key>)}
          <Key onPress={() => { if (!lockedOut) { setPin(""); setMsg(null); } }} label="Clear all"><span className="text-[14px] font-bold tracking-wide">Clear</span></Key>
          <Key onPress={() => press("0")}>0</Key>
          <Key onPress={() => { if (!lockedOut) setPin((p) => p.slice(0, -1)); }} label="Delete"><Delete size={20} /></Key>
        </div>
        <div className="min-h-6 mt-3 text-[13px] text-ink2 text-center">{msg}</div>
        {mode === "locked" && <div className="text-[12px] text-ink2 mt-1 text-center opacity-80">Forgot it? Ask your admin to reset your passkey.</div>}
        <button className="text-[12px] text-ink2 underline mt-3" onClick={() => sb().auth.signOut()}>Sign out instead</button>
        <CoKindleCredit className="mt-6 opacity-80" />
      </div>
    </div>
  );
}

/* a key fires the moment the finger lands (not on release), so quick taps never get lost; keyboard Enter/Space still works */
function Key({ children, onPress, label }: { children: React.ReactNode; onPress: () => void; label?: string }) {
  return <button type="button" aria-label={label} onPointerDown={(e) => { e.preventDefault(); onPress(); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPress(); } }}
    className="pin-key h-16 rounded-2xl bg-white/10 border border-white/15 text-[24px] font-semibold grid place-items-center select-none touch-manipulation">{children}</button>;
}

/* Settings: change your own passkey (current one required) */
export function ChangePasskey({ toast }: { toast: (m: string) => void }) {
  const [cur, setCur] = useState(""), [n1, setN1] = useState(""), [n2, setN2] = useState("");
  const [busy, setBusy] = useState(false);
  const d = (v: string) => v.replace(/\D/g, "").slice(0, 6);
  const save = async () => {
    if (n1.length !== 6) return toast("The passkey is 6 digits");
    if (n1 !== n2) return toast("The two new passkeys don't match");
    setBusy(true);
    const { data: set, error } = await sb().rpc("kairos_pin_set", { old_pin: cur, new_pin: n1 });
    setBusy(false);
    if (error) return toast(error.message);
    if ((set as { ok?: boolean } | null)?.ok === false) return toast((set as { error?: string }).error ?? "That didn't work");
    setCur(""); setN1(""); setN2(""); toast("Passkey changed. Use it the next time Kairos locks.");
  };
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] mt-4">
      <input className="input" type="password" inputMode="numeric" autoComplete="off" placeholder="Current passkey" value={cur} onChange={(e) => setCur(d(e.target.value))} />
      <input className="input" type="password" inputMode="numeric" autoComplete="off" placeholder="New 6 digits" value={n1} onChange={(e) => setN1(d(e.target.value))} />
      <input className="input" type="password" inputMode="numeric" autoComplete="off" placeholder="New, again" value={n2} onChange={(e) => setN2(d(e.target.value))} />
      <button className="btn btn-primary shrink-0" disabled={busy || cur.length !== 6 || n1.length !== 6 || n2.length !== 6} onClick={save}>{busy ? "Saving…" : "Change passkey"}</button>
    </div>
  );
}
