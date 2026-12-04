"use client";
import { useState } from "react";
import { Hourglass, Mail, Sparkles, Wallet } from "lucide-react";
import { sb } from "@/lib/sb";
import { Mark, Pills } from "@/ui/kit";

type Mode = "signin" | "signup" | "link" | "demo";

export default function Login() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const redirectTo = typeof window !== "undefined" ? window.location.origin : undefined;

  const submit = async () => {
    setBusy(true); setMsg(null);
    const e = email.trim();
    if (mode === "link") {
      const { error } = await sb().auth.signInWithOtp({ email: e, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } });
      setMsg(error ? error.message : "Check your inbox. The sign-in link is on its way.");
    } else if (mode === "signup") {
      const { data, error } = await sb().auth.signUp({ email: e, password: pw, options: { emailRedirectTo: redirectTo } });
      setMsg(error ? error.message : data.session ? null : "Account created. Confirm your email from the link we sent, then sign in.");
    } else {
      const { error } = await sb().auth.signInWithPassword({ email: e, password: pw });
      if (error) setMsg(error.message === "Invalid login credentials" ? "That email or password doesn't match." : error.message);
    }
    setBusy(false);
  };

  return (
    <main className="min-h-dvh grid md:grid-cols-[1.05fr_1fr] p-3 gap-3">
      <section className="mast rounded-[26px] relative overflow-hidden flex flex-col justify-between p-7 md:p-12 min-h-[44dvh]">
        <div className="flex items-center gap-3"><Mark size={44} /><div><div className="font-extrabold text-[20px] tracking-tight leading-none">Kairos</div><div className="text-[12px] opacity-75 mt-1">Hackathon Batch 30</div></div></div>
        <div className="rise max-w-md">
          <h1 className="text-[38px] md:text-[54px] font-extrabold tracking-tight leading-[1.02]">A moment closer to <span style={{ color: "#F2C26B" }}>your goal.</span></h1>
          <p className="mt-4 text-[15px] leading-relaxed opacity-85">Kairos shows your money as time. A ₹30,000 phone is 11 days of extra work. Every rupee you save is time banked.</p>
          <div className="grid grid-cols-3 gap-2 mt-6 text-[12px]">
            {[[<Hourglass key="a" size={16} />, "Time banked"], [<Wallet key="b" size={16} />, "Safe to spend today"], [<Sparkles key="c" size={16} />, "Budget that looks after itself"]].map(([i, t], n) => (
              <div key={n} className="rounded-2xl p-3" style={{ background: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.14)" }}>{i}<div className="mt-1.5 font-semibold leading-snug">{t}</div></div>
            ))}
          </div>
        </div>
        <div className="pointer-events-none absolute -right-16 -bottom-16 opacity-[.12] rotate-12"><Mark size={320} /></div>
      </section>

      <section className="flex items-center justify-center p-4 md:p-10">
        <div className="card w-full max-w-sm p-6 space-y-4 rise">
          <div>
            <h2 className="text-[22px] font-extrabold tracking-tight">{mode === "signup" ? "Create your account" : mode === "demo" ? "Demo login" : "Sign in"}</h2>
            <p className="text-muted text-[13px]">{mode === "demo" ? "Use the login you were given. It opens a made-up person with six months of history." : "Use your email. Your data is locked to your own login."}</p>
          </div>
          <Pills size="sm" className="w-full" value={mode} onChange={(v) => { setMode(v); setMsg(null); }}
            options={[{ value: "signin", label: "Sign in" }, { value: "signup", label: "New" }, { value: "link", label: "Email link" }, { value: "demo", label: "Demo" }]} />
          <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
            <label className="block"><span className="label">{mode === "demo" ? "Login ID" : "Email"}</span>
              <input className="input mt-1" type={mode === "demo" ? "text" : "email"} autoComplete="username" required placeholder={mode === "demo" ? "judge@kairos.demo" : "you@example.com"} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {mode !== "link" && (
              <label className="block"><span className="label">Password</span>
                <input className="input mt-1" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : undefined} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
            )}
            <button className="btn btn-primary w-full h-12" disabled={busy || !email || (mode !== "link" && !pw)}>
              {busy ? "One moment…" : mode === "signup" ? "Create account" : mode === "link" ? <><Mail size={16} /> Send me a link</> : "Sign in"}
            </button>
          </form>
          {msg && <p className="text-[13px] text-ink2">{msg}</p>}
          <p className="text-[11.5px] text-muted">Single sign-on with Google and Microsoft is coming later.</p>
        </div>
      </section>
    </main>
  );
}
