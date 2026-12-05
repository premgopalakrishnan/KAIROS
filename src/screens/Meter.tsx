"use client";
import { useEffect, useState } from "react";
import { callFn } from "@/lib/sb";
import { sharedAsk } from "@/lib/shared-ask";
import { facts } from "./Chat";
import { AnimatePresence } from "motion/react";
import { Face, KLine, KTyping, type Tone } from "@/ui/KairosLine";
import { useGuideName } from "@/lib/guide";
import { moodFace, moodSay } from "@/lib/mood";
import { ArrowRight, RefreshCw, CalendarClock, Inbox, Lock, Repeat, Scissors, ShieldCheck, Sparkles, Target } from "lucide-react";
import { BUCKET_LABEL, BUCKETS, inr, monthOf, timeLabel } from "@/engine/budget";
import type { Transaction } from "@/engine/types";
import type { Kairos } from "@/lib/kairos";
import { futureValue } from "@/engine/goal";
import { DOSE_ASK, dailyDose, freedomClock, timeMeter, type Dose } from "@/lib/pulse";
import { useStore } from "@/lib/store";
import { Money, Pills, soft } from "@/ui/kit";
import { Donut } from "@/ui/charts";
import type { Route } from "./Shell";

const WIN = "#2E9A68", EVEN = "#D9A23A", LOSS = "#D0543F";
export const askKairos = (q: string) => { try { sessionStorage.setItem("kairos.ask", q); } catch {} window.dispatchEvent(new CustomEvent("kairos:ask", { detail: q })); };

/* Kairos says: his callouts for today, in the chat's voice. Each is a flag, a recommendation, praise or a heads-up,
   tinted to match; tap to go and act on it, or mark it done. Refreshed once a day or when new spends land. */
type Callout = { text: string; mood?: string; kind?: string; go?: string };
const KIND_LABEL: Record<string, string> = { flag: "Needs you now", recommendation: "Do this", praise: "Well done", info: "Heads-up" };
const RANK: Record<string, number> = { flag: 0, recommendation: 1, info: 2, praise: 3 };
const TONE_OF: Record<string, Tone> = { flag: "flag", recommendation: "do", info: "info", praise: "good" };
const cid = (c: Callout) => [...c.text].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7).toString(36);
export function KairosSays({ k, onGo }: { k: Kairos; onGo: (r: Route) => void }) {
  const { data, eye } = useStore();
  const name = useGuideName();
  const n = data?.transactions?.length ?? 0;
  const key = `kairos.says2.${k.today}.${n}.${k.clarify.length}.${k.alerts.length}.${eye ? 1 : 0}`;
  const doneKey = `kairos.says.done.${k.today}`;
  const [items, setItems] = useState<Callout[] | null>(() => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } });
  const [done, setDone] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(doneKey) ?? "[]"); } catch { return []; } });
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (items && !nonce) return;
    // token control: he is asked automatically at most once every 30 minutes; in between, his last callouts stand until "Ask again"
    if (!nonce) {
      try {
        const last = JSON.parse(localStorage.getItem("kairos.says.last") ?? "null") as { at: number; day: string; eye: boolean; items: Callout[] } | null;
        if (last && last.day === k.today && last.eye === eye && Date.now() - last.at < 30 * 60000 && last.items.length) { setItems(last.items); return; }
      } catch {}
    }
    let live = true;
    setItems(null);
    // shared: if the request is already running (you left Home and came back), wait for that one instead of asking again
    sharedAsk(`says:${key}:${nonce}`, () => callFn<{ items?: Callout[]; text?: string }>("chat", { mode: "tip", facts: facts(k, ""), hide_amounts: eye })
      .then((r) => (r.items?.length ? r.items : r.text ? [{ text: r.text }] : []) as Callout[]),
      (list) => { localStorage.setItem(key, JSON.stringify(list)); localStorage.setItem("kairos.says.last", JSON.stringify({ at: Date.now(), day: k.today, eye, items: list })); })
      .then((list) => { if (live) setItems(list); })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [key, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = (c: Callout) => { const next = [...done, cid(c)]; setDone(next); try { localStorage.setItem(doneKey, JSON.stringify(next)); } catch {} };
  // most urgent first: what needs you now, then moves to make, heads-ups, and praise last
  const open = (items ?? []).filter((c) => !done.includes(cid(c))).sort((a, b) => (RANK[a.kind ?? "info"] ?? 2) - (RANK[b.kind ?? "info"] ?? 2));
  const face = moodFace(open[0]?.mood);
  const [tick, setTick] = useState(0);
  useEffect(() => { if (items !== null || failed) return; const t = setInterval(() => setTick((x) => x + 1), 1800); return () => clearInterval(t); }, [items, failed]);
  const thinking = [`${name} is going through your records…`, "Checking what came in and what went out…", "Looking for what needs you today…", "Choosing his words. Mostly…"];
  return (
    <section className="card p-4 md:p-5 rise">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Face face={items === null ? (failed ? "neutral" : "thinking") : open.length ? face : "pleased"} size={40} />
          <div className="min-w-0">
            <h2 className="text-[16px] font-extrabold leading-tight">{name} says</h2>
            <p className="text-[12px] text-muted truncate">{items === null ? (failed ? "Couldn't reach him just now" : "Thinking…") : open.length ? `${open.length} thing${open.length === 1 ? "" : "s"} for today${done.length ? ` · ${items.length - open.length} done` : ""}` : "All dealt with today"}</p>
          </div>
        </div>
        <button type="button" className="chip h-8 shrink-0" onClick={() => { setDone([]); setFailed(false); try { localStorage.removeItem(doneKey); } catch {} setNonce((x) => x + 1); }}><RefreshCw size={12} /> Ask again</button>
      </div>
      <div className="kc-list mt-4">
        {items === null && !failed && <KTyping text={thinking[tick % thinking.length]} />}
        {items === null && failed && <KLine face="neutral">I couldn&apos;t be reached just now. Your numbers are all here on Home; tap <b>Ask again</b> for my take.</KLine>}
        {items?.length === 0 && <KLine face="neutral">Nothing to scold you about yet. Add a few spends and I will.</KLine>}
        {items && items.length > 0 && !open.length && <KLine face="pleased" tone="good">All dealt with. Even I have nothing to add. Rare.</KLine>}
        <AnimatePresence initial={false}>
          {open.map((c, i) => {
            const kind = c.kind ?? "info";
            return (
              <KLine key={cid(c)} i={i} face={moodFace(c.mood)} tone={TONE_OF[kind] ?? "info"} label={KIND_LABEL[kind] ?? "Heads-up"} note={moodSay(c.mood, c.text) ? `${name} ${moodSay(c.mood, c.text)}` : undefined}
                actions={<>{c.go && <button type="button" className="kc-act" onClick={() => onGo(c.go as Route)}>Open <ArrowRight size={11} className="inline -mt-px" /></button>}<button type="button" className="kc-act" aria-label="Mark done" onClick={() => finish(c)}>Done</button></>}>
                {c.text}
              </KLine>
            );
          })}
        </AnimatePresence>
      </div>
    </section>
  );
}

/* ---------- the time meter: one needle that decides how the month is going ---------- */
export function TimeMeter({ k, onGo }: { k: Kairos; onGo: (r: Route) => void }) {
  const m = timeMeter(k);
  const col = m.tone === "win" ? WIN : m.tone === "loss" ? LOSS : EVEN;
  const P = m.panels;

  return (
    <section className="card meter-card p-4 md:p-5 rise" style={{ ["--m" as string]: col }}>
      <div className="flex items-center justify-between gap-2">
        <div className="kicker">Freedom clock · {new Date(k.today).toLocaleDateString("en-IN", { month: "long" })}</div>
        {(() => { const fc = freedomClock(k, m.days); if (!fc?.now || !fc.planned) return null; const c = fc.onTime ? EVEN : fc.shiftDays > 0 ? LOSS : WIN;
          return <span className="pill" style={{ background: `color-mix(in oklab, ${c} 16%, transparent)`, color: c }}>{fc.onTime ? "On time" : fc.shiftDays > 0 ? "Behind the agreed date" : "Ahead of the agreed date"}</span>; })()}
      </div>
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-[minmax(0,0.82fr)_minmax(440px,1.35fr)_minmax(0,0.82fr)] items-stretch mt-2">
        <Panel title="Saved and earned" color={WIN} rows={[
          { label: "Saved this month", v: P.saved, sub: P.savingsPlan ? `of ${inr(P.savingsPlan)} planned · ${timeLabel(k.days(P.saved))} of life bought back` : `${timeLabel(k.days(P.saved))} of life bought back`, pct: P.savingsPlan ? P.saved / P.savingsPlan : null },
          { label: "Income received", v: P.incomeIn, sub: `of ${inr(P.incomeExp)} expected this month`, pct: P.incomeExp ? P.incomeIn / P.incomeExp : null },
          { label: "Saved in all", v: P.banked, sub: `equals ${timeLabel(k.banked.days.value)} of your earning after bills · grows to ${inr(Math.round(futureValue(P.banked, 0, 60, k.growth)))} in 5 years at ${Math.round(k.growth * 1000) / 10}%`, pct: null },
        ]} onClick={() => onGo("plan")} />
        <div className="order-first lg:order-none flex"><FreedomClockView k={k} meterDays={m.days} onGo={onGo} /></div>
        <Panel title="Spent" color={LOSS} rows={[
          { label: "Daily living", v: P.living, sub: P.livingTarget ? `${P.living > P.livingShare ? inr(P.living - P.livingShare) + " over" : inr(P.livingShare - P.living) + " under"} today's even share · ${timeLabel(k.days(P.living))} of work` : "", pct: P.livingTarget ? P.living / P.livingTarget : null, bad: P.living > P.livingShare },
          { label: "Bills and EMIs paid", v: P.fixedPaid, sub: `of ${inr(P.fixedTarget)} fixed this month`, pct: P.fixedTarget ? P.fixedPaid / P.fixedTarget : null },
          { label: "Planned extras", v: P.planned, sub: P.plannedTarget ? `of ${inr(P.plannedTarget)} set aside this month` : "Nothing planned this month", pct: P.plannedTarget ? P.planned / P.plannedTarget : null, bad: P.planned > P.plannedTarget },
        ]} onClick={() => onGo("spend")} />
      </div>
    </section>
  );
}

/* the freedom clock: flip-board date of the day work becomes optional, and the runway from today to it */
function FreedomClockView({ k, meterDays, onGo }: { k: Kairos; meterDays: number; onGo: (r: Route) => void }) {
  const fc = freedomClock(k, meterDays);
  if (!fc) return (
    <div className="text-center py-6">
      <div className="text-[15px] font-extrabold">Set your freedom number</div>
      <p className="text-[12.5px] text-muted mt-1">Kairos then counts down to the day work becomes optional.</p>
      <button className="btn btn-primary h-10 mt-3" onClick={() => onGo("configure")}>Set it</button>
    </div>
  );
  const d = fc.now;
  if (!d) return <div className="text-center py-6 text-[13px] text-muted">Nothing is being saved yet, so there is no freedom day to count down to.</div>;
  const two = (n: number) => String(n).padStart(2, "0");
  const later = fc.shiftDays > 0, sooner = fc.shiftDays < 0;
  const span = (x: string) => x;
  // runway: today → the later of plan and now; plan tick and "now" marker on one time axis
  const t0 = new Date(k.today + "T00:00:00").getTime();
  const start = fc.start ? Math.min(new Date(fc.start + "T00:00:00").getTime(), t0) : t0;
  const end = Math.max(d.getTime(), fc.planned?.getTime() ?? 0);
  const pos = (t: number) => 6 + ((t - start) / Math.max(1, end - start)) * 88;
  const shift = Math.abs(fc.shiftDays);
  const yrs = Math.floor(shift / 365.25), mos = Math.round((shift - yrs * 365.25) / 30.44);
  const shiftLabel = shift < 45 ? `${shift} days` : [yrs ? `${yrs} yr${yrs > 1 ? "s" : ""}` : "", mos ? `${mos} month${mos > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
  const dLabel = (x: Date) => x.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const tx = 12 + 276 * Math.max(0.02, fc.progress);
  const px = fc.planned ? pos(fc.planned.getTime()) * 3 : 0;
  // the clock column runs the full height of the two panels beside it: title at the top, the sentence at the bottom
  return (
    <div className="text-center flex-1 flex flex-col justify-between gap-2">
      <div>
      <div className="text-[10.5px] font-extrabold tracking-[.12em] uppercase text-muted">At today&apos;s pace, free on</div>
      <div className="flex justify-center gap-2 mt-1.5" aria-label={`Freedom day ${d.toDateString()}`}>
        {[[two(d.getDate()), "day"], [two(d.getMonth() + 1), "month"], [String(d.getFullYear()), "year"]].map(([v, l]) => (
          <div key={l} className="flip flip-big" style={{ minWidth: l === "year" ? 136 : 92 }}>
            <div key={v} className="flip-v num">{span(v)}</div>
            <div className="flip-l">{l}</div>
          </div>
        ))}
      </div>
      </div>
      <svg viewBox="0 0 300 62" className="w-full max-w-[460px] mx-auto block overflow-visible" aria-hidden>
        <line x1="12" y1="26" x2="288" y2="26" stroke="color-mix(in oklab, var(--ink) 12%, transparent)" strokeWidth="7" strokeLinecap="round" />
        <line x1="12" y1="26" x2={tx} y2="26" stroke={WIN} strokeWidth="7" strokeLinecap="round" className="runway-fill" />
        {/* today: a green dot that breathes, where the saving so far has reached */}
        <circle cx={tx} cy="26" r="6.5" fill={WIN} className="runway-dot" />
        {/* the agreed date: a ring, so it reads as a target rather than where you are */}
        {fc.planned && <g><circle cx={px} cy="26" r="7" fill="#fff" stroke="#8B456F" strokeWidth="3" className="runway-dot" style={{ animationDelay: ".8s" }} /><text x={px} y="10" textAnchor="middle" fontSize="10" fontWeight="700" fill="#8B456F">plan · {fc.planned.getFullYear()}</text></g>}
        <circle cx={pos(d.getTime()) * 3} cy="26" r="8" fill={later ? LOSS : sooner ? WIN : EVEN} className="runway-dot" style={{ animationDelay: "1.6s" }} />
        <text x="12" y="52" fontSize="10" fontWeight="700" fill="var(--muted)">today · {Math.round(fc.progress * 100)}%</text>
        <text x="288" y="52" textAnchor="end" fontSize="10" fontWeight="700" fill="var(--muted)">freedom · {d.getFullYear()}</text>
      </svg>
      <div>
      <div className="flex justify-center">
        {!fc.planned ? <span className="pill p-mute">No date agreed yet</span>
          : shift < 1 ? <span className="pill" style={{ background: "color-mix(in oklab, #D9A23A 16%, transparent)", color: "#9A6A12" }}>Right on plan</span>
          : <span className="pill" style={{ background: `color-mix(in oklab, ${later ? LOSS : WIN} 14%, transparent)`, color: later ? LOSS : WIN }}>{later ? "▲" : "▼"} {shiftLabel} {later ? "later" : "sooner"} than plan</span>}
      </div>
      {/* what the pill means, in one plain sentence */}
      {fc.planned && <p className="text-[12.5px] text-ink2 mt-2 max-w-[440px] mx-auto leading-snug">
        {shift < 1 ? <>At today&apos;s pace you reach freedom on the date you agreed, <b>{dLabel(fc.planned)}</b>.</>
          : later ? <>You agreed on <b>{dLabel(fc.planned)}</b>. At today&apos;s pace you get there on <b>{dLabel(d)}</b>, {shiftLabel} late. Save more each month to pull it back.</>
          : <>You agreed on <b>{dLabel(fc.planned)}</b>. At today&apos;s pace you get there on <b>{dLabel(d)}</b>, {shiftLabel} early. Keep it up.</>}
      </p>}
      </div>
    </div>
  );
}

function Panel({ title, color, rows, onClick }: { title: string; color: string; rows: { label: string; v: number; sub: string; pct: number | null; bad?: boolean }[]; onClick: () => void }) {
  return (
    <button onClick={onClick} className="driver w-full text-left rounded-2xl p-3.5 border self-stretch flex flex-col justify-between gap-3" style={{ borderColor: `color-mix(in oklab, ${color} 26%, transparent)`, background: `color-mix(in oklab, ${color} 6%, var(--glass))` }}>
      <div className="kicker" style={{ color }}>{title}</div>
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex items-baseline justify-between gap-2"><span className="text-[12.5px] font-semibold text-ink2">{r.label}</span><span className="text-[16px] font-extrabold"><Money v={r.v} roll /></span></div>
          {r.pct !== null && <div className="h-1.5 rounded-full mt-1.5 overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 8%, transparent)" }}><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.pct * 100)}%`, background: r.bad ? LOSS : color, transition: "width .6s var(--ease-out)" }} /></div>}
          {r.sub && <div className="text-[11px] text-muted mt-1 leading-snug">{r.sub}</div>}
        </div>
      ))}
    </button>
  );
}

/* ---------- today's dose ---------- */
const ICON = { shield: ShieldCheck, cut: Scissors, repeat: Repeat, target: Target, inbox: Inbox, lock: Lock, calendar: CalendarClock } as const;

export function DailyDose({ k, onGo }: { k: Kairos; onGo: (r: Route) => void }) {
  const guide = useGuideName();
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
      <button className="btn btn-primary mt-3 w-full justify-center" onClick={() => askKairos(DOSE_ASK)}><Sparkles size={15} /> Ask {guide} for a plan</button>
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
// soft pastels, the Online shopping palette: one hue per slice, and every slice named in the legend beside it
const PALETTE = ["#F2B3B9", "#B7AEEA", "#F3D58C", "#9FD9BC", "#A9C4E8", "#F2B8A8", "#DCD3DB"];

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
    ? BUCKETS.filter((b) => b !== "savings").map((b) => ({ label: BUCKET_LABEL[b], value: sum(mtx.filter((t) => k.bucketOf(t) === b)), color: `var(--c-${b})` }))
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
          </div>
        </div>
      )}
    </section>
  );
}

