"use client";
import { useState } from "react";
import { sb } from "@/lib/sb";
import { Mark } from "@/ui/kit";

export default function Login() {
  const [mode, setMode] = useState<"start" | "magic" | "password">("start");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const redirectTo = typeof window !== "undefined" ? window.location.origin : undefined;

  const oauth = async (provider: "google" | "azure") => {
    setBusy(true); setMsg(null);
    const { error } = await sb().auth.signInWithOAuth({ provider, options: { redirectTo, scopes: provider === "azure" ? "email openid profile" : undefined } });
    if (error) { setMsg(error.message); setBusy(false); }
  };
  const magic = async () => {
    setBusy(true); setMsg(null);
    const { error } = await sb().auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } });
    setBusy(false);
    setMsg(error ? error.message : "Check your inbox — the sign-in link is on its way.");
  };
  const password = async () => {
    setBusy(true); setMsg(null);
    const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password: pw });
    setBusy(false);
    if (error) setMsg(error.message === "Invalid login credentials" ? "That ID or password doesn't match." : error.message);
  };

  return (
    <main className="min-h-dvh grid md:grid-cols-2">
      <section className="grad-diag relative overflow-hidden flex flex-col justify-between p-7 md:p-12 min-h-[42dvh]">
        <div className="flex items-center gap-2.5">
          <Mark size={36} progress={0.72} />
          <span className="font-bold tracking-tight text-[18px]">Kairos</span>
        </div>
        <div className="rise">
          <h1 className="serif text-[44px] md:text-[64px] leading-[0.95]">Every rupee,<br />a moment closer.</h1>
          <p className="mt-4 text-ink2 max-w-sm text-[15px] leading-relaxed">
            Money measured in time. Save first on payday, see one honest number for today, and watch your goals move closer — in days, not just rupees.
          </p>
        </div>
        <div className="text-[12px] text-ink2/80">a CoKindle Labs product</div>
        <div className="pointer-events-none absolute -right-24 -bottom-24 opacity-20"><Mark size={360} progress={0.72} k={false} /></div>
      </section>

      <section className="flex items-center justify-center p-6 md:p-12">
        <div className="w-full max-w-sm space-y-3 rise">
          <h2 className="text-[22px] font-bold mb-1">Sign in</h2>
          <p className="text-muted text-[14px] mb-4">Use your own account, or the demo login you were given.</p>

          {mode === "start" && (
            <>
              <button className="btn btn-ghost w-full h-12" disabled={busy} onClick={() => oauth("google")}><G /> Continue with Google</button>
              <button className="btn btn-ghost w-full h-12" disabled={busy} onClick={() => oauth("azure")}><Ms /> Continue with Microsoft</button>
              <button className="btn btn-ghost w-full h-12" disabled={busy} onClick={() => setMode("magic")}>Email me a sign-in link</button>
              <div className="flex items-center gap-3 py-2 text-muted text-[12px]"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              <button className="btn btn-primary w-full h-12" onClick={() => setMode("password")}>Demo login</button>
            </>
          )}

          {mode === "magic" && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); magic(); }}>
              <input className="input" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              <button className="btn btn-primary w-full h-12" disabled={busy || !email}>Send link</button>
              <button type="button" className="btn btn-quiet w-full" onClick={() => setMode("start")}>Back</button>
            </form>
          )}

          {mode === "password" && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); password(); }}>
              <div className="label">Login ID</div>
              <input className="input" autoComplete="username" placeholder="judge@kairos.demo" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              <div className="label">Password</div>
              <input className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
              <button className="btn btn-primary w-full h-12" disabled={busy || !email || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
              <button type="button" className="btn btn-quiet w-full" onClick={() => setMode("start")}>Back</button>
            </form>
          )}

          {msg && <p className="text-[13px] text-ink2 pt-1">{msg}</p>}
        </div>
      </section>
    </main>
  );
}

const G = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);
const Ms = () => (
  <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>
);
