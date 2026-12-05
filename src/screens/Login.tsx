"use client";
import { useState } from "react";
import { ArrowRight, Mail } from "lucide-react";
import { callFn, sb } from "@/lib/sb";
import { Pills } from "@/ui/kit";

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
    const typed = email.trim();
    const isEmail = typed.includes("@");
    if (mode === "link" && !isEmail) { setBusy(false); setMsg("Sign-in links go to an email address. Type the email on your profile, or sign in with your username and password."); return; }
    if (mode !== "link" && !isEmail) {
      // a username: the server looks up that login and signs in for it, then hands the session back
      try {
        const t = await callFn<{ access_token: string; refresh_token: string }>("signin", { username: typed, password: pw });
        const { error } = await sb().auth.setSession(t);
        if (error) setMsg(error.message);
      } catch (err) { setMsg((err as Error).message); }
      setBusy(false); return;
    }
    const e = typed.toLowerCase();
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
    <main className="auth-main relative min-h-dvh md:grid md:grid-cols-[1.05fr_1fr] md:p-3 md:gap-3">
      <section className="auth-hero absolute inset-0 md:relative md:inset-auto md:rounded-[26px] overflow-hidden flex flex-col p-6 md:p-12 md:h-[calc(100dvh-24px)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/lockup-dark.png" alt="Kairos" className="relative z-10 h-[46px] w-auto self-start" />
        {/* desktop: the image fills the whole panel (as it first was), pulled back a touch so the coins sit above the words */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hero.webp" alt="" aria-hidden className="hidden md:block absolute inset-0 w-full h-full object-cover object-[55%_22%] hero-full" />
        <div className="hidden md:block absolute inset-0 pointer-events-none" style={{ background: "linear-gradient(180deg, rgba(30,10,30,.2) 0%, rgba(30,10,30,0) 28%, rgba(30,10,30,.25) 52%, rgba(25,8,26,.86) 80%, rgba(25,8,26,.94) 100%)" }} />
        {/* phone: the image in its own band above the card */}
        <div className="relative h-[44dvh] -mx-6 md:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/hero.webp" alt="" aria-hidden className="hero-img absolute left-1/2 top-1/2 h-full w-auto max-w-none hero-drift" />
        </div>
        <div className="relative rise max-w-lg shrink-0 hidden md:block md:mt-auto">
          <div className="text-[11px] font-extrabold tracking-[.22em] uppercase text-[#E9C98A]/80 mb-4">Money, shown as time</div>
          <h1 className="text-[36px] md:text-[60px] font-extrabold tracking-tight leading-[1.02] text-white">A moment closer to <span className="gold-glass">your goal.</span></h1>
          <p className="mt-4 text-[15.5px] leading-relaxed text-white/85 max-w-md hidden md:block">Every rupee you save buys back time.<br />Kairos shows what each spend really costs: days of your life.</p>
        </div>
      </section>

      <section className="relative z-10 min-h-dvh md:min-h-0 flex flex-col justify-end md:items-center md:justify-center px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-[52dvh] md:p-10">
        {/* phone: the promise sits on the image, the card floats over it as dark glass */}
        <div className="md:hidden px-2 mb-4 rise">
          <div className="text-[10.5px] font-extrabold tracking-[.22em] uppercase text-[#E9C98A]/85 mb-2">Money, shown as time</div>
          <h1 className="text-[32px] font-extrabold tracking-tight leading-[1.04] text-white">A moment closer to <span className="gold-glass">your goal.</span></h1>
        </div>
        <div className="auth-card w-full max-w-[380px] p-6 md:p-7 rise">
          <h2 className="text-[24px] font-extrabold tracking-tight">Welcome back</h2>
          <p className="text-muted text-[13px] mt-1">Sign in with your username or email. An email can also get a one-tap link.</p>
          <div className="mt-5"><Pills size="sm" stretch className="w-full" value={mode} onChange={(v) => { setMode(v); setMsg(null); }}
            options={[{ value: "signin", label: "Password" }, { value: "link", label: "Email link" }]} /></div>
          <form className="space-y-3.5 mt-5" onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
            <label className="block"><span className="auth-label">Username or email</span>
              <input className="auth-input" type="text" autoComplete="username" autoCapitalize="none" required placeholder="e.g. judge1" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {/* the password row folds away softly instead of jumping */}
            <div className="fold" data-open={mode !== "link"} aria-hidden={mode === "link"}>
              <div><label className="block pt-[1px]"><span className="auth-label">Password</span>
                <input className="auth-input" type="password" autoComplete="current-password" required={mode !== "link"} tabIndex={mode === "link" ? -1 : 0} placeholder="••••••••" value={pw} onChange={(e) => setPw(e.target.value)} /></label></div>
            </div>
            <button className="auth-btn" disabled={busy || !email || (mode !== "link" && !pw)}>
              <span key={busy ? "busy" : mode} className="btn-swap inline-flex items-center gap-2">{busy ? "One moment…" : mode === "link" ? <><Mail size={15} /> Send me a link</> : <>Sign in <ArrowRight size={15} /></>}</span>
            </button>
          </form>
          {msg && <p className="text-[13px] text-ink2 mt-3">{msg}</p>}
          <p className="text-[11.5px] text-muted mt-5">Single sign-on with Google and Microsoft is coming later.</p>
        </div>
      </section>
    </main>
  );
}

/* First sign-in of a login made from an email: they came in through the link, so they choose a password now.
   The passkey comes next, on the lock screen. */
export function SetPassword({ email, temp }: { email: string; temp?: boolean }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    if (pw.length < 8) return setMsg("At least 8 characters.");
    if (pw !== again) return setMsg("The two passwords don't match.");
    setBusy(true); setMsg(null);
    const { error } = await sb().auth.updateUser({ password: pw, data: { must_set_password: false, temp_password: false } });
    if (error) { setMsg(error.message); setBusy(false); }
  };
  return (
    <main className="auth-main min-h-dvh grid place-items-center p-4">
      <div className="auth-card w-full max-w-[380px] p-6 md:p-7 rise">
        <h2 className="text-[24px] font-extrabold tracking-tight">Welcome to Kairos</h2>
        <p className="text-muted text-[13px] mt-1">You&apos;re in as <b className="text-ink2">{email}</b>. {temp ? "You signed in with a temporary password. Choose your own now; after that you'll set your 6-digit passkey." : "Choose a password for next time; after that you'll set your 6-digit passkey."}</p>
        <form className="space-y-3.5 mt-5" onSubmit={(ev) => { ev.preventDefault(); save(); }}>
          <label className="block"><span className="auth-label">New password</span>
            <input className="auth-input" type="password" autoComplete="new-password" placeholder="8 or more characters" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <label className="block"><span className="auth-label">Type it again</span>
            <input className="auth-input" type="password" autoComplete="new-password" placeholder="••••••••" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
          <button className="auth-btn" disabled={busy || !pw || !again}>{busy ? "Saving…" : <>Set password <ArrowRight size={15} /></>}</button>
        </form>
        {msg && <p className="text-[13px] text-ink2 mt-3">{msg}</p>}
        <button className="text-[12px] text-muted underline mt-4" onClick={() => sb().auth.signOut()}>Sign out</button>
      </div>
    </main>
  );
}
