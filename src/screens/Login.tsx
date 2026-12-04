"use client";
import { useState } from "react";
import { ArrowRight, Hourglass, Mail, Sparkles, Wallet } from "lucide-react";
import { sb } from "@/lib/sb";
import { Mark, Pills } from "@/ui/kit";

type Mode = "signin" | "link";

export default function Login() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const redirectTo = typeof window !== "undefined" ? window.location.origin : undefined;

  const submit = async () => {
    setBusy(true); setMsg(null);
    // a plain username (e.g. "judge1") is stored in Supabase Auth as judge1@kairos.app
    const e = email.trim().includes("@") ? email.trim() : `${email.trim().toLowerCase()}@kairos.app`;
    if (mode === "link") {
      // links only for logins an admin has created
      const { error } = await sb().auth.signInWithOtp({ email: e, options: { emailRedirectTo: redirectTo, shouldCreateUser: false } });
      setMsg(error ? (/signups? not allowed|not found/i.test(error.message) ? "No Kairos login for that email. Ask an admin to add you." : error.message) : "Check your inbox. The sign-in link is on its way.");
    } else {
      const { error } = await sb().auth.signInWithPassword({ email: e, password: pw });
      if (error) setMsg(error.message === "Invalid login credentials" ? "That email or password doesn't match." : error.message);
    }
    setBusy(false);
  };

  return (
    <main className="min-h-dvh grid md:grid-cols-[1.05fr_1fr] p-3 gap-3">
      <section className="auth-hero rounded-[26px] relative overflow-hidden flex flex-col justify-between p-7 md:p-12 min-h-[62dvh] md:min-h-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hero.webp" alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover object-[60%_35%] hero-drift" />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(30,10,30,.25) 0%, rgba(30,10,30,0) 30%, rgba(30,10,30,.35) 50%, rgba(25,8,26,.9) 78%, rgba(25,8,26,.95) 100%)" }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/lockup-dark.png" alt="Kairos" className="relative h-[46px] w-auto self-start" />
        <div className="relative rise max-w-lg">
          <div className="text-[11px] font-extrabold tracking-[.22em] uppercase text-[#E9C98A]/80 mb-4">Money, shown as time</div>
          <h1 className="text-[36px] md:text-[60px] font-extrabold tracking-tight leading-[1.02] text-white">A moment closer to <span className="gold-glass">your goal.</span></h1>
          <p className="mt-5 text-[15px] leading-relaxed text-white/80 max-w-md hidden md:block">Every rupee you save is time bought back. Kairos shows what each spend costs in days of work, and how close each month brings you to the life you&apos;re working towards.</p>
          <div className="hidden md:flex flex-wrap gap-2 mt-6 text-[12.5px] font-semibold text-white/90">
            {[[<Hourglass key="a" size={14} />, "Time banked"], [<Wallet key="b" size={14} />, "Safe to spend today"], [<Sparkles key="c" size={14} />, "A coach that keeps you honest"]].map(([i, t], n) => (
              <span key={n} className="hero-chip">{i}{t}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="flex items-center justify-center p-4 md:p-10">
        <div className="auth-card w-full max-w-[380px] p-7 rise">
          <h2 className="text-[24px] font-extrabold tracking-tight">Welcome back</h2>
          <p className="text-muted text-[13px] mt-1">Sign in with the login an admin gave you.</p>
          <div className="mt-5"><Pills size="sm" className="w-full" value={mode} onChange={(v) => { setMode(v); setMsg(null); }}
            options={[{ value: "signin", label: "Password" }, { value: "link", label: "Email link" }]} /></div>
          <form className="space-y-3.5 mt-5" onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
            <label className="block"><span className="auth-label">Username or email</span>
              <input className="auth-input" type="text" autoComplete="username" autoCapitalize="none" required placeholder="e.g. judge1" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {mode !== "link" && (
              <label className="block"><span className="auth-label">Password</span>
                <input className="auth-input" type="password" autoComplete="current-password" required placeholder="••••••••" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
            )}
            <button className="auth-btn" disabled={busy || !email || (mode !== "link" && !pw)}>
              {busy ? "One moment…" : mode === "link" ? <><Mail size={15} /> Send me a link</> : <>Sign in <ArrowRight size={15} /></>}
            </button>
          </form>
          {msg && <p className="text-[13px] text-ink2 mt-3">{msg}</p>}
          <p className="text-[11.5px] text-muted mt-5">Single sign-on with Google and Microsoft is coming later.</p>
        </div>
      </section>
    </main>
  );
}
