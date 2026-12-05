"use client";
/* The goal coach: an assertive, warm voice that agrees a money goal and a date with you, then tracks it on Home. */
import { useMemo, useState } from "react";
import { Target } from "lucide-react";
import { inr, monthLabel } from "@/engine/budget";
import { quoteFor, raiseTo, sizeOf, sooner, timeToReach, yearsMonths } from "@/engine/goal";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { freedomClock, timeMeter } from "@/lib/pulse";
import { sb } from "@/lib/sb";
import { Bar, Money, Sheet } from "@/ui/kit";

const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
export const longDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
  const fc = freedomClock(k, timeMeter(k).days);
  return (
    <section className="card p-5 md:p-6 rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="kicker flex items-center gap-1.5"><Target size={13} /> Our goal</div>
          <div className="serif text-[26px] md:text-[30px] leading-tight mt-1">{g.name} · {lakh(g.input.amount)}{g.date ? <span className="text-muted"> by {monthLabel(g.date)}</span> : null}</div>
        </div>
        <button className="btn btn-ghost h-9 px-3 text-[13px]" onClick={onCoach}>Edit</button>
      </div>
      <div className="mt-4 flex items-baseline justify-between text-[14px]">
        <span><b className="text-[22px] font-extrabold"><Money v={g.input.saved} short /></b> <span className="text-muted">saved of {lakh(g.input.amount)}</span></span>
        <b className="text-[18px] t-acc">{(st.pct * 100).toFixed(1)}%</b>
      </div>
      <div className="mt-2"><Bar pct={st.pct} tint="#6E3A66" /></div>
      <div className="grid gap-3 sm:grid-cols-2 mt-4">
        <div className="card-soft p-3"><div className="kicker">At your usual pace</div><div className="font-extrabold text-[16px] mt-0.5">{fc?.pace ? longDate(fc.pace) : "never"}</div><div className="text-[12px] text-muted">{fc?.paceIn || yearsMonths(st.months)} · saving <Money v={g.input.pace} short /> a month{fc?.now && fc.driftDays ? <> · this month&apos;s spending so far moves it {Math.abs(fc.driftDays)} {Math.abs(fc.driftDays) === 1 ? "day" : "days"} {fc.driftDays > 0 ? "later" : "sooner"}, to {longDate(fc.now)}</> : null}</div></div>
        <div className="card-soft p-3"><div className="kicker">Agreed freedom date</div><div className="font-extrabold text-[16px] mt-0.5">{k.planDate ? longDate(new Date(k.planDate + "T00:00:00")) : "Not agreed yet"}</div><div className="text-[12px] text-muted">{!k.planDate ? <button className="underline font-semibold t-acc" onClick={onCoach}>Agree a date with Kairos</button> : st.need && st.need.gap > 0 ? <>needs <Money v={st.need.perMonth} short /> a month, <Money v={st.need.gap} short /> more than today</> : "your saving pace covers it"}</div></div>
      </div>
    </section>
  );
}

type Face = "neutral" | "thinking" | "pleased" | "skeptical" | "reassuring";
function Say({ children, face = "neutral" }: { children: React.ReactNode; face?: Face }) {
  return (
    <div className="flex gap-3 items-start rise">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/brand/kairos-${face}.webp`} alt="" width={44} height={44} className="w-11 h-11 shrink-0 rounded-full object-cover" style={{ boxShadow: "0 0 0 2px #fff, 0 4px 12px rgba(60,20,60,.18)" }} />
      <div className="card-soft p-3 text-[14.5px] leading-relaxed flex-1">{children}</div>
    </div>
  );
}

const STRETCH = 0.15, REALISTIC = 0.35;
export interface GoalBase { amount: number; saved: number; pace: number; income: number; living: number; rate: number }

/* The goal conversation, used at the end of setup and whenever the goal is edited:
   Kairos sizes the goal, shows the date at today's pace, offers a sooner date with what it costs, and the two of you agree a date. */
/** Where a sooner date could be paid for: the softest everyday lines first, each trimmed by a fifth, until the gap is covered */
function trims(lines: { name: string; amount: number }[], need: number) {
  const soft = /eat|dining|restaurant|entertain|shop|cloth|travel|holiday|subscri|ott|leisure|fun|gadget|personal|gift/i;
  const order = [...lines].filter((l) => l.amount > 0).sort((a, b) => Number(soft.test(b.name)) - Number(soft.test(a.name)) || b.amount - a.amount);
  const out: { name: string; from: number; to: number; save: number }[] = []; let got = 0;
  for (const l of order) {
    if (got >= need || out.length >= 4) break;
    const save = Math.round((l.amount * (soft.test(l.name) ? 0.2 : 0.1)) / 100) * 100;
    if (save < 100) continue;
    out.push({ name: l.name, from: l.amount, to: l.amount - save, save }); got += save;
  }
  return { out, got };
}

export function GoalTalk({ base, onAgree, busy = false, agreeWord = "Agree to", lines = [] }: { base: GoalBase; onAgree: (dateIso: string | null, amount: number) => void; busy?: boolean; agreeWord?: string; lines?: { name: string; amount: number }[] }) {
  const [amount, setAmount] = useState(base.amount);
  const [stage, setStage] = useState<"verdict" | "timeline">("verdict");
  const [years, setYears] = useState<number | null>(null);
  const b = { ...base, amount };
  const sz = sizeOf(b);
  const [q] = useState(() => quoteFor(Date.now() / 86400000));
  const [now] = useState(() => new Date());
  const at = timeToReach(b.amount, b.saved, Math.max(0, b.pace), b.rate, now);
  const options = [1, 2, 3, 5, 8, 10, 12, 15, 20, 25].filter((y) => y * 12 < sz.months).slice(-4);
  const target = years ? sooner(b, years * 12) : null;
  const soonDate = years ? new Date(now.getFullYear() + years, now.getMonth(), now.getDate()) : null;
  // how far income can realistically stretch: up to 15% more is doable, up to 35% a stretch, beyond that it isn't happening
  const reach = (t: ReturnType<typeof sooner> | null) => (!t || t.gap <= 0 || t.incomeRise <= STRETCH ? "doable" : t.incomeRise <= REALISTIC ? "stretch" : "no");
  const verdict = reach(target);
  const earliest = useMemo(() => {
    if (!isFinite(sz.months)) return null;
    for (let m = 12; m < sz.months; m += 1) if (reach(sooner(b, m)) !== "no") return m;
    return null;
  }, [b.amount, b.saved, b.pace, b.income, b.living, b.rate, sz.months]); // eslint-disable-line react-hooks/exhaustive-deps
  const earliestDate = earliest ? new Date(now.getFullYear(), now.getMonth() + earliest, now.getDate()) : null;
  const span = at ? [at.years ? `${at.years} year${at.years > 1 ? "s" : ""}` : "", at.months ? `${at.months} month${at.months > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ") || "under a month" : "";

  if (stage === "verdict") return (
    <div className="space-y-4">
      {b.income > 0 && b.amount < b.income * 3 ? <>
        <Say face="skeptical"><b>{lakh(b.amount)}? That&apos;s your dream? You&apos;re testing me.</b> You earn that in {b.amount <= b.income ? "under a month" : `about ${Math.ceil(b.amount / b.income)} months`}. This app isn&apos;t for you: go sell pani puri for a weekend and you&apos;re done. Come back with a real number, the one that makes work a choice.</Say>
        <div className="flex gap-2"><button className="btn btn-primary flex-1" onClick={() => { setAmount(raiseTo(b)); setStage("timeline"); }}>Fine, make it {lakh(raiseTo(b))}</button><button className="btn btn-ghost flex-1" onClick={() => setStage("timeline")}>I mean it</button></div>
      </> : sz.size === "small" ? <>
        <Say face="skeptical"><b>{lakh(b.amount)}? That&apos;s too small for you.</b> At your pace you&apos;d have it in {yearsMonths(sz.months)}. A goal you hit without changing anything isn&apos;t a goal, it&apos;s a forecast. Aim for <b>{lakh(raiseTo(b))}</b>: three years of saving with a 20% push.</Say>
        <div className="card-soft p-3 serif text-[18px] text-center">“{q[0]}” <span className="text-[13px] not-italic text-muted font-sans">— {q[1]}</span></div>
        <div className="flex gap-2"><button className="btn btn-primary flex-1" onClick={() => { setAmount(raiseTo(b)); setStage("timeline"); }}>Raise it to {lakh(raiseTo(b))}</button><button className="btn btn-ghost flex-1" onClick={() => setStage("timeline")}>Keep mine</button></div>
      </> : <>
        <Say face="pleased">{sz.size === "fair" ? <><b>{lakh(b.amount)}. Good, that&apos;s a real goal.</b> It will stretch you, and it should.</> : <><b>{lakh(b.amount)}. Big goal. I like it.</b> Big goals are paid for in years, so let&apos;s see how we get there and what it really costs.</>}</Say>
        <button className="btn btn-primary w-full" onClick={() => setStage("timeline")}>Show me how we get there</button>
      </>}
    </div>
  );

  return (
    <div className="space-y-4">
      <Say face="thinking">You have <b><Money v={b.saved} short /></b> today and you put away about <b><Money v={b.pace} short /> a month</b>. Growing at {Math.round(b.rate * 1000) / 10}% a year, {lakh(b.amount)} takes <b>{at ? span : "more than a lifetime"}</b>{at ? <>: your freedom day is <b>{longDate(at.date)}</b></> : null}. That&apos;s the truth at today&apos;s pace.{options.length ? <> <b>Want it sooner?</b> Pick a year and I&apos;ll tell you what it costs.</> : null}</Say>
      {options.length > 0 && <div className="grid grid-cols-4 gap-2">
        {options.map((y) => { const no = reach(sooner(b, y * 12)) === "no"; return <button key={y} className={`chip justify-center h-10 ${no ? "opacity-60" : ""}`} data-on={years === y} title={no ? "Not possible on your current income" : undefined} onClick={() => setYears(years === y ? null : y)}>in {y} yr{y > 1 ? "s" : ""}</button>; })}
      </div>}
      {target && years && (target.gap <= 0
        ? <Say face="pleased"><b>You&apos;re already there.</b> Saving <Money v={b.pace} short /> a month gets you {lakh(b.amount)} in {years} years. Don&apos;t slow down.</Say>
        : verdict === "no"
        ? <Say face="skeptical"><b>{years} years? Not on your income. Let&apos;s not pretend.</b> You would have to save <b><Money v={target.perMonth} short /> a month</b>, <Money v={target.gap} short /> more than today. Even after cutting <Money v={target.cut} short /> from Daily living, that means <b>{Math.round(target.incomeRise * 100)}% more income</b>, every month, starting now. Unless that money is already coming, it&apos;s a wish, not a plan.
            {earliestDate ? <div className="mt-2">The earliest date I can honestly sign off on is <b>{longDate(earliestDate)}</b>, and even that asks you to stretch.</div> : <div className="mt-2">At your income, no year sooner than your own pace is realistic. Grow the income first, then come back.</div>}
          </Say>
        : <Say face="skeptical">To get there in {years} years you need <b><Money v={target.perMonth} short /> a month</b>. That&apos;s <b><Money v={target.gap} short /> more</b> than you save today. No sugar-coating, here is how:
            <ul className="mt-2 space-y-1">
              {target.extra > 0 && <li>• <b>Earn <Money v={target.extra} short /> more a month</b>{target.incomeRise ? ` (${Math.round(target.incomeRise * 100)}% more income)` : ""}: a raise, a side income, rent from something you own.</li>}
              {target.cut > 0 && <li>• <b>Cut <Money v={target.cut} short /> from Daily living</b>. Start with eating out and shopping.</li>}
            </ul>
            {verdict === "stretch" && <div className="mt-2 t-bad font-semibold">That&apos;s a stretch. Agree only if that extra income has a name: a raise you&apos;re due, a rent that&apos;s signed.</div>}
          </Say>)}
      {target && years && target.gap > 0 && lines.length > 0 && (() => {
        const t = trims(lines, target.gap); if (!t.out.length) return null;
        const newPace = Math.max(0, b.pace) + t.got;
        const then = timeToReach(b.amount, b.saved, newPace, b.rate, now);
        return <Say face="reassuring"><b>Before you agree, give yourself some room.</b> Rework the budget a little and the date comes closer without asking for a raise:
          <ul className="mt-2 space-y-1">{t.out.map((x) => <li key={x.name}>• <b>{x.name}</b>: <Money v={x.from} short /> → <Money v={x.to} short />, keeps <b><Money v={x.save} short /></b> a month</li>)}</ul>
          <div className="mt-2">Together that&apos;s <b><Money v={t.got} short /> a month</b>{t.got >= target.gap ? <>, enough to close the whole gap.</> : <>, {Math.round((t.got / target.gap) * 100)}% of the gap.</>}{then && at && then.date < at.date ? <> At that pace alone you&apos;d be free by <b>{longDate(then.date)}</b>.</> : null}</div>
          {t.got < target.gap && <div className="mt-2">Even with these cuts, the other <b><Money v={target.gap - t.got} short /> a month</b> has to come from more income: a raise, a side business, rent from something you own. Cutting alone won&apos;t get you there.</div>}
          <div className="mt-2 text-[13px] text-muted">These are my suggestions. Nothing changes until you change it, and you can adjust any line in Configure whenever you like.</div>
        </Say>;
      })()}
      <div className="flex flex-wrap gap-2">
        {years && soonDate && verdict === "no"
          ? <>{earliestDate && <button className="btn btn-primary flex-1 min-w-[200px]" disabled={busy} onClick={() => onAgree(isoLocal(earliestDate), amount)}>{busy ? "Saving…" : `${agreeWord} ${longDate(earliestDate)}`}</button>}<button className="btn btn-ghost" disabled={busy} onClick={() => setYears(null)}>Stay with my pace</button></>
          : years && soonDate
          ? <><button className="btn btn-primary flex-1 min-w-[200px]" disabled={busy} onClick={() => onAgree(isoLocal(soonDate), amount)}>{busy ? "Saving…" : `${agreeWord} ${longDate(soonDate)}`}</button><button className="btn btn-ghost" disabled={busy} onClick={() => setYears(null)}>Stay with my pace</button></>
          : <button className="btn btn-primary flex-1" disabled={busy || !at} onClick={() => onAgree(at ? isoLocal(at.date) : null, amount)}>{busy ? "Saving…" : at ? `${agreeWord} ${longDate(at.date)}` : "Nothing is being saved yet"}</button>}
      </div>
      <p className="text-[12px] text-muted">Kairos holds you to the agreed date and shows every day you gain or lose against it. You can change it later under Configure.</p>
    </div>
  );
}

/* Edit the goal: name and number, then the same conversation, then it is saved */
export function GoalCoach({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh } = useStore();
  const [step, setStep] = useState<"goal" | "talk" | "done">("goal");
  const [name, setName] = useState(k.goal?.name ?? "Financial independence");
  const [amount, setAmount] = useState(k.goal ? String(k.goal.input.amount) : "");
  const [busy, setBusy] = useState(false);
  const amt = num(amount);
  const base: GoalBase = { ...k.goalBase, amount: amt, pace: Math.max(0, k.pace), rate: k.growth };

  const save = async (date: string | null, finalAmount: number) => {
    setBusy(true);
    const { error } = await sb().from("households").update({ goal_name: name.trim() || "My goal", goal_amount: finalAmount, goal_date: date, freedom_plan_date: date, goal_set_at: new Date().toISOString() }).eq("id", data!.hh.id);
    setBusy(false);
    if (error) { toast(error.message); return; }
    await refresh(["profile"]);
    setStep("done");
  };
  const close = () => { onClose(); setTimeout(() => setStep("goal"), 300); };

  return (
    <Sheet open={open} onClose={close} title="Edit your goal">
      <div className="space-y-4 pb-4">
        {step === "goal" && <>
          <Say>Let&apos;s be honest about money and time. <b>What is the one number that makes work a choice?</b> Name it and put a figure on it. Not a dream, a number.</Say>
          <label className="block"><span className="label">Name</span><input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Financial independence, a home, kids' education…" /></label>
          <label className="block"><span className="label">Amount</span><input className="input mt-1 text-[18px] font-extrabold" inputMode="numeric" value={amt ? "₹" + amt.toLocaleString("en-IN") : ""} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} placeholder="₹ e.g. 5,00,00,000" />
            {amt > 0 && <span className="text-[12px] text-muted">{lakh(amt)}</span>}</label>
          <button className="btn btn-primary w-full" disabled={!amt} onClick={() => setStep("talk")}>Tell me straight</button>
        </>}
        {step === "talk" && <GoalTalk key={amt} base={base} onAgree={save} busy={busy} lines={k.lines.filter((l) => l.bucket === "living").map((l) => ({ name: l.name, amount: Number(l.monthly_target) || 0 }))} />}
        {step === "done" && <>
          <Say face="pleased"><b>Agreed. It&apos;s on your Home screen.</b> Every rupee you save moves the bar. Every rupee you overspend pushes the date. I&apos;ll tell you which one is happening.</Say>
          <button className="btn btn-primary w-full" onClick={close}>Let&apos;s go</button>
        </>}
      </div>
    </Sheet>
  );
}
