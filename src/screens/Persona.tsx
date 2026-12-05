"use client";
import { motion } from "motion/react";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { pf } from "@/ui/kit";

/* Kairos' personality: the household tunes the uncle; the chat prompt is rebuilt from these on every message */
type Persona = { name: string; sarcasm: number; bluntness: number; praise: number; mix: "english" | "hinglish"; chatty: number; traits: string[]; catchphrases: string };
// the phrase bank written into his instructions on the server, shown here for reference
const PHRASES: [string, string[]][] = [
  ["Turns of phrase", ["Do one thing: …", "Listen to me.", "What is this?", "Mad or what?", "In our time…", "It's like that only.", "A Himalayan blunder", "I have a doubt", "Tell me one thing."]],
  ["Money sayings", ["Money doesn't grow on trees. (Paise ped pe nahi ugte)", "Save first, spend later. (Pehle bachat, baad mein kharch)", "Save money today and money will save you tomorrow.", "Money is for keeping, not for showing.", "Don't borrow to show off."]],
  ["When you slip", ["You're still a child in money matters (abhi bachche ho)", "What do you know about compounding?", "Every salesman in town is waiting for someone like you."]],
  ["When you do well", ["Smart. Turned out smarter than I thought. (ye toh smart nikla)", "First-class. I'm proud of you.", "Now that is how it's done."]],
];
const DEF: Persona = { name: "Kairos", sarcasm: 8, bluntness: 8, praise: 7, mix: "english", chatty: 2, traits: ["frugal_childhood", "ca_friend", "chai"], catchphrases: "" };
const TRAITS: { key: string; label: string }[] = [
  { key: "frugal_childhood", label: "Grew up counting paise" },
  { key: "gold_rates", label: "Quotes old gold rates" },
  { key: "beta", label: "Calls you beta, now and then" },
  { key: "cricket", label: "Cricket metaphors" },
  { key: "proverbs", label: "Old proverbs" },
  { key: "ca_friend", label: "Brings up his CA friend" },
  { key: "chai", label: "Chai breaks" },
];
const SAMPLE = (p: Persona) => {
  const sharp = p.sarcasm >= 7, blunt = p.bluntness >= 7;
  const open = p.mix === "hinglish" ? "Arre, " : "";
  return `${open}${sharp ? "₹4,200 on food delivery in a week? The kitchen must be feeling very decorative." : "Food delivery is ₹4,200 this week, a bit high."} ${blunt ? "Cut it to ₹2,500 and you buy back 3 days. Simple." : "Trimming it to ₹2,500 would buy back about 3 days."}${p.traits.includes("beta") ? " Listen to me, beta." : ""}`;
};

export default function PersonaCard({ toast }: { toast: (m: string) => void }) {
  const { data, refresh } = useStore();
  const raw = { ...DEF, ...((data!.profile as unknown as { kairos_persona?: Partial<Persona> }).kairos_persona ?? {}) };
  const saved: Persona = { ...raw, mix: raw.mix === "hinglish" ? "hinglish" : "english" };
  const [p, setP] = useState<Persona>(saved);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Persona>(k: K, v: Persona[K]) => setP((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);
  const save = async () => {
    setBusy(true);
    const { error } = await sb().from("households").update({ kairos_persona: { ...p, name: "Kairos" } }).eq("id", data!.hh.id);
    setBusy(false);
    if (error) return toast(error.message);
    toast(`$Kairos has been briefed. The next reply uses the new personality.`);
    refresh(["profile"]);
  };
  const slide = (k: "sarcasm" | "bluntness" | "praise", label: string, lo: string, hi: string) => (
    <label className="block">
      <div className="flex justify-between text-[13px]"><span className="font-semibold">{label}</span><b className="t-acc">{p[k]}/10</b></div>
      <input type="range" className="slider" style={pf(p[k], 0, 10)} min={0} max={10} step={1} value={p[k]} onChange={(e) => set(k, Number(e.target.value))} />
      <div className="flex justify-between text-[11px] text-muted"><span>{lo}</span><span>{hi}</span></div>
    </label>
  );
  return (
    <section className="card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-extrabold">Kairos, his personality</h2>
          <p className="text-[12.5px] text-muted">The money uncle behind the chat, the Home callouts and the Plan reads. Tune how he talks: every reply follows these settings. What he knows stays the same.</p>
        </div>
        <div className="flex gap-2">
          {dirty && <button className="btn btn-ghost h-9" onClick={() => setP(saved)}>Undo</button>}
          <button className="btn btn-primary h-9" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
      <div className="grid gap-x-8 gap-y-4 md:grid-cols-2 mt-4">
        <label className="block"><span className="label block">His name</span>
          <input className="input mt-1 h-[44px] opacity-70 cursor-not-allowed" value="Kairos" readOnly aria-readonly title="His name is fixed" />
        </label>
        <div className="block"><span className="label block">Language</span>
          {/* two equal halves, text centred, the selected one marked by a pill that slides across */}
          <div role="radiogroup" aria-label="Language" className="mt-1 h-[44px] p-1 grid grid-cols-2 rounded-full border border-[color:var(--glass-edge)] bg-[color:var(--ink-05,rgba(50,26,53,.05))]">
            {([["english", "English"], ["hinglish", "Hinglish"]] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={p.mix === v} onClick={() => set("mix", v)} className={`relative rounded-full grid place-items-center text-[13.5px] font-bold transition-colors ${p.mix === v ? "text-white" : "text-ink2"}`}>
                {p.mix === v && <motion.span layoutId="mix-pill" className="absolute inset-0 rounded-full btn-primary" transition={{ type: "spring", duration: 0.35, bounce: 0.15 }} />}
                <span className="relative">{l}</span>
              </button>
            ))}
          </div>
          <span className="text-[11.5px] text-muted mt-1 block">{p.mix === "hinglish" ? "Indian English with a Hindi word or saying here and there: arre, bas, \"abhi bachche ho\"." : "Indian English the way an uncle talks it: \"Do one thing\", \"Listen to me\", no Hindi."}</span>
        </div>
        {slide("sarcasm", "Sarcasm", "straight talk", "dry as a papad")}
        {slide("bluntness", "Bluntness", "sly hints", "says it to your face")}
        {slide("praise", "Praise when you save", "a grunt", "proud uncle")}
        <label className="block">
          <div className="flex justify-between text-[13px]"><span className="font-semibold">How much he talks</span><b className="t-acc">{["", "One line", "Short", "Normal", "Chatty", "Full lecture"][p.chatty]}</b></div>
          <input type="range" className="slider" style={pf(p.chatty, 1, 5)} min={1} max={5} step={1} value={p.chatty} onChange={(e) => set("chatty", Number(e.target.value))} />
        </label>
      </div>
      <div className="mt-4"><span className="label">Quirks</span>
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {TRAITS.map((t) => { const on = p.traits.includes(t.key); return (
            <button key={t.key} type="button" className="chip h-8" data-on={on} onClick={() => set("traits", on ? p.traits.filter((x) => x !== t.key) : [...p.traits, t.key])}>{t.label}</button>
          ); })}
        </div>
      </div>
      <label className="block mt-4"><span className="label">His catchphrases (optional)</span>
        <input className="input mt-1" maxLength={160} placeholder="e.g. Money saved is money earned, twice." value={p.catchphrases} onChange={(e) => set("catchphrases", e.target.value)} />
      </label>
      {/* what he already says, so a new catchphrase doesn't repeat one he has; tap one to borrow it */}
      <details className="mt-3 group">
        <summary className="cursor-pointer text-[12.5px] font-semibold t-acc select-none">Phrases he already uses</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {PHRASES.map(([head, list]) => (
            <div key={head} className="card-soft px-3 py-2">
              <div className="text-[11px] font-bold uppercase tracking-[.08em] text-muted">{head}</div>
              <div className="flex flex-wrap gap-1.5 mt-1.5">{list.map((x) => <span key={x} className="text-[12px] px-2 py-0.5 rounded-full" style={{ background: "color-mix(in oklab, #8B456F 8%, #fff)", border: "1px solid color-mix(in oklab, #8B456F 14%, transparent)" }}>{x}</span>)}</div>
            </div>
          ))}
        </div>
        <p className="text-[11.5px] text-muted mt-2">He uses one or two a reply at most. Hindi sayings only when Language is set to Hinglish.</p>
      </details>
      <div className="mt-4 rounded-2xl px-4 py-3 text-[13.5px] text-ink2" style={{ background: "color-mix(in oklab, #7A3E70 8%, var(--glass))", border: "1px solid var(--glass-edge)" }}>
        <div className="kicker">How Kairos sounds</div>
        <div className="mt-0.5 italic">“{SAMPLE(p)}”</div>
      </div>
      <p className="text-[11.5px] text-muted mt-2">Whatever the setting, he never swears, never insults who you are, sticks to your household&apos;s money, and sends stock and fund picks to your CA.</p>
    </section>
  );
}
