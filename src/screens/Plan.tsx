"use client";
import { useMemo, useState } from "react";
import { Check, Gift, Plus, Sparkles, Trash2, TrendingUp } from "lucide-react";
import { addMonths, BUCKET_LABEL, BUCKETS, inr, monthLabel, monthlyShare, monthName, neededForTarget, plannedPot, projectPlan, timeLabel, type WhatIf } from "@/engine/budget";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { Money, Pills, Rolling, soft } from "@/ui/kit";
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
  const [tab, setTab] = useState<"upcoming" | "next" | "whatif">("upcoming");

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

      <Pills value={tab} onChange={(v) => soft(() => setTab(v))} options={[{ value: "upcoming", label: "Upcoming" }, { value: "next", label: "Plan next month" }, { value: "whatif", label: "What-If and goals" }]} />
      {tab === "upcoming" && <UpcomingView />}
      {tab === "next" && <NextMonthView />}
      {tab === "whatif" && <>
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
      </>}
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
    await sb().from("households").update({ wish_monthly: v }).eq("id", data!.hh.id);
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


/* ---------- what is coming: one list, dated, built from income streams, fixed and savings lines, and planned extras ---------- */
type Up = { date: string; label: string; amount: number; kind: "in" | "bill" | "saving" | "planned"; note: string };
function upcomingItems(k: NonNullable<ReturnType<typeof useKairos>>, horizonDays = 60): Up[] {
  const out: Up[] = [];
  const t0 = new Date(k.today + "T00:00:00Z").getTime();
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const onDay = (monthIso: string, day: number) => { const d = new Date(monthIso + "T00:00:00Z"); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), Math.min(day, last))); };
  const months = [0, 1, 2].map((n) => addMonths(k.today, n));
  for (const [mi, m] of months.entries()) {
    for (const s of k.inc) {
      const date = onDay(m, s.dueDay);
      if (mi === 0 && s.state === "received") continue;
      out.push({ date: mi === 0 && s.state === "late" ? k.today : date, label: s.stream.label ?? s.stream.kind, amount: s.stream.amount_monthly, kind: "in", note: mi === 0 && s.state === "late" ? `late · expected by the ${s.dueDay}` : "expected" });
    }
    for (const l of k.status.lines) {
      if (l.bucket !== "fixed" && l.bucket !== "savings") continue;
      if (mi === 0 && l.spent >= l.target * 0.99) continue;
      const due = l.cat.due_day ?? 5;
      const date = onDay(m, due);
      out.push({ date: mi === 0 && date < k.today ? k.today : date, label: l.cat.name, amount: mi === 0 ? l.target - l.spent : l.target, kind: l.bucket === "savings" ? "saving" : "bill", note: mi === 0 && date < k.today ? "not paid yet" : l.bucket === "savings" ? "goes to savings" : "fixed commitment" });
    }
    for (const c of k.lines.filter((x) => x.bucket === "planned" && x.due_month === Number(m.slice(5, 7)))) {
      const pot = plannedPot(c, k.today);
      out.push({ date: onDay(m, 15), label: c.name, amount: c.annual_amount ?? 0, kind: "planned", note: `planned extra · ${inr(pot.parked)} parked so far` });
    }
  }
  return out.filter((x) => (new Date(x.date + "T00:00:00Z").getTime() - t0) / 864e5 <= horizonDays && x.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
}
const KIND = { in: ["Income", "p-ok"], bill: ["Bill", "p-acc"], saving: ["Saving", "p-mute"], planned: ["Planned", "p-warn"] } as const;

export function UpcomingView() {
  const k = useKairos()!;
  const { eye } = useStore();
  const items = upcomingItems(k, 60);
  const t0 = new Date(k.today + "T00:00:00Z").getTime();
  const inDays = (d: string) => Math.round((new Date(d + "T00:00:00Z").getTime() - t0) / 864e5);
  const out30 = items.filter((x) => x.kind !== "in" && inDays(x.date) <= 30);
  const out7 = out30.filter((x) => inDays(x.date) <= 7);
  const in30 = items.filter((x) => x.kind === "in" && inDays(x.date) <= 30);
  const sum = (xs: Up[]) => xs.reduce((s, x) => s + x.amount, 0);
  const days = Array.from({ length: 31 }, (_, i) => ({ i, date: new Date(t0 + i * 864e5).toISOString().slice(0, 10) })).map((d) => ({ ...d, out: sum(out30.filter((x) => x.date === d.date)) }));
  const max = Math.max(1, ...days.map((d) => d.out));
  const [hover, setHover] = useState<number | null>(null);
  const short = (n: number) => (eye ? "₹••" : n >= 100000 ? `₹${(n / 100000).toFixed(2)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(1)}k` : `₹${Math.round(n)}`);
  // group the list by week
  const weeks = new Map<string, Up[]>();
  for (const x of items.filter((y) => y.kind !== "in")) { const d = new Date(x.date + "T00:00:00Z"); const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); weeks.set(mon, [...(weeks.get(mon) ?? []), x]); }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 stagger">
        <div className="tile tint-bad"><div className="kicker">Next 7 days</div><div className="text-[24px] font-extrabold"><Money v={sum(out7)} roll /></div><div className="text-[12px] text-muted">{out7.length} payments going out</div></div>
        <div className="tile tint-fixed"><div className="kicker">Next 30 days</div><div className="text-[24px] font-extrabold"><Money v={sum(out30)} roll /></div><div className="text-[12px] text-muted">{out30.length} payments going out</div></div>
        <div className="tile tint-ok"><div className="kicker">Coming in · 30 days</div><div className="text-[24px] font-extrabold t-ok"><Money v={sum(in30)} roll /></div><div className="text-[12px] text-muted">{in30.length} income {in30.length === 1 ? "credit" : "credits"}</div></div>
        <div className={`tile ${sum(in30) - sum(out30) >= 0 ? "tint-savings" : "tint-bad"}`}><div className="kicker">Left after these</div><div className="text-[24px] font-extrabold"><Money v={sum(in30) - sum(out30)} roll /></div><div className="text-[12px] text-muted">before daily living</div></div>
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Next 30 days, day by day</h2>
        <p className="text-[12.5px] text-muted">Bills, savings and planned extras with a known date · hover a day.</p>
        <div className="relative h-[180px] mt-6 flex items-end gap-[3px]">
          {days.map((d) => (
            <div key={d.i} className="flex-1 h-full flex flex-col justify-end items-center relative" onMouseEnter={() => setHover(d.i)} onMouseLeave={() => setHover(null)}>
              {hover === d.i && d.out > 0 && <div className="absolute -top-2 z-10 card px-2 py-1 text-[11.5px] whitespace-nowrap -translate-y-full">{new Date(d.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · <b>{short(d.out)}</b></div>}
              <div className="w-full rounded-t-md" style={{ height: d.out ? `${Math.max(3, (d.out / max) * 100)}%` : 2, background: d.out ? (d.i <= 7 ? "#7E3F68" : "#4B3FA0") : "var(--line)", transformOrigin: "bottom", animation: `growY .5s var(--ease-out) ${d.i * 12}ms both` }} />
              <div className="h-5 text-[11px] text-muted mt-1">{d.i % 3 === 0 ? Number(d.date.slice(8, 10)) : ""}</div>
            </div>
          ))}
        </div>
        <div className="flex gap-4 text-[12.5px] mt-2"><span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[4px]" style={{ background: "#7E3F68" }} />Next 7 days</span><span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[4px]" style={{ background: "#4B3FA0" }} />Later</span></div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] items-start">
        <section className="card p-4 md:p-5">
          <h2 className="text-[16px] font-extrabold">What is coming up</h2>
          <p className="text-[12.5px] text-muted mb-2">Next 60 days, by week.</p>
          {[...weeks.entries()].map(([w, xs]) => (
            <div key={w} className="mb-2">
              <div className="kicker py-2 border-b border-[color:var(--glass-edge)]">Week of {new Date(w).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · {short(sum(xs))}</div>
              {xs.map((x, n) => {
                const d = inDays(x.date);
                return (
                  <div key={n} className="grid grid-cols-[72px_1fr_auto_auto] items-center gap-3 py-2.5 border-b border-[color:var(--glass-edge)]">
                    <div><div className="text-[13.5px]">{new Date(x.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</div><span className={`pill ${d <= 3 ? "p-bad" : "p-mute"}`}>{d <= 0 ? "today" : `in ${d} d`}</span></div>
                    <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{x.label}</div><div className="text-[12px] text-muted truncate">{x.note}</div></div>
                    <span className={`pill ${KIND[x.kind][1]} hidden sm:inline-flex`}>{KIND[x.kind][0]}</span>
                    <b className="num text-right min-w-[80px]"><Money v={x.amount} /></b>
                  </div>
                );
              })}
            </div>
          ))}
          {!weeks.size && <p className="text-[13px] text-muted">Nothing dated yet. Add due days to fixed lines in Configure.</p>}
        </section>
        <section className="card p-4 md:p-5">
          <h2 className="text-[16px] font-extrabold">Money coming in</h2>
          <p className="text-[12.5px] text-muted mb-2">Income streams expected in the next 60 days.</p>
          {items.filter((x) => x.kind === "in").map((x, n) => (
            <div key={n} className="flex items-start justify-between gap-3 py-2.5 border-b border-[color:var(--glass-edge)]">
              <div><div className="font-semibold text-[14px]">{x.label}</div><div className="text-[12px] text-muted">{new Date(x.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · {x.note}</div></div>
              <b className="num t-ok">+<Money v={x.amount} /></b>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

/* ---------- next month: the one number to keep aside, and how it is built ---------- */
export function NextMonthView() {
  const k = useKairos()!;
  const next = addMonths(k.today, 1);
  const [basis, setBasis] = useState<"budget" | "last" | "avg3">("budget");
  const [buffer, setBuffer] = useState(10);
  const [off, setOff] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem("kairos.nextOff") ?? "[]")); } catch { return new Set(); } });
  const flip = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); try { localStorage.setItem("kairos.nextOff", JSON.stringify([...n])); } catch {} return n; });
  const living = k.lines.filter((l) => l.bucket === "living");
  const spentIn = (id: string, back: number) => (k.txns as { category_id: string | null; direction: string; txn_date: string; amount: number }[]).filter((t) => t.category_id === id && t.direction === "debit" && t.txn_date.slice(0, 7) === addMonths(k.today, -back).slice(0, 7)).reduce((s, t) => s + t.amount, 0);
  const everyday = (id: string, target: number) => basis === "budget" ? target : basis === "last" ? spentIn(id, 1) : (spentIn(id, 1) + spentIn(id, 2) + spentIn(id, 3)) / 3;
  const groups = [
    { title: "Fixed commitments", rows: k.lines.filter((l) => l.bucket === "fixed").map((l) => ({ id: l.id, name: l.name, note: l.due_day ? `due on the ${l.due_day}` : "monthly", amount: l.monthly_target })) },
    { title: "Savings and investments", rows: k.lines.filter((l) => l.bucket === "savings").map((l) => ({ id: l.id, name: l.name, note: "goes to savings", amount: l.monthly_target })) },
    { title: "Planned extras, parked", rows: k.lines.filter((l) => l.bucket === "planned").map((l) => ({ id: l.id, name: l.name, note: `${inr(l.annual_amount ?? 0)} due in ${monthName(l.due_month ?? 12)}`, amount: monthlyShare(l) })) },
    { title: `Daily living · ${basis === "budget" ? "your targets" : basis === "last" ? "last full month" : "3-month average"}`, rows: living.map((l) => ({ id: l.id, name: l.name, note: `target ${inr(l.monthly_target)}`, amount: Math.round(everyday(l.id, l.monthly_target)) })) },
  ];
  const sub = (rows: { id: string; amount: number }[]) => rows.filter((r) => !off.has(r.id)).reduce((s, r) => s + r.amount, 0);
  const base = groups.reduce((s, g) => s + sub(g.rows), 0);
  const buf = (sub(groups[3].rows) * buffer) / 100;
  const keep = Math.ceil((base + buf) / 1000) * 1000;
  const income = k.income.value;
  return (
    <div className="space-y-4">
      <section className="card p-5 md:p-6">
        <div className="serif text-[26px] md:text-[30px] leading-tight">Keep aside for {monthLabel(next)}: the full amount you pay</div>
        <div className="text-[44px] md:text-[54px] font-extrabold tracking-tight leading-none mt-2 t-acc"><Money v={keep} roll /></div>
        <div className="text-[14px] mt-2">Expected income <b><Money v={income} /></b> · {income - keep >= 0 ? <>left over <b className="t-ok"><Money v={income - keep} /></b></> : <>short by <b className="t-bad"><Money v={keep - income} /></b></>}</div>
        <div className="grid gap-4 md:grid-cols-[auto_auto_1fr] items-end mt-5">
          <div><div className="label mb-2">Everyday spend based on</div><Pills size="sm" value={basis} onChange={(v) => setBasis(v)} options={[{ value: "budget", label: "My targets" }, { value: "last", label: "Last full month" }, { value: "avg3", label: "3-month average" }]} /></div>
          <div className="min-w-[220px]"><div className="label mb-1">Buffer on daily living · {buffer}%</div><input type="range" className="slider" min={0} max={30} step={5} value={buffer} style={{ "--p": `${(buffer / 30) * 100}%` } as React.CSSProperties} onChange={(e) => setBuffer(Number(e.target.value))} /></div>
          <div className="flex h-3 rounded-full overflow-hidden self-center">
            {(["fixed", "savings", "planned", "living"] as const).map((b, i) => { const v = sub(groups[i].rows) + (b === "living" ? buf : 0); return v > 0 ? <div key={b} style={{ width: `${(v / (base + buf || 1)) * 100}%`, background: `var(--t-${b})` }} /> : null; })}
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] items-start">
        <section className="card p-4 md:p-5">
          <h2 className="text-[16px] font-extrabold">How the figure is built</h2>
          <p className="text-[12.5px] text-muted mb-2">Untick a line to leave it out · remembered on this device.</p>
          {groups.map((g) => (
            <div key={g.title}>
              <div className="flex justify-between items-center px-2 py-2.5 mt-2 rounded-xl text-[14px] font-extrabold" style={{ background: "var(--soft)" }}><span>{g.title}</span><span className="num"><Money v={sub(g.rows)} /></span></div>
              {g.rows.map((r) => (
                <label key={r.id} className={`grid grid-cols-[22px_1fr_auto] items-center gap-3 px-2 py-2.5 border-b border-[color:var(--glass-edge)] cursor-pointer ${off.has(r.id) ? "opacity-45" : ""}`}>
                  <input type="checkbox" className="w-4 h-4 accent-[#6E3A66]" checked={!off.has(r.id)} onChange={() => flip(r.id)} />
                  <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{r.name}</div><div className="text-[12px] text-muted">{r.note}</div></div>
                  <span className="num font-bold"><Money v={r.amount} /></span>
                </label>
              ))}
            </div>
          ))}
          {buffer > 0 && <div className="flex justify-between px-2 py-2.5 text-[14px]"><span>Buffer {buffer}% on daily living</span><b className="num"><Money v={buf} /></b></div>}
        </section>
        <section className="card p-4 md:p-5 space-y-3 text-[13.5px] text-ink2">
          <h2 className="text-[16px] font-extrabold text-ink">Assumptions</h2>
          <p><b className="text-ink">Fixed commitments and savings</b> come from your budget in Configure, at their monthly targets.</p>
          <p><b className="text-ink">Planned extras</b> are parked a twelfth at a time, so the yearly bill never lands as a shock.</p>
          <p><b className="text-ink">Daily living</b> uses {basis === "budget" ? "your targets" : basis === "last" ? "what you actually spent last month" : "the average of the last three months"}, plus a {buffer}% buffer for the month that never goes to plan.</p>
          <p>Rounded up to the next thousand. Change any target in <b className="text-ink">Configure</b>.</p>
        </section>
      </div>
    </div>
  );
}
