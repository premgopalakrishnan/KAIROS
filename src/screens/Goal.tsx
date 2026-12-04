"use client";
/* The goal coach: an assertive, warm voice that agrees a money goal and a date with you, then tracks it on Home. */
import { useState } from "react";
import { Target, Sparkles } from "lucide-react";
import { addMonths, inr, monthLabel } from "@/engine/budget";
import { quoteFor, raiseTo, sizeOf, sooner, yearsMonths } from "@/engine/goal";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Bar, Money, Sheet } from "@/ui/kit";

const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const lakh = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2).replace(/\.00$/, "")} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1).replace(/\.0$/, "")} L` : inr(n));

/* Home: the goal, how far along, and the blunt truth about the timeline */
export function GoalCard({ onCoach }: { onCoach: () => void }) {
  const k = useKairos()!;
  const g = k.goal;
  if (!g) {
    return (
      <button onClick={onCoach} className="card p-5 md:p-6 w-full text-left flex flex-wrap items-center gap-4 rise" style={{ background: "linear-gradient(120deg, rgba(110,58,102,.10), rgba(255,255,255,.75))" }}>
        <span className="w-12 h-12 rounded-2xl grid place-items-center text-white" style={{ background: "var(--plum)" }}><Target size={22} /></span>
        <div className="flex-1 min-w-[220px]">
          <div className="serif text-[24px] leading-tight">What are you working towards?</div>
          <div className="text-[13.5px] text-muted mt-1">Set one money goal. Kairos tells you straight how long it takes at your pace, and what it takes to get there sooner.</div>
        </div>
        <span className="btn btn-primary">Set my goal</span>
      </button>
    );
  }
  const st = g;
  const ahead = st.need && st.need.gap <= 0;
  return (
    <section className="card p-5 md:p-6 rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="kicker flex items-center gap-1.5"><Target size={13} /> Our goal</div>
          <div className="serif text-[26px] md:text-[30px] leading-tight mt-1">{g.name} · {lakh(g.input.amount)}{g.date ? <span className="text-muted"> by {monthLabel(g.date)}</span> : null}</div>
        </div>
        <button className="btn btn-ghost h-9 px-3 text-[13px]" onClick={onCoach}>Talk to the coach</button>
      </div>
      <div className="mt-4 flex items-baseline justify-between text-[14px]">
        <span><b className="text-[22px] font-extrabold"><Money v={g.input.saved} short /></b> <span className="text-muted">saved of {lakh(g.input.amount)}</span></span>
        <b className="text-[18px] t-acc">{(st.pct * 100).toFixed(1)}%</b>
      </div>
      <div className="mt-2"><Bar pct={st.pct} tint="#6E3A66" /></div>
      <div className="grid gap-3 sm:grid-cols-3 mt-4">
        <div className="card-soft p-3"><div className="kicker">At your pace</div><div className="font-extrabold text-[16px] mt-0.5">{st.eta ? monthLabel(st.eta) : "never"}</div><div className="text-[12px] text-muted">{yearsMonths(st.months)} · saving <Money v={g.input.pace} short /> a month</div></div>
        <div className="card-soft p-3"><div className="kicker">{g.date ? "To hit your date" : "Agreed date"}</div><div className="font-extrabold text-[16px] mt-0.5">{st.need ? <Money v={st.need.perMonth} short /> : "Not set"}</div><div className="text-[12px] text-muted">{st.need ? "needed a month" : "agree one with the coach"}</div></div>
        <div className={`card-soft p-3`}><div className="kicker">Verdict</div><div className={`font-extrabold text-[16px] mt-0.5 ${ahead ? "t-ok" : st.need ? "t-bad" : ""}`}>{!st.need ? "No deadline yet" : ahead ? "On track" : "Behind"}</div><div className="text-[12px] text-muted">{!st.need ? "a goal without a date is a wish" : ahead ? "keep doing exactly this" : <>find <Money v={st.need.gap} short /> more a month</>}</div></div>
      </div>
    </section>
  );
}

function Say({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 items-start rise">
      <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center text-white" style={{ background: "var(--plum)" }}><Sparkles size={15} /></span>
      <div className="card-soft p-3 text-[14.5px] leading-relaxed">{children}</div>
    </div>
  );
}

type Step = "goal" | "verdict" | "timeline" | "sooner" | "done";

export function GoalCoach({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh } = useStore();
  const [step, setStep] = useState<Step>("goal");
  const [name, setName] = useState(k.goal?.name ?? "Financial freedom fund");
  const [amount, setAmount] = useState(k.goal ? String(k.goal.input.amount) : "");
  const [years, setYears] = useState<number | null>(null);
  const base = { ...k.goalBase, amount: num(amount) };
  const sz = sizeOf(base);
  const [q] = useState(() => quoteFor(Date.now() / 86400000));
  const target = years ? sooner(base, years * 12) : null;

  const save = async () => {
    const date = years ? addMonths(k.today, years * 12).slice(0, 7) + "-01" : (sz.months < 600 ? addMonths(k.today, sz.months).slice(0, 7) + "-01" : null);
    const { error } = await sb().from("households").update({ goal_name: name.trim() || "My goal", goal_amount: base.amount, goal_date: date, freedom_plan_date: date, goal_set_at: new Date().toISOString() }).eq("id", data!.hh.id);
    if (error) { toast(error.message); return; }
    await refresh(["profile"]);
    setStep("done");
  };
  const close = () => { onClose(); setTimeout(() => setStep("goal"), 300); };


  return (
    <Sheet open={open} onClose={close} title="Your goal, with Kairos">
      <div className="space-y-4 pb-4">
        {step === "goal" && <>
          <Say>Let&apos;s be honest about money and time. <b>What is the one money goal you are working towards?</b> Name it and put a number on it. Not a dream, a number.</Say>
          <label className="block"><span className="label">Name</span><input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Financial freedom fund, a home, kids' education…" /></label>
          <label className="block"><span className="label">Amount</span><input className="input mt-1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹50,00,000" />
            {base.amount > 0 && <span className="text-[12px] text-muted">{lakh(base.amount)}</span>}</label>
          <button className="btn btn-primary w-full" disabled={!base.amount} onClick={() => setStep("verdict")}>Tell me straight</button>
        </>}

        {step === "verdict" && <>
          {sz.size === "small" ? <>
            <Say><b>That&apos;s too small for you.</b> At your pace you&apos;d have {lakh(base.amount)} in {yearsMonths(sz.months)}. A goal you hit without changing anything isn&apos;t a goal, it&apos;s a forecast. Aim for <b>{lakh(raiseTo(base))}</b>: three years of saving with a 20% push.</Say>
            <div className="card-soft p-3 serif text-[18px] text-center">“{q[0]}” <span className="text-[13px] not-italic text-muted font-sans">— {q[1]}</span></div>
            <div className="flex gap-2"><button className="btn btn-primary flex-1" onClick={() => { setAmount(String(raiseTo(base))); setStep("timeline"); }}>Raise it to {lakh(raiseTo(base))}</button><button className="btn btn-ghost flex-1" onClick={() => setStep("timeline")}>Keep mine</button></div>
          </> : <>
            <Say>{sz.size === "fair" ? <><b>Good. That&apos;s a real goal.</b> It will stretch you, and it should.</> : <><b>Big goal. I like it.</b> Now let&apos;s see what it really costs in time, because big goals are paid for in years.</>}</Say>
            <button className="btn btn-primary w-full" onClick={() => setStep("timeline")}>Show me the timeline</button>
          </>}
        </>}

        {step === "timeline" && <>
          <Say>You have <b><Money v={base.saved} short /></b> today and you save about <b><Money v={base.pace} short /> a month</b>. At that pace {lakh(base.amount)} takes <b>{yearsMonths(sz.months)}</b>{isFinite(sz.months) ? <> — that&apos;s {monthLabel(addMonths(k.today, sz.months))}</> : null}. <br />That&apos;s the truth at today&apos;s pace. <b>Want it sooner?</b></Say>
          <div className="grid grid-cols-4 gap-2">
            {[1, 3, 5, 10].map((y) => <button key={y} className="chip justify-center h-10" data-on={years === y} onClick={() => setYears(y)}>{y} yr{y > 1 ? "s" : ""}</button>)}
          </div>
          <div className="flex gap-2">
            <button className="btn btn-primary flex-1" disabled={!years} onClick={() => setStep("sooner")}>Sooner: in {years ?? "…"} years</button>
            <button className="btn btn-ghost flex-1" onClick={() => { setYears(null); save(); }}>My pace is fine</button>
          </div>
        </>}

        {step === "sooner" && target && <>
          {target.gap <= 0
            ? <Say><b>You&apos;re already there.</b> Saving <Money v={base.pace} short /> a month gets you {lakh(base.amount)} in {years} years. Don&apos;t slow down.</Say>
            : <Say>To hit {lakh(base.amount)} in {years} years you need <b><Money v={target.perMonth} short /> a month</b>. That&apos;s <b><Money v={target.gap} short /> more</b> than you save today. Here&apos;s the plan, no sugar-coating:
                <ul className="mt-2 space-y-1">
                  {target.extra > 0 && <li>• <b>Earn <Money v={target.extra} short /> more a month</b>{target.incomeRise ? ` (${Math.round(target.incomeRise * 100)}% more income)` : ""}. A side income, a raise, rent from something you own.</li>}
                  {target.cut > 0 && <li>• <b>Cut <Money v={target.cut} short /> from Daily living</b>. Start with eating out and shopping.</li>}
                </ul>
                {target.incomeRise > 0.3 && <div className="mt-2 t-bad font-semibold">That&apos;s a big jump in income. If it isn&apos;t realistic, pick a later year.</div>}
              </Say>}
          <div className="flex gap-2">
            <button className="btn btn-primary flex-1" onClick={save}>Agreed. Track it.</button>
            <button className="btn btn-ghost flex-1" onClick={() => setStep("timeline")}>Pick another year</button>
          </div>
        </>}

        {step === "done" && <>
          <Say><b>Done. It&apos;s on your Home screen.</b> Every rupee you save moves the bar. Every rupee you overspend pushes the date. I&apos;ll tell you which one is happening.</Say>
          <button className="btn btn-primary w-full" onClick={close}>Let&apos;s go</button>
        </>}
      </div>
    </Sheet>
  );
}
