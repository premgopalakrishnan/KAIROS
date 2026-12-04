"use client";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { ArrowRight, CalendarClock, Inbox, Lock, Repeat, Scissors, ShieldCheck, Sparkles, Target } from "lucide-react";
import { BUCKET_LABEL, BUCKETS, inr, monthOf, timeLabel } from "@/engine/budget";
import type { Transaction } from "@/engine/types";
import type { Kairos } from "@/lib/kairos";
import { futureValue } from "@/engine/goal";
import { DOSE_ASK, dailyDose, timeMeter, type Dose } from "@/lib/pulse";
import { useStore } from "@/lib/store";
import { Money, Pills, soft } from "@/ui/kit";
import { Donut } from "@/ui/charts";
import type { Route } from "./Shell";

const WIN = "#2E9A68", EVEN = "#D9A23A", LOSS = "#D0543F";
export const askKairos = (q: string) => window.dispatchEvent(new CustomEvent("kairos:ask", { detail: q }));

/* ---------- the time meter: one needle that decides how the month is going ---------- */
export function TimeMeter({ k, onGo }: { k: Kairos; onGo: (r: Route) => void }) {
  const m = timeMeter(k);
  const reduce = useReducedMotion();
  const R = Math.max(5, Math.ceil(Math.abs(m.days) / 5) * 5); // scale grows with the month, never pins
  const rot = -Math.max(-1, Math.min(1, m.days / R)) * 78; // left = time won
  const col = m.tone === "win" ? WIN : m.tone === "loss" ? LOSS : EVEN;
  const P = m.panels;
  const cx = 160, cy = 152, r = 118;
  const pt = (deg: number, rr = r) => [cx + rr * Math.cos((deg * Math.PI) / 180), cy - rr * Math.sin((deg * Math.PI) / 180)];
  const ticks = Array.from({ length: 13 }, (_, i) => 180 - i * 15);

  return (
    <section className="card meter-card p-4 md:p-5 rise" style={{ ["--m" as string]: col }}>
      <div className="flex items-center justify-between gap-2">
        <div className="kicker">The time meter · {new Date(k.today).toLocaleDateString("en-IN", { month: "long" })}</div>
        <span className="pill" style={{ background: `color-mix(in oklab, ${col} 16%, transparent)`, color: col }}>{m.tone === "win" ? "Saving time" : m.tone === "loss" ? "Losing time" : "On plan"}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_minmax(300px,360px)_1fr] items-center mt-2">
        <Panel title="Saved and earned" color={WIN} rows={[
          { label: "Saved this month", v: P.saved, sub: P.savingsPlan ? `of ${inr(P.savingsPlan)} planned · ${timeLabel(k.days(P.saved))} of life bought back` : `${timeLabel(k.days(P.saved))} of life bought back`, pct: P.savingsPlan ? P.saved / P.savingsPlan : null },
          { label: "Income received", v: P.incomeIn, sub: `of ${inr(P.incomeExp)} expected this month`, pct: P.incomeExp ? P.incomeIn / P.incomeExp : null },
          { label: "Saved in all", v: P.banked, sub: `${timeLabel(k.banked.days.value)} banked · grows to ${inr(Math.round(futureValue(P.banked, 0, 60, k.growth)))} in 5 years at ${Math.round(k.growth * 1000) / 10}%`, pct: null },
        ]} onClick={() => onGo("plan")} />
        <div className="order-first lg:order-none">
          <svg viewBox="0 0 320 186" className="w-full max-w-[360px] mx-auto block" role="img" aria-label={m.line}>
            <defs>
              <linearGradient id="mArc" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor={WIN} /><stop offset=".5" stopColor={EVEN} /><stop offset="1" stopColor={LOSS} />
              </linearGradient>
              <radialGradient id="mGlow"><stop offset="0" stopColor={col} stopOpacity=".35" /><stop offset="1" stopColor={col} stopOpacity="0" /></radialGradient>
            </defs>
            <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="color-mix(in oklab, var(--ink) 8%, transparent)" strokeWidth="22" strokeLinecap="round" />
            <path className="meter-arc" d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="url(#mArc)" strokeWidth="14" strokeLinecap="round" pathLength={1} />
            {ticks.map((a, i) => { const [x1, y1] = pt(a, r - 20), [x2, y2] = pt(a, r - (i % 3 ? 25 : 30)); return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--muted)" strokeOpacity=".5" strokeWidth={i % 3 ? 1 : 1.6} />; })}
            <text x={cx - r} y={cy + 24} textAnchor="middle" className="meter-lbl" fill={WIN}>+{R}d</text>
            <text x={cx} y={cy - r + 44} textAnchor="middle" className="meter-lbl" fill="var(--muted)">plan</text>
            <text x={cx + r} y={cy + 24} textAnchor="middle" className="meter-lbl" fill={LOSS}>−{R}d</text>
            <circle cx={cx} cy={cy} r="60" fill="url(#mGlow)" className="meter-glow" />
            <motion.g initial={{ rotate: reduce ? rot : 60 }} animate={{ rotate: rot }} transition={{ type: "spring", stiffness: 60, damping: 9, mass: 1.1 }} style={{ originX: `${cx}px`, originY: `${cy}px`, transformBox: "view-box" }}>
              <g className={reduce ? "" : "meter-breathe"} style={{ transformOrigin: `${cx}px ${cy}px`, transformBox: "view-box" }}>
                <path d={`M ${cx - 5} ${cy} L ${cx} ${cy - r + 16} L ${cx + 5} ${cy} Z`} fill="var(--ink)" />
                <circle cx={cx} cy={cy - r + 16} r="3.5" fill={col} />
              </g>
            </motion.g>
            <circle cx={cx} cy={cy} r="13" fill="var(--ink)" />
            <circle cx={cx} cy={cy} r="5" fill={col} className={reduce ? "" : "meter-hub"} />
          </svg>
          <div className="text-center -mt-1">
            <div className="text-[30px] md:text-[34px] font-extrabold tracking-tight leading-none" style={{ color: col }}>
              {Math.abs(m.days) < 0.5 ? "On plan" : `${m.days > 0 ? "+" : "−"}${timeLabel(Math.abs(m.days))}`}
            </div>
            <div className="text-[13px] text-ink2 mt-1.5 max-w-[320px] mx-auto">{m.line}</div>
          </div>
        </div>
        <Panel title="Spent" color={LOSS} rows={[
          { label: "Daily living", v: P.living, sub: P.livingTarget ? `${P.living > P.livingShare ? inr(P.living - P.livingShare) + " over" : inr(P.livingShare - P.living) + " under"} today's even share · ${timeLabel(k.days(P.living))} of work` : "", pct: P.livingTarget ? P.living / P.livingTarget : null, bad: P.living > P.livingShare },
          { label: "Bills and EMIs paid", v: P.fixedPaid, sub: `of ${inr(P.fixedTarget)} fixed this month`, pct: P.fixedTarget ? P.fixedPaid / P.fixedTarget : null },
          { label: "Planned extras", v: P.planned, sub: P.plannedTarget ? `of ${inr(P.plannedTarget)} set aside this month` : "Nothing planned this month", pct: P.plannedTarget ? P.planned / P.plannedTarget : null, bad: P.planned > P.plannedTarget },
        ]} onClick={() => onGo("spend")} />
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-[auto_1fr] items-center rounded-2xl px-4 py-3" style={{ background: "color-mix(in oklab, var(--ink) 4%, var(--glass))", border: "1px solid var(--glass-edge)" }}>
        <div className="kicker whitespace-nowrap">Where the month ends</div>
        <div className="text-[13.5px] text-ink2">
          Keep Daily living under <b className="text-ink">{inr(P.perDay)} a day</b> from here and you put away <b className="text-ink">{inr(P.holdSaved)}</b>: <b style={{ color: WIN }}>{timeLabel(P.holdDays)} banked</b> this month.{" "}
          {P.endSaved < P.holdSaved - 500 ? <>Carry on at today&apos;s pace and it drops to <b style={{ color: LOSS }}>{inr(P.endSaved)}</b>, {timeLabel(k.days(P.holdSaved - P.endSaved))} less.</> : <>At today&apos;s pace you do even better.</>}
          {m.drivers.length > 0 && <span className="block text-[12px] text-muted mt-1">What moves the needle: {m.drivers.map((x) => `${x.label} ${Math.abs(x.days) < 0.05 ? "even" : (x.days > 0 ? "+" : "−") + timeLabel(Math.abs(x.days), { short: true })}`).join(" · ")}</span>}
        </div>
      </div>
    </section>
  );
}

function Panel({ title, color, rows, onClick }: { title: string; color: string; rows: { label: string; v: number; sub: string; pct: number | null; bad?: boolean }[]; onClick: () => void }) {
  return (
    <button onClick={onClick} className="driver w-full text-left rounded-2xl p-3.5 border self-stretch flex flex-col gap-3" style={{ borderColor: `color-mix(in oklab, ${color} 26%, transparent)`, background: `color-mix(in oklab, ${color} 6%, var(--glass))` }}>
      <div className="kicker" style={{ color }}>{title}</div>
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex items-baseline justify-between gap-2"><span className="text-[13px] font-semibold text-ink2">{r.label}</span><span className="text-[18px] font-extrabold"><Money v={r.v} roll /></span></div>
          {r.pct !== null && <div className="h-1.5 rounded-full mt-1.5 overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 8%, transparent)" }}><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.pct * 100)}%`, background: r.bad ? LOSS : color, transition: "width .6s var(--ease-out)" }} /></div>}
          {r.sub && <div className="text-[11.5px] text-muted mt-1">{r.sub}</div>}
        </div>
      ))}
    </button>
  );
}

/* ---------- today's dose ---------- */
const ICON = { shield: ShieldCheck, cut: Scissors, repeat: Repeat, target: Target, inbox: Inbox, lock: Lock, calendar: CalendarClock } as const;

export function DailyDose({ k, onGo }: { k: Kairos; onGo: (r: Route) => void }) {
  const m = timeMeter(k);
  const dose = dailyDose(k, m.days);
  return (
    <section className="card p-4 flex flex-col">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="kicker flex items-center gap-1.5"><Sparkles size={13} /> Today&apos;s dose</div>
          <h2 className="text-[16px] font-extrabold mt-0.5">Three moves for {new Date(k.today).toLocaleDateString("en-IN", { weekday: "long" })}</h2>
        </div>
      </div>
      <div className="mt-3 space-y-2 stagger flex-1">
        {dose.map((d, i) => <DoseRow key={d.id} d={d} n={i + 1} onGo={onGo} />)}
        {dose.length === 0 && <div className="text-[13px] text-muted">Add a few days of spending and Kairos will have moves for you.</div>}
      </div>
      <button className="btn btn-primary mt-3 w-full justify-center" onClick={() => askKairos(DOSE_ASK)}><Sparkles size={15} /> Ask Kairos for a plan</button>
    </section>
  );
}

function DoseRow({ d, n, onGo }: { d: Dose; n: number; onGo: (r: Route) => void }) {
  const I = ICON[d.icon];
  return (
    <button onClick={() => d.go && onGo(d.go as Route)} className="dose w-full text-left flex gap-3 items-start rounded-2xl p-3">
      <span className="dose-ic shrink-0"><I size={16} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="font-bold text-[14px]">{d.title}</span>
          {d.days >= 0.5 && <span className="text-[11.5px] font-extrabold t-ok whitespace-nowrap">wins {timeLabel(d.days, { short: true })}</span>}
        </span>
        <span className="block text-[12.5px] text-ink2 mt-0.5">{d.body}</span>
      </span>
      <span className="dose-n shrink-0">{n}</span>
    </button>
  );
}

/* ---------- slice the month four ways ---------- */
type Slice = "bucket" | "category" | "weekday" | "merchant";
const PALETTE = ["#C24F8B", "#6E5BC7", "#C9861A", "#2E9A68", "#3E86B5", "#D0543F", "#BDB3BC"];

export function SliceCard({ k, onGo }: { k: Kairos; onGo: (r: Route) => void }) {
  const { eye } = useStore();
  const [v, setV] = useState<Slice>("bucket");
  const mtx = (k.txns as Transaction[]).filter((t) => t.direction === "debit" && monthOf(t.txn_date) === k.month && k.bucketOf(t) !== "savings" && !/transfer/i.test(k.categoryName(t)));
  const sum = (xs: Transaction[]) => xs.reduce((s, t) => s + t.amount, 0);
  const top = (key: (t: Transaction) => string) => {
    const m = new Map<string, number>();
    for (const t of mtx) m.set(key(t), (m.get(key(t)) ?? 0) + t.amount);
    const all = [...m].sort((a, b) => b[1] - a[1]);
    const head = all.slice(0, 6), rest = all.slice(6).reduce((s, x) => s + x[1], 0);
    return [...head, ...(rest ? [["Everything else", rest] as [string, number]] : [])].map(([label, value], i) => ({ label, value, color: PALETTE[i % PALETTE.length] }));
  };
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const parts = v === "bucket"
    ? BUCKETS.filter((b) => b !== "savings").map((b) => ({ label: BUCKET_LABEL[b], value: sum(mtx.filter((t) => k.bucketOf(t) === b)), color: `var(--t-${b})` }))
    : v === "category" ? top((t) => k.categoryName(t))
    : v === "merchant" ? top((t) => k.merchantName(t))
    : WD.map((w, i) => ({ label: w, value: sum(mtx.filter((t) => new Date(t.txn_date).getDay() === i)), color: PALETTE[i] }));
  const total = parts.reduce((s, p) => s + p.value, 0);
  const max = Math.max(1, ...parts.map((p) => p.value));
  const heavy = v === "weekday" ? [...parts].sort((a, b) => b.value - a.value)[0] : null;

  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-[15px] font-extrabold">This month, sliced</h2>
        <Pills size="sm" value={v} onChange={(x) => soft(() => setV(x))} options={[{ value: "bucket", label: "Buckets" }, { value: "category", label: "Categories" }, { value: "merchant", label: "Merchants" }, { value: "weekday", label: "Weekdays" }]} />
      </div>
      {v === "weekday" ? (
        <div>
          <div className="flex items-end gap-2 h-[150px]">
            {parts.map((p) => (
              <div key={p.label} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                <span className="text-[10.5px] font-bold text-muted num">{eye ? "••" : p.value >= 1000 ? `${(p.value / 1000).toFixed(1)}k` : Math.round(p.value)}</span>
                <span className="w-full rounded-t-lg bar-grow" style={{ height: `${(p.value / max) * 100}%`, minHeight: 3, background: p === heavy ? "var(--plum-solid, #6B2D5C)" : "color-mix(in oklab, var(--ink) 16%, transparent)" }} />
                <span className="text-[11.5px] font-bold">{p.label}</span>
              </div>
            ))}
          </div>
          {heavy && heavy.value > 0 && <p className="text-[12.5px] text-ink2 mt-3"><b className="text-ink">{heavy.label}</b> is your heaviest day: {Math.round((heavy.value / Math.max(1, total)) * 100)}% of this month&apos;s spend. Plan that day ahead and it costs less.</p>}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-4 items-center">
          <Donut key={v} size={156} parts={parts} fmt={(n) => (eye ? "₹••" : "₹" + Math.round(n).toLocaleString("en-IN"))} center={<div><div className="text-[11px] text-muted font-bold">Spent</div><div className="text-[16px] font-extrabold"><Money v={total} short /></div></div>} />
          <div className="flex-1 w-full space-y-2">
            {parts.filter((p) => p.value > 0).map((p) => (
              <div key={p.label}>
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="flex items-center gap-2 min-w-0"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: p.color }} /><span className="truncate font-semibold">{p.label}</span></span>
                  <span className="flex items-baseline gap-2 shrink-0"><Money v={p.value} short /><span className="text-[11px] text-muted w-9 text-right">{Math.round((p.value / Math.max(1, total)) * 100)}%</span></span>
                </div>
                <div className="h-1.5 rounded-full mt-1 overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 7%, transparent)" }}>
                  <div className="h-full rounded-full bar-grow-x" style={{ width: `${(p.value / max) * 100}%`, background: p.color }} />
                </div>
              </div>
            ))}
            <button className="text-[12px] font-bold t-acc flex items-center gap-1 pt-1" onClick={() => onGo(v === "merchant" ? "spend" : "budget")}>Slice it further <ArrowRight size={13} /></button>
          </div>
        </div>
      )}
    </section>
  );
}

