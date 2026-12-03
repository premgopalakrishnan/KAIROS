"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, CalendarClock, Info, Sparkles, Wand2 } from "lucide-react";
import { addDays, daysBetween, fmt, projectGoal, spanLabel } from "@/engine/engine";
import type { Explained } from "@/engine/types";
import { useModel, type Model } from "@/lib/model";
import { useStore } from "@/lib/store";
import { Bar, Money, Rolling, Section, Sheet } from "@/ui/kit";
import { parseAmount } from "@/lib/parse";
import type { Overlay, Route } from "./Shell";

const greeting = () => {
  const h = new Date(Date.now() + 330 * 60_000).getUTCHours();
  return h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

/** "5 months 12 days" style countdown for the hero. */
export function countdown(days: number) {
  if (days <= 0) return { big: "Now", small: "" };
  const y = Math.floor(days / 365.25);
  const mo = Math.floor((days - y * 365.25) / 30.4375);
  const dd = Math.round(days - y * 365.25 - mo * 30.4375);
  if (y > 0) return { big: `${y} yr${y > 1 ? "s" : ""}${mo ? ` ${mo} mo` : ""}`, small: "" };
  if (mo > 0) return { big: `${mo} month${mo > 1 ? "s" : ""}`, small: dd > 0 ? `${dd} day${dd > 1 ? "s" : ""}` : "" };
  return { big: `${dd} day${dd > 1 ? "s" : ""}`, small: "" };
}

export default function Home({ onGo, onOverlay, toast }: { onGo: (r: Route, t?: string) => void; onOverlay: (o: Overlay) => void; toast: (m: string) => void }) {
  const m = useModel()!;
  const { data } = useStore();
  const [explain, setExplain] = useState<{ title: string; e: Explained<unknown> } | null>(null);
  const [whatIf, setWhatIf] = useState("");
  const wiAmount = parseAmount(whatIf);
  void toast;

  const focusState = m.goalStates.find((g) => g.goal.id === m.focus?.id) ?? m.goalStates[0];
  const daysLeft = focusState?.proj.arrival ? daysBetween(m.today, focusState.proj.arrival) : null;
  const daysWonNow = m.thisMonth?.days ?? 0;
  const wiDays = wiAmount && m.focusMonthly > 0 ? m.costInDays(wiAmount).value : null;
  const heroDays = daysLeft !== null ? daysLeft + (wiDays ?? 0) : null;
  const cd = heroDays !== null ? countdown(heroDays) : null;
  const paydaySoon = daysBetween(m.cycle.start, m.today) <= 3;

  return (
    <div className="space-y-4 md:space-y-5">
      {/* greeting + headline */}
      <div className="rise">
        <div className="text-muted text-[14px]">{greeting()}, {data?.profile.name ?? "there"}.</div>
        <h1 className="text-[22px] md:text-[26px] font-bold mt-0.5">
          {m.plan && m.focus ? (
            daysWonNow >= 0
              ? <>You gained <span className="t-ok">{spanLabel(daysWonNow)}</span> on {m.focus.name} this month</>
              : <>You lost <span className="t-bad">{spanLabel(daysWonNow)}</span> on {m.focus.name} this month</>
          ) : "Set your first goal to start the clock"}
        </h1>
      </div>

      <div className="grid md:grid-cols-[1.35fr_1fr] gap-4 md:gap-5">
        {/* HERO: time to the goal */}
        {focusState && cd && (
          <section className="relative overflow-hidden rounded-[22px] grad-diag p-5 md:p-7 border border-line rise">
            <div className="flex items-start justify-between">
              <div className="text-[13px] font-semibold text-ink2 uppercase tracking-wider">Time to {focusState.goal.name}</div>
              <button className="press text-ink2" aria-label="How is this worked out" onClick={() => setExplain({ title: `Time to ${focusState.goal.name}`, e: { value: focusState.proj.arrival, formula: "months until already saved + growth + monthly saving ≥ target", inputs: { target: focusState.goal.target, savedNow: focusState.saved, monthly: focusState.monthly, growthPct: focusState.goal.growth_rate, arrival: focusState.proj.arrival, plannedArrival: focusState.planned.arrival } } })}><Info size={18} /></button>
            </div>
            <div className="mt-3 flex items-end gap-3 flex-wrap">
              <motion.div key={cd.big} initial={{ opacity: 0, y: 6, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.35 }} className="serif text-[64px] md:text-[84px] leading-[0.85]">{cd.big}</motion.div>
              {cd.small && <div className="serif text-[30px] md:text-[36px] leading-none text-ink2 pb-1.5">{cd.small}</div>}
            </div>
            <div className="mt-3 text-[14px] text-ink2">
              Arrives <b className="text-ink">{fmtDate(addDays(m.today, heroDays!))}</b>
              {focusState.vsPlan !== null && !wiDays && (
                <> · <span className={focusState.vsPlan >= 0 ? "t-ok" : "t-warn"}>{spanLabel(focusState.vsPlan)} {focusState.vsPlan >= 0 ? "ahead of" : "behind"} plan</span></>
              )}
              {!!wiDays && <> · <span className="t-bad">{spanLabel(wiDays)} later if you buy it</span></>}
            </div>
            <div className="mt-5">
              <div className="flex justify-between text-[12px] text-ink2 mb-1.5">
                <span><Money v={focusState.saved} short /> saved</span><span>of <Money v={focusState.goal.target} short /></span>
              </div>
              <div className="h-2.5 rounded-full bg-black/25 overflow-hidden relative">
                <motion.div className="h-full rounded-full bg-accent" style={{ originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: focusState.pct }} transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }} />
              </div>
            </div>
          </section>
        )}

        {/* Safe to spend */}
        {m.safe && (
          <section className="card p-5 md:p-6 flex flex-col rise">
            <div className="flex items-start justify-between">
              <div className="text-[13px] font-semibold text-muted uppercase tracking-wider">Safe to spend today</div>
              <button className="press text-muted" aria-label="How is this worked out" onClick={() => setExplain({ title: "Safe to spend", e: m.safe! })}><Info size={18} /></button>
            </div>
            <div className="serif text-[56px] leading-none mt-3"><Money v={m.safe.value} roll /></div>
            <div className="text-[14px] text-ink2 mt-2">a day for the next <b className="text-ink">{m.cycle.daysLeft} days</b>, until payday on {fmtDate(m.cycle.next)}</div>
            <div className="mt-auto pt-4 grid grid-cols-2 gap-2 text-[12px]">
              <div className="card-soft p-3"><div className="text-muted">Left this cycle</div><div className="font-bold text-[15px] mt-0.5"><Money v={Number(m.safe.inputs.leftForCycle)} /></div></div>
              <div className="card-soft p-3"><div className="text-muted">Saved first</div><div className="font-bold text-[15px] mt-0.5"><Money v={Number(m.safe.inputs.pots)} /></div></div>
            </div>
          </section>
        )}
      </div>

      {/* What-if */}
      <section className="card p-4 rise">
        <div className="flex items-center gap-2 text-[13px] font-bold text-ink2 uppercase tracking-wide mb-2.5"><Wand2 size={15} /> What if I buy…</div>
        <div className="flex gap-2">
          <input className="input" placeholder='e.g. "iPhone 80k" or "Goa flights 24,000"' value={whatIf} onChange={(e) => setWhatIf(e.target.value)} />
          {whatIf && <button className="btn btn-ghost shrink-0" onClick={() => setWhatIf("")}>Clear</button>}
        </div>
        {wiAmount ? (
          <p className="mt-3 text-[14px] text-ink2">
            <Money v={wiAmount} /> moves <b className="text-ink">{m.focus?.name}</b> by <b className="t-bad">{spanLabel(wiDays)}</b>
            {" "}— that's {Math.max(1, Math.round(wiAmount / Math.max(1, m.safe?.value ?? 1)))} days of today's safe-to-spend. Watch the track below slide.
          </p>
        ) : <p className="mt-2 text-[13px] text-muted">Type any spend to see what it costs in time before you pay.</p>}
      </section>

      {/* Goal Track */}
      <GoalTrack m={m} extraDays={wiDays ?? 0} />

      <div className="grid md:grid-cols-2 gap-4 md:gap-5">
        {/* kitties */}
        <Section title="Kitties this month" action={<button className="text-[12px] text-accent font-semibold" onClick={() => onGo("insights", "spend")}>See spend</button>}>
          <div className="space-y-3">
            {m.kitties.sort((a, b) => b.pct - a.pct).map((k) => (
              <div key={k.kitty.id}>
                <div className="flex justify-between text-[13px] mb-1.5">
                  <span className="font-semibold">{k.category?.name}</span>
                  <span className="text-ink2">
                    <Money v={k.spent} /> <span className="text-muted">/ <Money v={k.kitty.monthly_limit} /></span>
                    {k.state === "red" && <span className="t-bad font-semibold"> · {spanLabel(k.daysCost)}</span>}
                  </span>
                </div>
                <Bar pct={k.pct} state={k.state} />
              </div>
            ))}
          </div>
        </Section>

        {/* months vs plan */}
        <Section title="Each month vs your plan" action={<button className="text-[12px] text-accent font-semibold" onClick={() => onOverlay("wrap")}>Last month&apos;s wrap</button>}>
          <MonthStrip m={m} />
          <div className="grid grid-cols-2 gap-2 mt-4">
            {m.sortQueue.length > 0 && (
              <button className="card-soft p-3 text-left press" onClick={() => onGo("sort")}>
                <div className="text-[12px] text-muted">To sort</div>
                <div className="font-bold">{m.sortQueue.length} unclear spends <ArrowRight className="inline" size={14} /></div>
              </button>
            )}
            <button className={`card-soft p-3 text-left press ${paydaySoon ? "ring-1 ring-gold" : ""}`} onClick={() => onOverlay("split")}>
              <div className="text-[12px] text-muted flex items-center gap-1"><CalendarClock size={12} /> {paydaySoon ? "Payday landed" : "Payday split"}</div>
              <div className="font-bold">Save first <ArrowRight className="inline" size={14} /></div>
            </button>
          </div>
        </Section>
      </div>

      <Sheet open={!!explain} onClose={() => setExplain(null)} title={<span className="flex items-center gap-2"><Sparkles size={16} className="text-gold" /> {explain?.title}</span>}>
        {explain && <ExplainBody e={explain.e} />}
      </Sheet>
    </div>
  );
}

export function ExplainBody({ e }: { e: Explained<unknown> }) {
  const { eye } = useStore();
  const label = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
  const show = (k: string, v: unknown) => {
    if (typeof v === "number") {
      if (/pct|rate|days|months|counted|Pct/i.test(k)) return String(v);
      return eye ? "₹••••" : `₹${fmt(v)}`;
    }
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
    return String(v ?? "—");
  };
  return (
    <div className="space-y-3 pb-2">
      <div className="card-soft p-3 text-[14px]"><span className="text-muted">Formula · </span>{e.formula}</div>
      <div className="divide-y divide-line">
        {Object.entries(e.inputs).map(([k, v]) => (
          <div key={k} className="flex justify-between py-2.5 text-[14px]"><span className="text-ink2">{label(k)}</span><span className="font-semibold num">{show(k, v)}</span></div>
        ))}
      </div>
      <p className="text-[12px] text-muted">Every number in Kairos comes from one money engine. Nothing is estimated by the AI.</p>
    </div>
  );
}

export function fmtDate(isoDate: string | null) {
  if (!isoDate) return "—";
  return new Date(isoDate + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/* One timeline, each goal a marker at its arrival date; markers slide as you save or spend. */
function GoalTrack({ m, extraDays }: { m: Model; extraDays: number }) {
  const points = useMemo(() => m.goalStates.map((g) => {
    const extra = g.goal.id === m.focus?.id ? extraDays : 0;
    const p = projectGoal(g.goal, g.monthly, m.today, g.saved - g.goal.already_saved);
    const arrival = p.arrival ? addDays(p.arrival, extra) : null;
    return { g, arrival, target: g.goal.target_date };
  }), [m, extraDays]);
  const end = points.reduce((mx, p) => Math.max(mx, daysBetween(m.today, p.arrival ?? p.target), daysBetween(m.today, p.target)), 90) * 1.08;
  const pos = (date: string) => Math.max(0, Math.min(100, (daysBetween(m.today, date) / end) * 100));
  const years = Math.floor(end / 365);

  return (
    <section className="card p-4 md:p-5 rise">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-[13px] font-bold tracking-wide text-ink2 uppercase">Goal track</h3>
        <span className="text-[12px] text-muted">● arrives · ◌ your target date</span>
      </div>
      <div className="space-y-5">
        {points.map(({ g, arrival, target }) => {
          const late = arrival && arrival > target;
          return (
            <div key={g.goal.id}>
              <div className="flex justify-between text-[13px] mb-2">
                <span className="font-semibold">{g.goal.name}{g.goal.id === m.focus?.id && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-accent-soft text-accent align-middle">focus</span>}</span>
                <span className={late ? "t-warn" : "t-ok"}>{arrival ? fmtDate(arrival) : "not at this pace"}</span>
              </div>
              <div className="relative h-6">
                <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[3px] rounded-full bg-line" />
                <motion.div className="absolute top-1/2 -translate-y-1/2 h-[3px] rounded-full bg-accent/60" style={{ left: 0 }} animate={{ width: `${arrival ? pos(arrival) : 100}%` }} transition={{ duration: 0.7, ease: [0.23, 1, 0.32, 1] }} />
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-dashed border-ink2" style={{ left: `${pos(target)}%` }} />
                {arrival && (
                  <motion.div className="absolute top-1/2 w-4 h-4 -mt-2 -ml-2 rounded-full bg-gold moment" animate={{ left: `${pos(arrival)}%` }} transition={{ type: "spring", duration: 0.7, bounce: 0.15 }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[11px] text-muted mt-3"><span>Today</span>{years > 0 && <span>+{Math.round(end / 365 / 2)} yr</span>}<span>+{years > 0 ? `${(end / 365).toFixed(1)} yrs` : `${Math.round(end / 30)} months`}</span></div>
    </section>
  );
}

function MonthStrip({ m }: { m: Model }) {
  const max = Math.max(1, ...m.history.map((h) => Math.abs(h.days ?? 0)));
  return (
    <div className="flex items-end gap-2 h-[120px]">
      {m.history.map((h) => {
        const v = h.days ?? 0;
        const hgt = (Math.abs(v) / max) * 44;
        return (
          <div key={h.month} className="flex-1 flex flex-col items-center h-full">
            <div className="flex-1 w-full flex flex-col justify-end items-center">
              {v >= 0 && <motion.div className="w-full max-w-7 rounded-t-md bg-ok" initial={{ height: 0 }} animate={{ height: hgt }} transition={{ duration: 0.6 }} />}
            </div>
            <div className="h-px w-full bg-line" />
            <div className="flex-1 w-full flex flex-col items-center">
              {v < 0 && <motion.div className="w-full max-w-7 rounded-b-md bg-bad" initial={{ height: 0 }} animate={{ height: hgt }} transition={{ duration: 0.6 }} />}
            </div>
            <div className={`text-[10px] font-bold num ${v >= 0 ? "t-ok" : "t-bad"}`}>{v >= 0 ? "+" : ""}<Rolling value={v} format={(n) => `${Math.round(n)}d`} /></div>
            <div className="text-[10px] text-muted">{new Date(h.month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</div>
          </div>
        );
      })}
    </div>
  );
}
