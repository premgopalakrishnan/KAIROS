"use client";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import { inr, monthName } from "@/engine/budget";
import { futureValue, timeToReach } from "@/engine/goal";
import { todayIST } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Mark, Pills, pf } from "@/ui/kit";
import { GoalTalk } from "./Goal";

type Row = { name: string; amount: string; kind?: string; day?: number; month?: number; pct?: string };
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const LIVING = ["Groceries", "Eating out", "Fuel and transport", "Shopping", "Health", "Entertainment and other"];

export default function Setup({ onDone, onSample, onSkip }: { onDone: () => void; onSample?: () => void; onSkip?: () => void }) {
  const { data } = useStore();
  const [step, setStep] = useState(0);
  const [fullName, setFullName] = useState(data!.hh.name && data!.hh.name !== "Kairos" ? data!.hh.name : "");
  const [incomes, setIncomes] = useState<Row[]>([{ name: "Salary", amount: "", kind: "salary", day: 1 }]);
  const [saved, setSaved] = useState("");
  const [goalAmt, setGoalAmt] = useState("");
  const [goalName, setGoalName] = useState("Financial independence");
  const [growth, setGrowth] = useState(11); // % a year, adjustable
  const [fixed, setFixed] = useState<Row[]>([{ name: "Home loan or rent", amount: "" }, { name: "Car or other EMI", amount: "" }, { name: "Maid and help", amount: "" }, { name: "Insurance and subscriptions", amount: "" }]);
  const [living, setLiving] = useState<Row[]>(LIVING.map((n) => ({ name: n, amount: "", pct: "" })));
  const [busy, setBusy] = useState(false);
  const income = incomes.reduce((s, r) => s + num(r.amount), 0);
  const fixedTotal = fixed.reduce((s, r) => s + num(r.amount), 0);
  const available = Math.max(0, income - fixedTotal);
  const amt = (r: Row) => num(r.amount);
  const pctOf = (r: Row) => (available ? (num(r.amount) / available) * 100 : 0);
  const livingTotal = living.reduce((s, r) => s + amt(r), 0);
  const pctTotal = available ? (livingTotal / available) * 100 : 0;
  const monthlySave = available - livingTotal;
  const past = num(saved);

  const [gap, setGap] = useState<string | null>(null);
  /** what is still missing before the plan can be agreed; sends you to the step that needs it */
  const ready = () => {
    const missing = !fullName.trim() ? ["your name", 0] : !num(goalAmt) ? ["your freedom number", 0] : !income ? ["at least one income", 1] : null;
    if (missing) { setGap(`Add ${missing[0]} first.`); setStep(missing[1] as number); return false; }
    if (monthlySave < 0) { setGap("Daily living is more than what's left after fixed commitments. Bring it down first."); setStep(3); return false; }
    setGap(null);
    return true;
  };
  const finish = async (planIso: string | null, goalFinal: number) => {
    if (busy || !ready()) return;
    setBusy(true);
    const uid = data!.hh.id;
    const month1 = todayIST().slice(0, 7) + "-01";
    const cats = [
      ...fixed.filter((r) => r.name.trim() && num(r.amount)).map((r) => ({ name: r.name.trim(), bucket: "fixed", monthly_target: num(r.amount) })),
      ...living.filter((r) => r.name.trim() && amt(r)).map((r) => ({ name: r.name.trim(), bucket: "living", monthly_target: amt(r) })),
      ...(monthlySave > 0 ? [{ name: "Savings", bucket: "savings", monthly_target: monthlySave }] : []),
    ]
      // one line per name: the database keeps category names unique
      .filter((c, i, all) => all.findIndex((x) => x.name.toLowerCase() === c.name.toLowerCase()) === i)
      .map((c, i) => ({ ...c, user_id: uid, sort: 100 + i }));
    const streams = incomes.filter((r) => r.name.trim() && num(r.amount)).map((r, i) => ({ kind: r.kind ?? "other", label: r.name.trim(), amount_monthly: num(r.amount), payday: r.day ?? 1, varies: false, sort: i }));
    // start clean, so pressing the button twice or re-running setup never doubles anything
    await sb().from("income_sources").delete().eq("user_id", uid);
    await sb().from("categories").delete().eq("user_id", uid);
    const e1 = (await sb().from("income_sources").insert(streams)).error;
    const e2 = (await sb().from("categories").insert(cats)).error;
    const e3 = (await sb().from("households").update({ name: fullName.trim(), onboarded: true, banked_start: past, growth_rate: growth / 100, goal_name: goalName.trim() || "Financial independence", goal_amount: goalFinal || null, goal_set_at: goalFinal ? new Date().toISOString() : null, goal_date: planIso, freedom_plan_date: planIso, tracking_since: month1, budget_month: month1 }).eq("id", uid)).error;
    setBusy(false);
    const err = e1 ?? e2 ?? e3;
    if (err) setGap(/duplicate|unique/i.test(err.message) ? "Two lines have the same name. Rename one and try again." : err.message); else onDone();
  };

  const steps = ["Your goal", "Money in", "Fixed", "Daily living", "Agree"];
  return (
    <div className="min-h-dvh px-4 py-6 md:py-12">
      <div className="mx-auto max-w-[1120px] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 shrink-0"><Mark size={34} /><span className="font-extrabold text-[18px]">Kairos</span></div>
          <div className="flex items-center gap-2 min-w-0">
            <div className="hidden md:block"><Pills size="sm" value={String(step)} onChange={(v) => setStep(Number(v))} options={steps.map((s, i) => ({ value: String(i), label: `${i + 1}. ${s}` }))} /></div>
            {onSkip && <button className="btn btn-ghost h-9 px-3 text-[13px]" onClick={onSkip}>Skip to Settings</button>}
          </div>
        </div>
        {/* phone: one line for where you are, and five dots you can tap back through */}
        <div className="md:hidden">
          <div className="flex items-baseline justify-between text-[13px]"><span className="font-extrabold">{steps[step]}</span><span className="text-muted font-semibold">Step {step + 1} of {steps.length}</span></div>
          <div className="flex gap-1.5 mt-2">{steps.map((s, i) => <button key={s} aria-label={`Step ${i + 1}: ${s}`} onClick={() => i < step && setStep(i)} className="h-1.5 flex-1 rounded-full transition-colors" style={{ background: i <= step ? "#7A3E70" : "color-mix(in oklab, var(--ink) 12%, transparent)" }} />)}</div>
        </div>
        <div className="setup-grid grid gap-4 lg:grid-cols-[1fr_380px] items-stretch">
        <div className="min-w-0 flex flex-col">

        {step === 0 && (
          <section className="card p-5 space-y-4 rise">
            <label className="block"><span className="label">Whose money is this? Full name</span>
              <input className="input mt-1" placeholder="e.g. Arjun Mehta" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              <span className="text-[12px] text-muted">Kairos greets you by this name. You can change it any time in Configure.</span></label>
            <div>
              <h1 className="text-[24px] font-extrabold tracking-tight">{fullName.trim() ? `${fullName.trim().split(/\s+/)[0]}, h` : "H"}ow much would give you financial freedom?</h1>
              <p className="text-[14px] text-ink2">Picture the day work becomes a choice, not a need. What amount gets you there? Dream it, then put a number on it. Kairos will show you the road and how soon you can reach it.</p>
            </div>
            <label className="block"><span className="label">My freedom number</span>
              <input className="input mt-1 text-[20px] font-extrabold" inputMode="numeric" placeholder="₹ e.g. 5,00,00,000" value={goalAmt ? "₹" + num(goalAmt).toLocaleString("en-IN") : ""} onChange={(e) => setGoalAmt(e.target.value.replace(/[^\d]/g, ""))} />
              {num(goalAmt) >= 1e5 && <span className="text-[12.5px] text-muted">{num(goalAmt) >= 1e7 ? `${(num(goalAmt) / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 2 })} crore` : `${(num(goalAmt) / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 2 })} lakh`}</span>}</label>
            <label className="block"><span className="label">Call it</span>
              <input className="input mt-1" value={goalName} onChange={(e) => setGoalName(e.target.value)} /></label>
            <div className="flex flex-wrap gap-1.5">
              {[["₹1 Cr", 1e7], ["₹2 Cr", 2e7], ["₹5 Cr", 5e7], ["₹10 Cr", 1e8]].map(([l, v]) => <button key={l as string} className="chip" data-on={num(goalAmt) === v} onClick={() => setGoalAmt(String(v))}>{l}</button>)}
            </div>
            <button className="btn btn-primary w-full" onClick={() => setStep(1)}>Next <ArrowRight size={16} /></button>
            {onSample && <button className="btn btn-ghost w-full" onClick={onSample}>Or load dummy data (a made-up person, six months of history)</button>}
          </section>
        )}

        {step === 1 && (
          <section className="card p-5 space-y-3 rise">
            <h1 className="text-[24px] font-extrabold tracking-tight">What comes in each month?</h1>
            <p className="text-[14px] text-ink2">Every income stream and roughly how much. Salary, rent, freelance, interest, anything. You can add more later.</p>
            <Rows rows={incomes} setRows={setIncomes} amountLabel="₹ a month" withDay addLabel="Add income stream" />
            <div className="flex justify-between text-[14px] pt-1"><span className="text-muted">Expected each month</span><b>{inr(income)}</b></div>
            <div className="tile tint-savings mt-2">
              <label className="block"><span className="font-extrabold text-[14px]">Past savings</span>
                <span className="block text-[12.5px] text-muted mb-2">Everything you have saved so far, in one figure: mutual funds, FDs, stocks, cash, all of it.</span>
                <input className="input" inputMode="numeric" placeholder="₹ total saved so far" value={saved ? "₹" + num(saved).toLocaleString("en-IN") : ""} onChange={(e) => setSaved(e.target.value.replace(/[^\d]/g, ""))} /></label>
              <div className="text-[12px] text-muted mt-1.5">Kairos counts this as your starting point and grows it at {growth}% a year (change it on the right).</div>
            </div>
            <div className="flex gap-2"><button className="btn btn-ghost" onClick={() => setStep(0)}><ArrowLeft size={16} /></button><button className="btn btn-primary flex-1" onClick={() => setStep(2)}>Next <ArrowRight size={16} /></button></div>
          </section>
        )}

        {step === 2 && (
          <section className="card p-5 space-y-3 rise">
            <h1 className="text-[24px] font-extrabold tracking-tight">What goes out first?</h1>
            <p className="text-[14px] text-ink2">Fixed commitments: the same amount every month. EMIs, rent, maid, insurance, subscriptions. Enter your own amounts; leave a row empty to skip it.</p>
            <Rows rows={fixed} setRows={setFixed} amountLabel="₹ a month" addLabel="Add commitment" />
            <div className="flex justify-between text-[14px] pt-1"><span className="text-muted">Fixed each month</span><b>{inr(fixedTotal)}</b></div>
            <div className="flex gap-2"><button className="btn btn-ghost" onClick={() => setStep(1)}><ArrowLeft size={16} /></button><button className="btn btn-primary flex-1" onClick={() => setStep(3)}>Next <ArrowRight size={16} /></button></div>
          </section>
        )}

        {step === 3 && (
          <section className="card p-5 space-y-4 rise">
            <div>
              <h1 className="text-[24px] font-extrabold tracking-tight">Your day-to-day budget</h1>
              <p className="text-[14px] text-ink2"><b className="text-ink">{inr(available)}</b> is left after fixed commitments. Set a monthly amount for each category; Kairos shows what share of it that is. Whatever you don&apos;t give out is what you save each month.</p>
            </div>
            <div className="space-y-2">
              {living.map((r, i) => {
                const set = (p: Partial<Row>) => setLiving(living.map((x, j) => (j === i ? { ...x, ...p } : x)));
                return (
                  <div key={i} className="grid grid-cols-[1fr_130px_64px_36px] gap-2 items-center">
                    <input className="input input-sm min-w-0" value={r.name} placeholder="Category" onChange={(e) => set({ name: e.target.value })} />
                    <input className="input input-sm w-full text-right" inputMode="numeric" value={r.amount ? "₹" + num(r.amount).toLocaleString("en-IN") : ""} placeholder="₹ a month" onChange={(e) => set({ amount: e.target.value.replace(/[^\d]/g, "") })} aria-label={`${r.name} a month`} />
                    <div className="text-right text-[13px] font-bold num text-ink2">{amt(r) ? `${pctOf(r) < 10 ? pctOf(r).toFixed(1) : Math.round(pctOf(r))}%` : <span className="text-muted font-normal">0%</span>}</div>
                    <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Remove" onClick={() => setLiving(living.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                  </div>
                );
              })}
              <button className="chip" onClick={() => setLiving([...living, { name: "", amount: "", pct: "" }])}><Plus size={13} /> Add category</button>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden flex" style={{ background: "color-mix(in oklab, var(--ink) 8%, transparent)" }}>
              <div style={{ width: `${Math.min(100, pctTotal)}%`, background: pctTotal > 100 ? "var(--bad)" : "var(--t-living)", transition: "width .4s var(--ease-out)" }} />
              <div style={{ width: `${Math.max(0, 100 - pctTotal)}%`, background: "var(--t-savings)", opacity: 0.8, transition: "width .4s var(--ease-out)" }} />
            </div>
            <div className="flex justify-between text-[13px]"><span>Daily living <b>{Math.round(pctTotal)}%</b> · {inr(livingTotal)}</span><span className={monthlySave < 0 ? "t-bad font-bold" : "t-ok font-bold"}>{monthlySave < 0 ? `${inr(-monthlySave)} over` : `Saved each month ${inr(monthlySave)}`}</span></div>
            {gap && <p className="text-[13px] t-bad font-semibold">{gap}</p>}
            <div className="flex gap-2"><button className="btn btn-ghost" onClick={() => setStep(2)}><ArrowLeft size={16} /></button><button className="btn btn-primary flex-1" disabled={monthlySave < 0} onClick={() => ready() && setStep(4)}>Next: agree the plan with Kairos <ArrowRight size={16} /></button></div>
          </section>
        )}

        {step === 4 && (
          <section className="card p-5 space-y-4 rise">
            <div>
              <h1 className="text-[24px] font-extrabold tracking-tight">{fullName.trim() ? `${fullName.trim().split(/\s+/)[0]}, o` : "O"}ne last thing: let&apos;s agree the date</h1>
              <p className="text-[14px] text-ink2">You have given Kairos the goal, the income and the budget. Here is what that adds up to, and what it would take to get there sooner. Agree a date and tracking starts.</p>
            </div>
            {num(goalAmt) && income && monthlySave >= 0
              ? <GoalTalk key={`${goalAmt}-${past}-${monthlySave}-${growth}`} base={{ amount: num(goalAmt), saved: past, pace: Math.max(0, monthlySave), income, living: livingTotal, rate: growth / 100 }} busy={busy} agreeWord="Agree and start tracking:" onAgree={(d, a) => finish(d, a)} lines={living.map((r) => ({ name: r.name, amount: amt(r) }))} />
              : <p className="text-[13.5px] text-ink2">Fill in your freedom number, at least one income and your budget first.</p>}
            {gap && <p className="text-[13px] t-bad font-semibold">{gap}</p>}
            <button className="btn btn-ghost" onClick={() => setStep(3)}><ArrowLeft size={16} /> Back to the budget</button>
          </section>
        )}
        </div>
        <Summary income={income} fixed={fixedTotal} living={livingTotal} save={monthlySave} past={past} step={Math.min(step, 3) - 1} goal={num(goalAmt)} goalName={goalName} growth={growth} setGrowth={setGrowth} />
        </div>
      </div>
    </div>
  );
}

function Line({ l, v, sign, dim }: { l: string; v: number; sign?: string; dim?: boolean }) {
  return <div className={`flex justify-between ${dim ? "opacity-45" : ""}`}><span className="text-muted">{l}</span><b className="num">{sign}{inr(v)}</b></div>;
}

/* the running picture on the right: the goal on top, the month in the middle, the time to freedom as the payoff at the bottom */
function Summary({ income, fixed, living, save, past, step, goal, goalName, growth, setGrowth }: { income: number; fixed: number; living: number; save: number; past: number; step: number; goal: number; goalName: string; growth: number; setGrowth: (n: number) => void }) {
  const rate = growth / 100;
  const s = Math.max(0, save);
  const ready = step === 2 && goal > 0;
  const t = ready ? timeToReach(goal, past, s, rate) : null;
  const at = (y: number) => futureValue(past, step === 2 ? s : 0, y * 12, rate);
  return (
    <aside className="card p-5 flex flex-col gap-4">
      <div className="text-center">
        <div className="kicker">{goalName || "Financial independence"}</div>
        <div className="text-[30px] font-extrabold num leading-tight mt-1">{goal ? inr(goal) : "₹—"}</div>
        <div className="text-[12px] text-muted">{goal ? "your freedom number" : "set it on the first step"}</div>
      </div>

      <div className="space-y-1.5 text-[13.5px] border-t border-[color:var(--glass-edge)] pt-3">
        <Line l="Expected income" v={income} />
        <Line l="Fixed commitments" v={fixed} sign="− " dim={step < 1} />
        <Line l="Daily living" v={living} sign="− " dim={step < 2} />
        <div className="pt-2 mt-1 border-t border-[color:var(--glass-edge)] flex justify-between items-baseline">
          <span className="font-bold">You save each month</span>
          <span className={`text-[20px] font-extrabold num ${step === 2 && save < 0 ? "t-bad" : "t-ok"}`}>{step === 2 ? inr(save) : "—"}</span>
        </div>
      </div>

      <div className="card-soft p-3">
        <div className="flex justify-between items-baseline"><span className="kicker">What your savings become</span><span className="text-[11.5px] text-muted">at {growth}% a year</span></div>
        <div className="grid grid-cols-3 gap-2 mt-2 text-center">
          {[1, 5, 10].map((y) => (
            <div key={y} className="rounded-xl py-1.5" style={{ background: "color-mix(in oklab, var(--t-savings) 10%, transparent)" }}>
              <div className="text-[10.5px] text-muted font-bold">{y} yr{y > 1 ? "s" : ""}</div>
              <div className="text-[13px] font-extrabold num">{inr(Math.round(at(y)))}</div>
            </div>
          ))}
        </div>
        <input type="range" className="slider mt-2.5" style={pf(growth, 0, 20)} min={0} max={20} step={0.5} value={growth} onChange={(e) => setGrowth(Number(e.target.value))} aria-label="Expected growth a year" />
        <div className="text-[11px] text-muted">Drag to set expected growth. 11% is a long-run equity average.</div>
      </div>

      <div className="freedom mt-auto">
        <div className="text-[10.5px] font-extrabold tracking-[.12em] uppercase opacity-75 text-center">Time to financial freedom</div>
        {t ? (
          <>
            <div className="grid grid-cols-3 gap-2 mt-2.5">
              {([[t.years, "years"], [t.months, "months"], [t.days, "days"]] as [number, string][]).map(([v, l]) => (
                <div key={l} className="freedom-cell"><div className="text-[30px] font-extrabold leading-none num gold-num">{v}</div><div className="text-[10.5px] font-bold uppercase tracking-wide opacity-70 mt-1">{l}</div></div>
              ))}
            </div>
            <p className="text-[12.5px] text-center mt-2.5 opacity-90">You work <b>{t.years} years, {t.months} months and {t.days} days</b> more at this rate. Freedom day: <b className="text-[#F2C26B]">{t.date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</b>.</p>
          </>
        ) : (
          <p className="text-[12.5px] text-center mt-2.5 opacity-85">{step < 2 ? "Fill in your money and the countdown to your freedom day appears here." : save <= 0 ? "Nothing left to save yet, so this never arrives. Bring daily living down." : "Beyond 100 years at this rate."}</p>
        )}
      </div>
    </aside>
  );
}

function Rows({ rows, setRows, amountLabel, addLabel, withDay, withMonth }: { rows: Row[]; setRows: (r: Row[]) => void; amountLabel: string; addLabel: string; withDay?: boolean; withMonth?: boolean }) {
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input className="input input-sm flex-1 min-w-0" value={r.name} placeholder="Name" onChange={(e) => set(i, { name: e.target.value })} />
          <input className="input input-sm w-[120px] text-right" inputMode="numeric" value={r.amount ? "₹" + num(r.amount).toLocaleString("en-IN") : ""} placeholder={amountLabel} onChange={(e) => set(i, { amount: e.target.value.replace(/[^\d]/g, "") })} />
          {withDay && <select className="input input-sm w-[88px]" value={r.day ?? 1} onChange={(e) => set(i, { day: Number(e.target.value) })}>{Array.from({ length: 31 }, (_, d) => d + 1).map((d) => <option key={d} value={d}>by {d}</option>)}</select>}
          {withMonth && <select className="input input-sm w-[80px]" value={r.month ?? 12} onChange={(e) => set(i, { month: Number(e.target.value) })}>{Array.from({ length: 12 }, (_, m) => m + 1).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>}
          <button className="btn btn-ghost h-9 w-9 p-0 shrink-0" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
        </div>
      ))}
      <button className="chip" onClick={() => setRows([...rows, { name: "", amount: "", day: 1, month: 12 }])}><Plus size={13} /> {addLabel}</button>
    </div>
  );
}
