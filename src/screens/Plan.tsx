"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Gift, Plus, Scissors, Sparkles, Trash2 } from "lucide-react";
import { addMonths, inr, monthLabel, monthlyShare, monthName, plannedPot, timeLabel } from "@/engine/budget";
import { timeToReach } from "@/engine/goal";
import { useKairos, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { freedomClock, timeMeter } from "@/lib/pulse";
import { Money, Pills, Rolling, pf } from "@/ui/kit";
import { facts, KairosPanel } from "./Chat";
import type { Route } from "./Shell";

const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const span = (days: number) => { const a = Math.abs(days); return a >= 365 ? `${(a / 365.25).toFixed(1)} yrs` : a >= 60 ? `${Math.round(a / 30.44)} months` : `${Math.round(a)} days`; };

export default function Plan({ tab, toast, onGo }: { tab: "upcoming" | "next" | "whatif"; toast: (m: string) => void; onGo: (r: Route) => void }) {
  void onGo;
  return (
    <div className="space-y-4">
      {tab === "upcoming" && <><MonthAnalysis /><UpcomingView /></>}
      {tab === "next" && <NextMonthView />}
      {tab === "whatif" && <WhatIf toast={toast} />}
    </div>
  );
}

/* ---------- this month, as analysis: what was planned, what's gone, what's left, what you'll keep ---------- */
function MonthAnalysis() {
  const k = useKairos()!;
  const b = k.status.buckets;
  const f = Math.max(0.03, k.status.dayFrac);
  const plannedOut = k.totals.fixed + k.totals.living + k.totals.planned;
  const spent = b.fixed.spent + b.living.spent + b.planned.spent;
  const projLiving = k.status.dayFrac < 0.25 ? Math.max(b.living.spent, b.living.target) : b.living.spent / f;
  const willSave = Math.max(0, k.income.value - k.totals.fixed - projLiving - Math.max(b.planned.spent, k.totals.planned));
  const still = Math.max(0, k.income.value - k.incomeThisMonth);
  const parts = [
    { key: "fixed", label: "Fixed", v: k.totals.fixed },
    { key: "living", label: "Daily living", v: projLiving },
    { key: "planned", label: "Planned", v: k.totals.planned },
    { key: "savings", label: "You keep", v: willSave },
  ];
  const tot = Math.max(1, parts.reduce((s, p) => s + p.v, 0));
  return (
    <>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5 stagger">
        <Stat label="Expected this month" v={k.income.value} sub={`${inr(k.incomeThisMonth)} in so far`} tint="tint-ok" />
        <Stat label="Planned to spend" v={plannedOut} sub="fixed + daily + planned" tint="tint-fixed" />
        <Stat label="Spent so far" v={spent} sub={`${Math.round((spent / Math.max(1, plannedOut)) * 100)}% of plan`} tint="tint-living" />
        <Stat label="Still coming in" v={still} sub={still ? "income not yet landed" : "all income is in"} tint="tint-gold" />
        <Stat label="You'll keep" v={willSave} sub={`plan was ${inr(k.totals.savings)} · ${timeLabel(k.days(willSave))}`} tint={willSave >= k.totals.savings ? "tint-savings" : "tint-bad"} big />
      </div>
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[16px] font-extrabold">Where this month&apos;s income goes</h2>
          <span className="text-[12.5px] text-muted">Daily living projected at today&apos;s pace</span>
        </div>
        <div className="flex h-9 rounded-xl overflow-hidden mt-3">
          {parts.map((p) => p.v > 0 && (
            <div key={p.key} className="h-full flex items-center px-2 text-[11.5px] font-bold text-white overflow-hidden whitespace-nowrap" style={{ width: `${(p.v / tot) * 100}%`, background: `var(--t-${p.key})`, transition: "width .6s var(--ease-out)" }} title={`${p.label}: ${inr(p.v)}`}>
              {(p.v / tot) > 0.09 ? `${p.label} ${Math.round((p.v / tot) * 100)}%` : ""}
            </div>
          ))}
        </div>
        <Cuts k={k} basis="month" />
      </section>
    </>
  );
}

function Stat({ label, v, sub, tint, big = false }: { label: string; v: number; sub: string; tint: string; big?: boolean }) {
  return (
    <div className={`tile ${tint} ${big ? "col-span-2 lg:col-span-1" : ""}`}>
      <div className="kicker">{label}</div>
      <div className="text-[22px] font-extrabold mt-0.5"><Money v={v} roll /></div>
      <div className="text-[11.5px] text-muted">{sub}</div>
    </div>
  );
}

/* the cuts that buy back the most time: biggest daily-living lines, a 20% trim each */
function Cuts({ k, basis }: { k: Kairos; basis: "month" | "trend" }) {
  const rows = k.status.lines.filter((l) => l.bucket === "living").map((l) => {
    const base = basis === "month" ? Math.max(l.spent / Math.max(0.25, k.status.dayFrac), l.spent) : l.target;
    const cut = Math.max(500, Math.round((base * 0.2) / 500) * 500);
    return { name: l.cat.name, base, cut, days: k.days(cut) };
  }).filter((r) => r.base > 3000 && (r.days ?? 0) >= 1).sort((a, b) => b.base - a.base).slice(0, 3);
  if (!rows.length) return null;
  return (
    <div className="mt-4">
      <div className="kicker flex items-center gap-1.5"><Scissors size={13} /> Cut here, keep more</div>
      <div className="grid gap-2 md:grid-cols-3 mt-2">
        {rows.map((r) => (
          <div key={r.name} className="cut-card">
            <div className="text-[13px] font-bold truncate">{r.name}</div>
            <div className="text-[12px] text-muted">{basis === "month" ? "heading for" : "usually"} {inr(r.base)}</div>
            <div className="mt-1.5 text-[13.5px]">Cut <b>{inr(r.cut)}</b> → <b className="t-ok">+{timeLabel(r.days, { short: true })}</b> back</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- what-if: the date agreed at setup, the date you're heading for, and the date your changes would give ---------- */
function WhatIf({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data } = useStore();
  const [save, setSave] = useState(0), [income, setIncome] = useState(0), [trim, setTrim] = useState(0), [buy, setBuy] = useState(0);
  const m = timeMeter(k);
  const fc = freedomClock(k, m.days);
  const g = k.goal?.input;
  const today = new Date(k.today + "T00:00:00");
  const base = g ? timeToReach(g.amount, g.saved, Math.max(0, k.pace), k.growth, today) : null;
  const extra = save + income + Math.round((trim / 100) * k.totals.living);
  const changed = g ? timeToReach(g.amount, Math.max(0, g.saved - buy), Math.max(0, k.pace) + extra, k.growth, today) : null;
  const revised = fc?.now && base && changed ? new Date(fc.now.getTime() + (changed.date.getTime() - base.date.getTime())) : changed?.date ?? null;
  const diff = (a: Date | null, b: Date | null) => (a && b ? Math.round((a.getTime() - b.getTime()) / 864e5) : 0);
  const vsNow = diff(revised, fc?.now ?? null), vsPlan = diff(revised, fc?.planned ?? null);
  const touched = save || income || trim || buy;
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  const scenario = g ? { changed: !!touched, summary: {
    sliders: { save_more_per_month: save, extra_income_per_month: income, trim_daily_living_pct: trim, trim_daily_living_amount: Math.round((trim / 100) * k.totals.living), one_off_purchase_today: buy },
    agreed_freedom_date: iso(fc?.planned ?? null), freedom_date_at_todays_pace: iso(fc?.now ?? null), freedom_date_with_these_changes: iso(revised),
    days_vs_todays_pace: vsNow, days_vs_agreed: fc?.planned ? vsPlan : null, assumption: `growth ${Math.round(k.growth * 1000) / 10}% a year; changes kept up every month`,
  } } : null;
  const top = (data?.wishes ?? []).filter((w) => !w.bought_at).sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))[0];

  return (
    <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr] items-stretch">
      <div className="flex flex-col gap-4 min-w-0">
        <section className="card p-4 md:p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="text-[16px] font-extrabold">What if</h2>{k.goal && <span className="text-[12px] text-muted hidden sm:inline">{k.goal.name} · {inr(k.goal.input.amount)}</span>}</div>
          {!g ? <p className="text-[13px] text-muted mt-2">Set your freedom number in Configure and the three dates appear here.</p> : (
            <>
              <FreedomBoard revised={revised} planned={fc?.planned ?? null} pace={fc?.now ?? null} today={today} pct={Math.max(0, g.saved - buy) / g.amount} touched={!!touched} />
            </>
          )}
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2 mt-4">
            <Lever label="Save more each month" value={save} max={50000} step={1000} fmt={(v) => `+${inr(v)}`} onChange={setSave} />
            <Lever label="Extra income each month" value={income} max={100000} step={2000} fmt={(v) => `+${inr(v)}`} onChange={setIncome} />
            <Lever label="Trim daily living" value={trim} max={40} step={5} fmt={(v) => `−${v}% · ${inr(Math.round((v / 100) * k.totals.living))}`} onChange={setTrim} />
            <Lever label="A one-off purchase today" value={buy} max={500000} step={5000} fmt={(v) => inr(v)} onChange={setBuy} />
          </div>
          {touched > 0 && <button className="chip mt-3" onClick={() => { setSave(0); setIncome(0); setTrim(0); setBuy(0); }}>Reset</button>}
        </section>
        {k.on("wishlist") && <WishList toast={toast} />}
      </div>
      <div className="relative h-[620px] lg:h-auto min-h-0"><div className="lg:absolute lg:inset-0 h-full"><KairosPanel scenario={scenario} topWish={top ? { name: top.name, amount: top.amount } : null} /></div></div>
    </div>
  );
}

function Lever({ label, value, max, step, fmt, onChange }: { label: string; value: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-[13px]"><span className="font-semibold">{label}</span><b className="t-acc num">{fmt(value)}</b></div>
      <input type="range" className="slider" style={pf(value, 0, max)} min={0} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/* ---------- wish list: add it, Kairos ranks it; each wish shows its cost in work and in freedom ---------- */
function WishList({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh, eye } = useStore();
  const [name, setName] = useState("");
  const [amt, setAmt] = useState("");
  const [ranking, setRanking] = useState(false);
  const g = k.goal?.input;
  const today = new Date(k.today + "T00:00:00");
  const base = g ? timeToReach(g.amount, g.saved, Math.max(0, k.pace), k.growth, today) : null;
  const delay = (cost: number) => { if (!g || !base) return 0; const t = timeToReach(g.amount, Math.max(0, g.saved - cost), Math.max(0, k.pace), k.growth, today); return t ? Math.round((t.date.getTime() - base.date.getTime()) / 864e5) : 0; };
  const open = (data!.wishes ?? []).filter((w) => !w.bought_at).sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999) || a.amount - b.amount);
  const bought = (data!.wishes ?? []).filter((x) => x.bought_at);
  const total = open.reduce((s, w) => s + w.amount, 0);
  const ranked = useRef(false);
  // until Kairos has ranked it: one blunt line from the numbers
  const blunt = (cost: number, d: number) => {
    const work = timeLabel(k.days(cost));
    if (!g || d <= 0) return `That's ${work} of work. Worth it? Think twice.`;
    return d >= 365 ? `Buy this and you work ${span(d)} longer before you're free. ${work} of salary, gone. Don't.`
      : d >= 60 ? `${work} of work, and freedom slips ${span(d)} because that money stops growing. Wait.`
      : `${work} of work; freedom slips ${span(d)}. Fine, if you really want it.`;
  };

  const rank = async () => {
    if (!open.length) return;
    setRanking(true);
    try {
      const r = await callFn<{ items: { id: string; priority: number; note: string }[] }>("chat", { mode: "wishes", facts: facts(k, ""), hide_amounts: eye,
        wishes: open.map((w) => ({ id: w.id, name: w.name, cost: w.amount, days_of_work: Math.round(k.days(w.amount) ?? 0), freedom_delay_days: delay(w.amount) })) });
      await Promise.all(r.items.map((it) => sb().from("wishes").update({ priority: it.priority, ai_note: it.note }).eq("id", it.id)));
      refresh(["wishes"]);
    } catch (e) { toast((e as Error).message); }
    setRanking(false);
  };
  // rank once when unranked wishes are on screen
  useEffect(() => { if (!ranked.current && open.some((w) => w.priority == null)) { ranked.current = true; rank(); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!name.trim() || !num(amt)) return;
    const { error } = await sb().from("wishes").insert({ name: name.trim(), amount: num(amt) });
    if (error) return toast(error.message);
    setName(""); setAmt(""); ranked.current = false; await refresh(["wishes"]);
  };
  const buyIt = async (id: string, nm: string) => { await sb().from("wishes").update({ bought_at: new Date().toISOString() }).eq("id", id); toast(`${nm} ticked off. Add the spend with Quick add when you pay.`); refresh(["wishes"]); };
  const remove = async (id: string) => { await sb().from("wishes").delete().eq("id", id); refresh(["wishes"]); };

  return (
    <section className="card p-4 md:p-5 flex-1 flex flex-col">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-extrabold flex items-center gap-2"><Gift size={16} /> Wish list</h2>
        {open.length > 1 && <button className="chip h-8" disabled={ranking} onClick={rank}><Sparkles size={13} /> {ranking ? "Kairos is judging…" : "Re-rank"}</button>}
      </div>
      {(
        <div className="wish-ribbon mt-3">
          <span><b>{open.length}</b> wishes</span><span><b><Money v={total} short /></b> in all</span><span><b>{timeLabel(k.days(total), { short: true })}</b> of your pay</span>{g && <span>buy them all: free <b className={total ? "t-bad" : ""}>{total ? `${span(delay(total))} later` : "on the same day"}</b></span>}
        </div>
      )}
      <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input input-sm flex-1 min-w-0" placeholder="What do you want?" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input input-sm w-[120px] text-right" inputMode="numeric" placeholder="₹ about" value={amt ? "₹" + num(amt).toLocaleString("en-IN") : ""} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, ""))} />
        <button className="btn btn-primary h-[38px] w-[38px] p-0 shrink-0" aria-label="Add wish"><Plus size={16} /></button>
      </form>
      <div className="mt-3 space-y-2 h-[300px] lg:h-auto lg:flex-1 lg:min-h-[300px] lg:max-h-[420px] overflow-y-auto pr-1 wish-scroll">
        {open.map((w, i) => {
          const d = delay(w.amount);
          return (
            <motion.div key={w.id} layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ layout: { type: "spring", duration: 0.5, bounce: 0.15 }, delay: i * 0.03 }} className="wish-row">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2"><span className="font-bold text-[14px] truncate">{w.name}</span><b className="num text-[14px] shrink-0"><Money v={w.amount} /></b></div>
                <div className="wish-say"><span className="wish-say-who">Kairos</span>{w.ai_note || blunt(w.amount, d)}</div>
                <div className="flex gap-1.5 mt-2">
                  <button className="chip h-7" onClick={() => buyIt(w.id, w.name)}><Check size={13} /> Bought it</button>
                  <button className="chip h-7" onClick={() => remove(w.id)}><Trash2 size={13} /> Remove</button>
                </div>
              </div>
            </motion.div>
          );
        })}
        {!open.length && (
          <div className="wish-empty">
            {[0, 1, 2].map((i) => <div key={i} className="wish-ghost" style={{ opacity: 1 - i * 0.28 }}><span className="ghost-bar" style={{ width: `${62 - i * 14}%` }} /><span className="ghost-bar ml-auto" style={{ width: "14%" }} /></div>)}
            <p className="text-[13px] text-muted text-center pt-2">Your wishes line up here, ranked by Kairos.<br />Add the thing you keep thinking about and see what it really costs.</p>
          </div>
        )}
      </div>
      {bought.length > 0 && <p className="text-[12px] text-muted mt-3">Bought: {bought.map((b) => b.name).join(", ")}</p>}
    </section>
  );
}

/* ---------- what is coming: one list, dated, built from income streams, fixed and savings lines, and planned extras ---------- */
type Up = { date: string; label: string; amount: number; kind: "in" | "bill" | "saving" | "planned"; note: string };
function upcomingItems(k: NonNullable<ReturnType<typeof useKairos>>, horizonDays = 60, invoices: { title: string; amount: number; due_date: string | null }[] = []): Up[] {
  const out: Up[] = [];
  for (const u of invoices) out.push({ date: u.due_date && u.due_date > k.today ? u.due_date : k.today, label: u.title, amount: u.amount, kind: "bill", note: "invoice from your mailbox" });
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
  const { eye, data } = useStore();
  const items = upcomingItems(k, 60, data?.upcoming ?? []);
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

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Next 30 days, day by day</h2>
        <p className="text-[12.5px] text-muted">Going out: <b className="text-ink"><Money v={sum(out7)} /></b> in 7 days, <b className="text-ink"><Money v={sum(out30)} /></b> in 30 · coming in: <b className="t-ok"><Money v={sum(in30)} /></b> · hover a day.</p>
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
  const [basis, setBasis] = useState<"budget" | "last" | "avg3">("avg3");
  const [buffer, setBuffer] = useState(10);
  const [off, setOff] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem("kairos.nextOff") ?? "[]")); } catch { return new Set(); } });
  const flip = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); try { localStorage.setItem("kairos.nextOff", JSON.stringify([...n])); } catch {} return n; });
  const living = k.lines.filter((l) => l.bucket === "living");
  const spentIn = (id: string, back: number) => (k.txns as { category_id: string | null; direction: string; txn_date: string; amount: number }[]).filter((t) => t.category_id === id && t.direction === "debit" && t.txn_date.slice(0, 7) === addMonths(k.today, -back).slice(0, 7)).reduce((s, t) => s + t.amount, 0);
  const hasHistory = living.some((l) => spentIn(l.id, 1) + spentIn(l.id, 2) + spentIn(l.id, 3) > 0);
  const everyday = (id: string, target: number) => basis === "budget" || !hasHistory ? target : basis === "last" ? spentIn(id, 1) : (spentIn(id, 1) + spentIn(id, 2) + spentIn(id, 3)) / 3;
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
  const commit = sub(groups[0].rows) + sub(groups[2].rows);
  const regular = sub(groups[3].rows) + buf;
  const canSave = income - commit - regular;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5 stagger">
        <Stat label={`Expected in ${monthName(Number(next.slice(5, 7)))}`} v={income} sub={`${k.streams.length} income stream${k.streams.length === 1 ? "" : "s"}`} tint="tint-ok" />
        <Stat label="Commitments" v={commit} sub="bills, EMIs, planned extras" tint="tint-fixed" />
        <Stat label="Regular spend" v={regular} sub={`${!hasHistory || basis === "budget" ? "your targets" : basis === "last" ? "last month" : "3-month trend"} + ${buffer}% buffer`} tint="tint-living" />
        <Stat label="Needed to run the month" v={Math.ceil((commit + regular) / 1000) * 1000} sub={`plus ${inr(sub(groups[1].rows))} you planned to save`} tint="tint-gold" />
        <Stat label="You can save" v={Math.max(0, canSave)} sub={canSave < 0 ? `short by ${inr(-canSave)}` : `${timeLabel(k.days(Math.max(0, canSave)))} of freedom`} tint={canSave >= sub(groups[1].rows) ? "tint-savings" : "tint-bad"} big />
      </div>
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div><div className="label mb-2">Regular spend based on</div><Pills size="sm" value={basis} onChange={(v) => setBasis(v)} options={[{ value: "avg3", label: "3-month trend" }, { value: "last", label: "Last month" }, { value: "budget", label: "My targets" }]} /></div>
          <div className="min-w-[200px] flex-1 max-w-[320px]"><div className="label mb-1">Buffer on daily living · {buffer}%</div><input type="range" className="slider" style={pf(buffer, 0, 30)} min={0} max={30} step={5} value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} /></div>
        </div>
        {!hasHistory && basis !== "budget" && <p className="text-[12px] text-muted mt-2">No spending history yet, so your targets stand in for the trend.</p>}
        <Cuts k={k} basis="trend" />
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

/* a calendar that turns: each part (day, month, year) flips like a desk calendar page when it changes */
function FlipDate({ d }: { d: Date }) {
  const parts = [String(d.getDate()), d.toLocaleDateString("en-IN", { month: "short" }), String(d.getFullYear())];
  return <span className="flip-date">{parts.map((p, i) => <FlipPart key={i} v={p} />)}</span>;
}
function FlipPart({ v }: { v: string }) {
  const reduce = useReducedMotion();
  const prev = useRef(v);
  const dir = useRef(1);
  if (prev.current !== v) {
    const a = Number(prev.current), b = Number(v);
    dir.current = isNaN(a) || isNaN(b) ? 1 : b >= a ? 1 : -1;
    prev.current = v;
  }
  const t = { duration: reduce ? 0 : 0.42, ease: [0.23, 1, 0.32, 1] as const };
  return (
    <span className="flip-part">
      <span className="flip-ghost" aria-hidden>{v}</span>
      <AnimatePresence initial={false} custom={dir.current}>
        <motion.span key={v} className="flip-val" custom={dir.current}
          variants={{ in: (k: number) => ({ y: k > 0 ? "70%" : "-70%", rotateX: k > 0 ? -80 : 80, opacity: 0, filter: "blur(2px)" }), on: { y: "0%", rotateX: 0, opacity: 1, filter: "blur(0px)" }, out: (k: number) => ({ y: k > 0 ? "-70%" : "70%", rotateX: k > 0 ? 80 : -80, opacity: 0, filter: "blur(2px)" }) }}
          initial="in" animate="on" exit="out" transition={t}>{v}</motion.span>
      </AnimatePresence>
    </span>
  );
}

/* the freedom day as a departure board: the new date in big split-flap letters that cascade when it moves,
   a status like a flight ("on time", "early by 3 months", "delayed by 8 months"), and the two reference dates below */
function FreedomBoard({ revised, planned, pace, today, pct, touched }: { revised: Date | null; planned: Date | null; pace: Date | null; today: Date; pct: number; touched: boolean }) {
  const ref = planned ?? pace;
  const late = revised && ref ? Math.round((revised.getTime() - ref.getTime()) / 864e5) : 0;
  const onTime = Math.abs(late) <= 15;
  // how strongly the board leans green (ahead) or red (behind): 0 on time, up to 1 at a year either way
  const lean = onTime ? 0 : Math.min(1, 0.5 + Math.abs(late) / 365 * 0.5);
  const status = !revised ? "NOT SET" : onTime ? "ON TIME" : late < 0 ? `EARLY BY ${span(-late).toUpperCase()}` : `DELAYED BY ${span(late).toUpperCase()}`;
  const kind = onTime ? "ontime" : late < 0 ? "early" : "late";
  const fmt = (d: Date | null) => (d ? `${String(d.getDate()).padStart(2, "0")} ${d.toLocaleDateString("en-IN", { month: "short" }).toUpperCase()} ${d.getFullYear()}` : "-- --- ----");
  const away = revised ? span((revised.getTime() - today.getTime()) / 864e5) : "";
  return (
    <div className={`fb fb-${kind} mt-3`} style={{ ["--g" as string]: late < 0 ? lean : 0, ["--r" as string]: late > 0 ? lean : 0 }}>
      <div className="fb-top">
        <span className="fb-label">Freedom day{touched ? " · with your changes" : ""}</span>
        <span className="fb-status" aria-live="polite"><i />{status}</span>
      </div>
      <div className="fb-row" aria-label={revised ? `Freedom day ${revised.toDateString()}` : "Freedom day not set"}>
        {fmt(revised).split("").map((ch, i) => ch === " " ? <span key={i} className="fb-gap" /> : <Flap key={i} ch={ch} delay={i * 35} />)}
      </div>
      <div className="fb-foot">
        {away && <span className="fb-away">{away} away</span>}
        <span className="fb-pct">{pct > 0 && pct < 0.01 ? "<1" : Math.round(pct * 100)}% of your freedom fund saved</span>
      </div>
      <div className="fb-refs">
        <div><span>Agreed at setup</span><b>{planned ? fmtDate(planned) : "not agreed"}</b></div>
        <div><span>At today&apos;s pace</span><b>{pace ? fmtDate(pace) : "no saving yet"}</b></div>
      </div>
    </div>
  );
}

function Flap({ ch, delay }: { ch: string; delay: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(ch);
  const [prev, setPrev] = useState(ch);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (ch === shown) return;
    const t = setTimeout(() => { setPrev(shown); setShown(ch); setN((x) => x + 1); }, reduce ? 0 : delay);
    return () => clearTimeout(t);
  }, [ch]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="flap">
      <span className="flap-half flap-t"><span>{shown}</span></span>
      <span className="flap-half flap-b"><span>{shown}</span></span>
      {n > 0 && !reduce && (
        <>
          <span key={"a" + n} className="flap-half flap-t flap-fold"><span>{prev}</span></span>
          <span key={"b" + n} className="flap-half flap-b flap-drop"><span>{shown}</span></span>
        </>
      )}
    </span>
  );
}
