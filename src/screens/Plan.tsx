"use client";
import { useMemo, useState } from "react";
import { Check, Gift, Plus, Sparkles, Trash2, TrendingUp } from "lucide-react";
import { inr, neededForTarget, projectPlan, timeLabel, type WhatIf } from "@/engine/budget";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { Money, Pills, Rolling } from "@/ui/kit";
import { facts } from "./Chat";

const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;

export default function Plan({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { eye } = useStore();
  const [w, setW] = useState<WhatIf>({ extraSave: 5000, extraIncome: 0, trimPct: 0.1, purchase: 0, months: 6 });
  const base = { saved: k.banked.saved, monthlySave: k.totals.savings, income: k.income.value, fixed: k.totals.fixed, living: k.totals.living };
  const p = useMemo(() => projectPlan(base, w), [base.saved, base.monthlySave, base.income, base.fixed, base.living, w]); // eslint-disable-line react-hooks/exhaustive-deps
  const [targetM, setTargetM] = useState(String(Math.max(6, Math.ceil(k.banked.days.value / 30) + 2)));
  const need = neededForTarget(base, num(targetM) * 30, w.months);
  const [read, setRead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<WhatIf>) => setW((x) => ({ ...x, ...patch }));

  const askAI = async () => {
    setBusy(true); setRead(null);
    try {
      const f = facts(k, "");
      const r = await callFn<{ text: string }>("chat", {
        message: `Read my plan. In ${w.months} months I want ${targetM} months of time banked. Give a short analysis and 2 or 3 clear recommendations (more income, trim a category, or save more), using only the numbers in FACTS.plan.`,
        history: [],
        hide_amounts: eye,
        facts: { ...f, plan: {
          horizon_months: w.months, time_banked_now: timeLabel(k.banked.days.value),
          as_is: { time_banked_at_horizon: timeLabel(p.before), monthly_saving: base.monthlySave },
          with_changes: { extra_saving_per_month: w.extraSave, extra_income_per_month: w.extraIncome, trim_daily_living_pct: Math.round(w.trimPct * 100), one_off_purchase: w.purchase, time_banked_at_horizon: timeLabel(p.after), monthly_saving: Math.round(p.monthlyAfter), purchase_costs: timeLabel(p.purchaseDays) },
          target: { months_banked_wanted: num(targetM), saving_needed_per_month: Math.round(need.perMonth), gap_per_month_vs_today: Math.round(need.gap) },
          daily_living_by_category: k.status.lines.filter((l) => l.bucket === "living").map((l) => ({ name: l.cat.name, target: l.target, spent_this_month: Math.round(l.spent) })),
          wish_list: k.wishes.map((x) => ({ name: x.wish.name, amount: x.wish.amount, status: x.state, months: x.months })),
        } },
      });
      setRead(r.text);
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };

  const max = Math.max(1, ...p.rows.map((r) => Math.max(r.before, r.after)));
  const min = Math.max(0, Math.min(...p.rows.map((r) => Math.min(r.before, r.after))) * 0.85);
  const W = 560, H = 170, pad = 6;
  const x = (i: number) => pad + (i / w.months) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - min) / Math.max(1, max - min)) * (H - pad * 2);
  const path = (key: "before" | "after") => p.rows.map((r, i) => `${i ? "L" : "M"}${x(r.i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(" ");

  return (
    <div className="space-y-4">
      <header className="rise">
        <div className="kicker">What if, and what next</div>
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Plan</h1>
      </header>

      <div className="grid gap-3 lg:grid-cols-[1.35fr_1fr] items-start">
        <div className="space-y-3">
          <section className="card p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-[15px] font-extrabold flex items-center gap-2"><TrendingUp size={16} /> What-If</h2>
              <Pills size="sm" value={String(w.months)} onChange={(v) => set({ months: Number(v) })} options={[3, 6, 12, 24].map((m) => ({ value: String(m), label: `${m} months` }))} />
            </div>
            <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
              <Slider label="Save more each month" value={w.extraSave} max={30000} step={500} fmt={(v) => `+${inr(v)}`} onChange={(v) => set({ extraSave: v })} />
              <Slider label="Extra income each month" value={w.extraIncome} max={50000} step={1000} fmt={(v) => `+${inr(v)}`} onChange={(v) => set({ extraIncome: v })} />
              <Slider label="Trim Daily living" value={w.trimPct * 100} max={30} step={5} fmt={(v) => `−${v}%`} onChange={(v) => set({ trimPct: v / 100 })} />
              <Slider label="A one-off purchase today" value={w.purchase} max={200000} step={1000} fmt={(v) => inr(v)} onChange={(v) => set({ purchase: v })} />
            </div>

            <div className="grid grid-cols-3 gap-2 mt-4">
              <div className="tile"><div className="kicker">As things are</div><div className="text-[17px] font-extrabold mt-1"><Rolling value={p.before} format={(n) => timeLabel(n)} /></div><div className="text-[11px] text-muted">banked in {w.months} months</div></div>
              <div className="tile tint-savings"><div className="kicker">With changes</div><div className="text-[17px] font-extrabold mt-1"><Rolling value={p.after} format={(n) => timeLabel(n)} /></div><div className="text-[11px] text-muted">saving <Money v={p.monthlyAfter} short /> a month</div></div>
              <div className={`tile ${p.gain >= 0 ? "tint-ok" : "tint-bad"}`}><div className="kicker">Difference</div><div className={`text-[17px] font-extrabold mt-1 ${p.gain >= 0 ? "t-ok" : "t-bad"}`}>{p.gain >= 0 ? "+" : "−"}<Rolling value={Math.abs(p.gain)} format={(n) => timeLabel(n)} /></div><div className="text-[11px] text-muted">{w.purchase ? `purchase costs ${timeLabel(p.purchaseDays)}` : "more time banked"}</div></div>
            </div>

            <div className="mt-4">
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[170px]" preserveAspectRatio="none" aria-label="Time banked month by month">
                <defs><linearGradient id="pa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--t-savings)" stopOpacity=".28" /><stop offset="1" stopColor="var(--t-savings)" stopOpacity="0" /></linearGradient></defs>
                <path d={`${path("after")} L${x(w.months)},${H - pad} L${x(0)},${H - pad} Z`} fill="url(#pa)" style={{ transition: "d .5s var(--ease-out)" }} />
                <path d={path("before")} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 5" style={{ transition: "d .5s var(--ease-out)" }} />
                <path d={path("after")} fill="none" stroke="var(--t-savings)" strokeWidth="3" strokeLinecap="round" style={{ transition: "d .5s var(--ease-out)" }} />
              </svg>
              <div className="flex justify-between text-[11px] text-muted"><span>Now · {timeLabel(k.banked.days.value)}</span><span className="flex gap-3"><span>- - as things are</span><span className="font-bold" style={{ color: "var(--t-savings)" }}>— with changes</span></span><span>in {w.months} months</span></div>
            </div>
          </section>

          <section className="card p-4 md:p-5">
            <h2 className="text-[15px] font-extrabold">Set a target</h2>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[14px]">
              I want <input className="input input-sm w-[70px] text-center" inputMode="numeric" value={targetM} onChange={(e) => setTargetM(e.target.value)} /> months of time banked in {w.months} months.
            </div>
            <p className="text-[14px] text-ink2 mt-2">
              That needs <b className="text-ink">{inr(need.perMonth)}</b> saved a month{need.gap > 0 ? <>, which is <b className="t-acc">{inr(need.gap)} more</b> than your plan today.</> : <>. Your plan already does that.</>}
            </p>
            {k.on("ai_read") && (
              <>
                <button className="btn btn-primary mt-3" disabled={busy} onClick={askAI}><Sparkles size={16} /> {busy ? "Reading your plan…" : "Ask Kairos to read this plan"}</button>
                {read && <div className="tile tint-gold mt-3 text-[14px] leading-relaxed whitespace-pre-wrap rise">{read}</div>}
              </>
            )}
          </section>
        </div>

        {k.on("wishlist") && <WishList toast={toast} />}
      </div>
    </div>
  );
}

function Slider({ label, value, max, step, fmt, onChange }: { label: string; value: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-[13px]"><span className="font-semibold">{label}</span><b className="t-acc num">{fmt(value)}</b></div>
      <input type="range" className="slider" min={0} max={max} step={step} value={value} style={{ "--p": `${(value / max) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function WishList({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh, patch } = useStore();
  const [name, setName] = useState("");
  const [amt, setAmt] = useState("");
  const [fund, setFund] = useState(String(data!.profile.wish_monthly || ""));
  const bought = (data!.wishes ?? []).filter((x) => x.bought_at);

  const add = async () => {
    if (!name.trim() || !num(amt)) return;
    const { error } = await sb().from("wishes").insert({ name: name.trim(), amount: num(amt) });
    if (error) return toast(error.message);
    setName(""); setAmt(""); refresh(["wishes"]);
  };
  const saveFund = async () => {
    const v = num(fund);
    patch((d) => ({ ...d, profile: { ...d.profile, wish_monthly: v } }));
    await sb().from("profiles").update({ wish_monthly: v }).eq("id", data!.profile.id);
  };
  const buy = async (id: string, nm: string) => {
    await sb().from("wishes").update({ bought_at: new Date().toISOString() }).eq("id", id);
    toast(`${nm} ticked off. Add the spend with Quick add when you pay.`); refresh(["wishes"]);
  };
  const remove = async (id: string) => { await sb().from("wishes").delete().eq("id", id); refresh(["wishes"]); };

  return (
    <section className="card p-4 md:p-5">
      <h2 className="text-[15px] font-extrabold flex items-center gap-2"><Gift size={16} /> Wish list</h2>
      <p className="text-[12.5px] text-muted">Things you&apos;d like to buy. Kairos sorts them by when they fit, without cutting your saving.</p>
      <label className="flex items-center justify-between gap-2 mt-3 card-soft p-2.5">
        <span className="text-[13px]">Set aside for wishes each month</span>
        <input className="input input-sm w-[110px] text-right" inputMode="numeric" placeholder="₹0" value={fund} onChange={(e) => setFund(e.target.value)} onBlur={saveFund} />
      </label>
      <div className="mt-3 space-y-2">
        {k.wishes.map((x) => (
          <div key={x.wish.id} className={`tile ${x.state === "ready" ? "tint-ok" : x.state === "soon" ? "tint-gold" : ""} py-2.5`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-[14px] truncate">{x.wish.name}</div>
                <div className="text-[12px] text-muted"><Money v={x.wish.amount} /> · {timeLabel(x.days)} of extra work</div>
              </div>
              <span className={`pill ${x.state === "ready" ? "p-ok" : x.state === "soon" ? "p-warn" : "p-mute"}`}>
                {x.state === "ready" ? "Ready now" : x.months === Infinity ? "Set a monthly amount" : x.state === "soon" ? `In about ${x.months} month${x.months > 1 ? "s" : ""}` : "Hold for now"}
              </span>
            </div>
            <div className="flex gap-1.5 mt-2">
              {x.state === "ready" && <button className="chip h-7" data-on="true" onClick={() => buy(x.wish.id, x.wish.name)}><Check size={13} /> Bought it</button>}
              <button className="chip h-7" onClick={() => remove(x.wish.id)}><Trash2 size={13} /> Remove</button>
            </div>
          </div>
        ))}
        {!k.wishes.length && <p className="text-[13px] text-muted py-2">Nothing on the list yet.</p>}
      </div>
      <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input input-sm flex-1 min-w-0" placeholder="What is it?" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input input-sm w-[110px] text-right" inputMode="numeric" placeholder="₹" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <button className="btn btn-primary h-[38px] w-[38px] p-0 shrink-0" aria-label="Add"><Plus size={16} /></button>
      </form>
      {bought.length > 0 && <p className="text-[12px] text-muted mt-3">Bought: {bought.map((b) => b.name).join(", ")}</p>}
    </section>
  );
}
