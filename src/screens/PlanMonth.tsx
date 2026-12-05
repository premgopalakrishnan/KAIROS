"use client";
/* Plan › This month and Plan › Next month.
   Kairos reads the month first (in his own words, from engine numbers), then the page lays the same numbers out:
   money in, money out and what is kept; what is still to move; each line against its usual pace; and where to keep more. */
import { sharedAsk } from "@/lib/shared-ask";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Equal, Minus, RefreshCw, Scissors, Sparkles } from "lucide-react";
import { inr, monthLabel, monthName, timeLabel } from "@/engine/budget";
import { lastMonths } from "@/engine/insights";
import { useKairos, ordinal, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { callFn } from "@/lib/sb";
import { moodFace, moodSay } from "@/lib/mood";
import { monthRead, nextRead, reviewFacts, type Basis, type Lever, type LineRead, type MonthRead, type NextRead } from "@/lib/insight";
import { Field, FilterBar, Money, Pills, pf } from "@/ui/kit";
import { Bold, KLine, KTyping, type Tone } from "@/ui/KairosLine";
import { useGuideName } from "@/lib/guide";
import { askKairos } from "./Meter";

const mon3 = (m: string) => monthLabel(m + "-01").split(" ")[0].slice(0, 3);
const longMonth = (iso: string) => new Date(iso.slice(0, 7) + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
const dShort = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/* ================= Kairos' read ================= */
type Point = { title: string; text: string; kind: string };
type Review = { verdict: string; mood?: string; points: Point[]; ask: string[]; stamp?: number };
const KIND: Record<string, [string, Tone]> = { slice: ["Slice this", "flag"], watch: ["Keep an eye", "do"], do: ["Do this week", "info"], good: ["Going well", "good"] };

function KairosReview({ view, cacheKey, stamp, facts, fallback, title }: { view: "month" | "next"; cacheKey: string; stamp: number; facts: () => unknown; fallback: Review; title: string }) {
  const { eye, data } = useStore();
  const name = useGuideName();
  // a saved read belongs to one household set-up: a new name or a fresh start never shows the old one
  const hhTag = `${(data?.hh as { name?: string } | undefined)?.name ?? ""}|${data?.profile.tracking_since ?? ""}`.replace(/\s+/g, "_");
  const key = `kairos.review.${cacheKey}.${eye ? 1 : 0}.${hhTag}`;
  // mounted afresh whenever the cache key changes (the parent keys it), so the saved read is picked up in the initialiser
  const [rev, setRev] = useState<Review | null | "fail">(() => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } });
  const [tick, setTick] = useState(0);
  const waitingNow = rev === null;
  useEffect(() => {
    if (!waitingNow) return;
    let live = true;
    // shared: coming back to the page while he is still reading waits for the same answer, and it is saved even if you left
    sharedAsk(`review:${key}`, () => callFn<Review>("chat", { mode: "review", read: facts(), hide_amounts: eye }).then((r) => {
      if (!r?.verdict) throw new Error("empty");
      return { verdict: r.verdict, mood: r.mood, points: r.points ?? [], ask: r.ask ?? [], stamp } as Review;
    }), (clean) => localStorage.setItem(key, JSON.stringify(clean)))
      .then((clean) => { if (live) setRev(clean); })
      .catch(() => live && setRev("fail"));
    return () => { live = false; };
  }, [waitingNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const again = () => { try { localStorage.removeItem(key); } catch {} setRev(null); };
  useEffect(() => { if (rev !== null) return; const t = setInterval(() => setTick((x) => x + 1), 1700); return () => clearInterval(t); }, [rev]);
  const waiting = view === "month"
    ? [`${name} is going through your month, line by line…`, "Checking what has come in and what has gone out…", "Comparing each line with your last three months…", "Working out where the month will end…", "Choosing his words. Mostly…"]
    : [`${name} is laying out next month…`, "Adding up what is already committed…", "Checking which lines have been creeping up…", "Working out what you can keep…", "Choosing his words. Mostly…"];
  const shown = rev === "fail" ? fallback : rev;
  return (
    <section className="card p-4 md:p-5 rise">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-extrabold">{title.replace(/^Kairos/, name)}</h2>
        <button type="button" className="chip h-8 whitespace-nowrap shrink-0" disabled={rev === null} onClick={again}><RefreshCw size={12} /> Read it again</button>
      </div>
      <div className="kc-list mt-4">
        {rev === null && <KTyping text={waiting[tick % waiting.length]} />}
        {shown && <>
          <KLine face={rev === "fail" ? "neutral" : moodFace(shown.mood)} label={rev === "fail" ? "The numbers, straight" : `${name} ${moodSay(shown.mood, shown.verdict) ?? "has gone through it"}`}>
            <Bold text={shown.verdict} />
            {rev === "fail" && <div className="text-[12px] text-muted mt-1.5">I couldn&apos;t be reached for my own words just now. <button className="underline font-semibold t-acc" onClick={again}>Ask again</button></div>}
          </KLine>
          {rev !== "fail" && rev && rev.stamp !== undefined && rev.stamp !== stamp && <div className="text-[12px] text-muted ml-[42px]">Your records have changed since {name} read this. <button className="underline font-semibold t-acc" onClick={again}>Read it again</button></div>}
          {/* each point is its own full-width message from him, in the pastel of what to do about it */}
          {(["slice", "watch", "do", "good"] as const).flatMap((kind) => shown.points.filter((p) => (KIND[p.kind] ? p.kind : "do") === kind)).map((p, i) => {
            const kind = (KIND[p.kind] ? p.kind : "do") as keyof typeof POINT_FACE; const [label, tone] = KIND[kind];
            return <KLine key={p.title + i} i={i + 1} face={POINT_FACE[kind]} tone={tone} label={label}><b className="block font-[650] text-ink mb-0.5">{p.title}</b><Bold text={p.text} /></KLine>;
          })}
          {shown.ask.length > 0 && <div className="flex flex-wrap gap-1.5 pt-1 ml-[42px] max-sm:ml-0">
            <span className="text-[12px] text-muted self-center mr-1">Ask him next:</span>
            {shown.ask.map((q, i) => <button key={q} type="button" className="chip ask-chip h-auto min-h-8 py-1.5 text-left text-[12.5px]" style={{ animationDelay: `${i * 0.5}s` }} onClick={() => askKairos(q)}><Sparkles size={12} className="shrink-0" /> {q}</button>)}
          </div>}
        </>}
      </div>
    </section>
  );
}

const POINT_FACE = { slice: "skeptical", watch: "thinking", do: "neutral", good: "pleased" } as const;

/* next month's outgoings: each kind folded into one line with its total; open it to see and untick its lines */
type GRow = { id: string; name: string; note: string; amount: number };
function GoingOut({ name, groups, invoices, off, flip, total, assumptions }: { name: string; groups: { key: string; title: string; rows: GRow[] }[]; invoices: GRow[]; off: Set<string>; flip: (id: string) => void; total: number; assumptions: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const sum = (rows: GRow[]) => rows.filter((r) => !off.has(r.id)).reduce((s, r) => s + r.amount, 0);
  const all = [...groups, ...(invoices.length ? [{ key: "invoices", title: "Invoices found in your mailbox", rows: invoices }] : [])];
  return (
    <section className="card p-4 md:p-5 flex flex-col min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0"><span className="mt-0.5 w-8 h-8 shrink-0 rounded-full grid place-items-center card-soft t-acc"><ArrowUpRight size={16} /></span><div className="min-w-0"><h2 className="text-[16px] font-extrabold leading-tight">Going out in {name}</h2><p className="text-[12.5px] text-muted">Open a line to see what is in it. Untick anything that won&apos;t happen; the figures above follow.</p></div></div>
        <div className="text-right shrink-0"><div className="text-[20px] font-extrabold num leading-tight"><Money v={total} /></div><div className="text-[11px] text-muted">expected to be spent</div></div>
      </div>
      <div className="mt-3 space-y-2">
        {all.map((g) => { const isOpen = open === g.key; const on = g.rows.filter((r) => !off.has(r.id)).length; return (
          <div key={g.key} className={`go-group ${g.key === "savings" ? "go-save" : ""}`}>
            <button type="button" aria-expanded={isOpen} className="go-head" onClick={() => setOpen(isOpen ? null : g.key)}>
              <span className="w-2.5 h-2.5 rounded-[4px] shrink-0" style={{ background: g.key === "invoices" ? "#E8BE5A" : `var(--c-${g.key})` }} />
              <span className="flex-1 min-w-0 text-left"><span className="font-bold text-[14px] block truncate">{g.title}</span><span className="text-[11.5px] text-muted">{on} of {g.rows.length} line{g.rows.length === 1 ? "" : "s"} counted{g.key === "savings" ? " · not in the total" : ""}</span></span>
              <b className={`num text-[15px] ${g.key === "savings" ? "t-ok" : ""}`}><Money v={sum(g.rows)} /></b>
              <ChevronDown size={16} className="shrink-0 transition-transform duration-200" style={{ transform: isOpen ? "rotate(180deg)" : "none" }} />
            </button>
            <AnimatePresence initial={false}>
              {isOpen && <motion.div key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden">
                <div className="px-1 pb-1">
                  {g.rows.map((r) => (
                    <label key={r.id} className={`grid grid-cols-[22px_1fr_auto] items-center gap-3 px-2 py-2 border-t border-[color:var(--glass-edge)] cursor-pointer transition-opacity ${off.has(r.id) ? "opacity-45" : ""}`}>
                      {g.key === "invoices" ? <span /> : <input type="checkbox" className="w-4 h-4 accent-[#6E3A66]" checked={!off.has(r.id)} onChange={() => flip(r.id)} />}
                      <div className="min-w-0"><div className="font-semibold text-[13.5px] truncate">{r.name}</div><div className="text-[12px] text-muted truncate">{r.note}</div></div>
                      <span className="num font-bold text-[13.5px]"><Money v={r.amount} /></span>
                    </label>
                  ))}
                </div>
              </motion.div>}
            </AnimatePresence>
          </div>
        ); })}
      </div>
      <details className="mt-3 text-[12.5px] text-ink2">
        <summary className="cursor-pointer font-bold text-ink">The assumptions behind this</summary>
        {assumptions}
      </details>
    </section>
  );
}

/* ================= shared pieces ================= */
function Op({ kind }: { kind: "minus" | "equals" }) {
  return <div className="eq-op" aria-hidden>{kind === "minus" ? <Minus size={16} strokeWidth={3} /> : <Equal size={16} strokeWidth={3} />}</div>;
}
function FlowTile({ tint, kicker, value, sub, bar, rows, big = false, tone }: { tint: string; kicker: string; value: number; sub?: React.ReactNode; bar?: { pct: number; label: string; color: string }; rows?: [string, React.ReactNode][]; big?: boolean; tone?: "ok" | "bad" }) {
  return (
    <div className={`tile ${tint} eq-tile`}>
      <div className="kicker">{kicker}</div>
      <div className={`${big ? "text-[30px]" : "text-[26px]"} font-extrabold leading-tight mt-0.5 ${tone === "bad" ? "t-bad" : tone === "ok" ? "t-ok" : ""}`}><Money v={value} roll /></div>
      {sub && <div className="text-[12px] text-ink2 mt-0.5">{sub}</div>}
      {bar && <div className="mt-2.5">
        <div className="h-2 rounded-full overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 10%, transparent)" }}><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, bar.pct * 100))}%`, background: bar.color, transition: "width .6s var(--ease-out)" }} /></div>
        <div className="text-[11.5px] text-muted mt-1">{bar.label}</div>
      </div>}
      {rows && <div className="mt-2.5 space-y-1 text-[12.5px]">{rows.map(([l, v]) => <div key={l} className="flex justify-between gap-2"><span className="text-muted">{l}</span><b className="num">{v}</b></div>)}</div>}
    </div>
  );
}

type Dated = { key: string; date: string | null; label: string; note: string; amount: number; tag?: [string, string]; last?: number; done?: boolean };
/** dated rows by date, then undated bills, then everyday spending, then what goes to savings */
const byDate = (a: Dated, b: Dated) => (a.last ?? 0) - (b.last ?? 0) || (a.date ?? "9999").localeCompare(b.date ?? "9999");
function DatedList({ title, sub, icon, rows, total, totalLabel, sign = "", tone, empty, today }: { title: string; sub: string; icon: React.ReactNode; rows: Dated[]; total: number; totalLabel: string; sign?: string; tone?: string; empty: string; today?: string }) {
  const days = (iso: string) => (today ? Math.round((new Date(iso + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime()) / 864e5) : null);
  return (
    <section className="card p-4 md:p-5 flex flex-col min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0"><span className="mt-0.5 w-8 h-8 shrink-0 rounded-full grid place-items-center card-soft t-acc">{icon}</span><div className="min-w-0"><h2 className="text-[16px] font-extrabold leading-tight">{title}</h2><p className="text-[12.5px] text-muted">{sub}</p></div></div>
        <div className="text-right shrink-0"><div className={`text-[20px] font-extrabold num leading-tight ${tone ?? ""}`}>{sign}<Money v={total} /></div><div className="text-[11px] text-muted">{totalLabel}</div></div>
      </div>
      <div className="mt-2 flex-1 overflow-y-auto scroll-soft max-h-[400px] pr-1 divide-y divide-[color:var(--glass-edge)]">
        {rows.map((x) => { const d = x.date ? days(x.date) : null; return (
          <div key={x.key} className={`dl-row ${x.done ? "opacity-60" : ""}`}>
            <div className="dl-date">{x.date ? <><div className="text-[13.5px] font-bold leading-tight">{dShort(x.date)}</div>{x.done ? <span className="pill p-ok">in</span> : d !== null && <span className={`pill ${d <= 3 ? "p-bad" : "p-mute"}`}>{d <= 0 ? "today" : `in ${d} d`}</span>}</> : <span className="text-[12.5px] font-semibold text-muted">any day</span>}</div>
            <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{x.label}</div><div className="text-[12px] text-muted truncate">{x.note}</div></div>
            <div className="dl-tag">{x.tag && <span className={`pill ${x.tag[1]}`}>{x.tag[0]}</span>}</div>
            <b className={`dl-amt num ${x.last === 2 ? "t-ok" : tone ?? ""}`}>{sign}<Money v={x.amount} /></b>
          </div>
        ); })}
        {!rows.length && <p className="text-[13.5px] text-ink2 py-6 text-center">{empty}</p>}
      </div>
    </section>
  );
}

/* where the income goes: one bar, each part named, hover for the figure */
/** what the split means, in one line: saving, short of plan, eating into savings, or borrowing */
export function keepVerdict(keep: number, plan: number, banked: number, future: boolean): { text: string; tone: "ok" | "warn" | "bad" } {
  const will = future ? "would" : "will";
  if (keep >= plan && keep > 0) return { tone: "ok", text: `This looks like saving: you ${will} keep ${inr(keep)}${plan > 0 ? `, ${inr(keep - plan)} more than planned` : ""}.` };
  if (keep > 0) return { tone: "warn", text: `You ${will} save, but ${inr(plan - keep)} short of your ${inr(plan)} plan. Trim daily living to close it.` };
  if (keep === 0) return { tone: "warn", text: `Nothing ${will} be left to save. Every rupee in goes straight back out.` };
  const short = -keep;
  if (short <= banked * 0.25) return { tone: "bad", text: `You ${will} run ${inr(short)} short and have to eat into your savings to cover it.` };
  return { tone: "bad", text: `You ${will} run ${inr(short)} short, more than your savings can comfortably cover. You might have to borrow.` };
}

function IncomeBar({ parts, total, title, note, verdict }: { parts: { key: string; label: string; v: number }[]; total: number; title: string; note: string; verdict?: { text: string; tone: "ok" | "warn" | "bad" } }) {
  const { eye } = useStore();
  const [hv, setHv] = useState<string | null>(null);
  const tot = Math.max(1, total, parts.reduce((s, p) => s + Math.max(0, p.v), 0));
  return (
    <section className="card p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-[16px] font-extrabold">{title}</h2><span className="text-[12.5px] text-muted">{note}</span></div>
      <div className="relative mt-3" onMouseLeave={() => setHv(null)}>
        <div className="flex h-10 rounded-xl overflow-hidden">
          {parts.map((p) => p.v > 0 && (
            <div key={p.key} onMouseEnter={() => setHv(p.key)} className="h-full flex items-center px-2 text-[11.5px] font-bold overflow-hidden whitespace-nowrap cursor-default" style={{ color: "var(--c-ink)", width: `${(p.v / tot) * 100}%`, background: `var(--c-${p.key})`, opacity: hv && hv !== p.key ? 0.55 : 1, transition: "width .6s var(--ease-out), opacity .2s" }}>
              {(p.v / tot) > 0.1 ? `${p.label} ${Math.round((p.v / tot) * 100)}%` : ""}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2.5 text-[12.5px]">
          {parts.filter((p) => p.v > 0).map((p) => <span key={p.key} className={`flex items-center gap-1.5 ${hv === p.key ? "font-bold" : ""}`}><span className="w-2.5 h-2.5 rounded-[4px]" style={{ background: `var(--c-${p.key})` }} />{p.label} <b className="num">{eye ? "₹••••" : inr(p.v)}</b> <span className="text-muted">{Math.round((Math.max(0, p.v) / tot) * 100)}%</span></span>)}
        </div>
      </div>
      {verdict && !eye && <div className="flex justify-center mt-3.5"><motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }} className={`verdict-pill v-${verdict.tone}`}>{verdict.text}</motion.span></div>}
    </section>
  );
}

function Levers({ levers, title, sub }: { levers: Lever[]; title: string; sub: string }) {
  const guide = useGuideName();
  if (!levers.length) return null;
  return (
    <section className="card p-4 md:p-5">
      <h2 className="text-[16px] font-extrabold flex items-center gap-2"><Scissors size={16} className="t-acc" /> {title}</h2>
      <p className="text-[12.5px] text-muted">{sub}</p>
      <div className="grid gap-2.5 mt-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))" }}>
        {levers.map((l) => (
          <div key={l.id} className="lever">
            <div className="font-bold text-[14px] leading-snug">{l.title}</div>
            <div className="text-[12.5px] text-ink2 mt-1 flex-1">{l.detail}</div>
            <div className="mt-2.5 flex items-baseline gap-1.5"><b className="text-[20px] font-extrabold num"><Money v={l.monthly} /></b><span className="text-[12px] text-muted">{l.oneOff ? "this month" : "a month"}</span></div>
            <div className="text-[12.5px] font-bold t-ok">{l.oneOff ? `${timeLabel(l.days)} of work kept` : l.days >= 1 ? `freedom day ${timeLabel(l.days)} sooner` : `${inr(l.monthly * 12)} a year`}</div>
            <button type="button" className="chip h-8 mt-2.5 self-start" onClick={() => askKairos(l.ask)}><Sparkles size={12} /> Ask {guide} how</button>
          </div>
        ))}
      </div>
    </section>
  );
}

const STATE: Record<LineRead["state"], [string, string]> = { over: ["Over target", "p-bad"], hot: ["Running hot", "p-warn"], ok: ["On pace", "p-ok"], quiet: ["Quiet so far", "p-mute"] };

/* each everyday line: where it is, where it usually is by today, and where it is heading */
function LineBoard({ lines, today }: { lines: LineRead[]; today: string }) {
  const { eye } = useStore();
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  const [hv, setHv] = useState<string | null>(null);
  const months = lastMonths(today, 6);
  return (
    <section className="card p-4 md:p-5">
      <h2 className="text-[16px] font-extrabold">Line by line</h2>
      <p className="text-[12.5px] text-muted">The bar is what you have spent against the target. The tick is where you usually are by today. &ldquo;Heading for&rdquo; adds your usual spend for the days left.<span className="hidden md:inline"> Hover a line for its history.</span></p>
      <div className="mt-2 divide-y divide-[color:var(--glass-edge)]" onMouseLeave={() => setHv(null)}>
        {lines.map((l) => {
          const scale = Math.max(l.target, l.headingFor, l.spent, 1);
          const [label, cls] = STATE[l.state];
          return (
            <div key={l.id} className="relative py-3 grid gap-x-4 gap-y-1.5 md:grid-cols-[minmax(150px,1.1fr)_2fr_minmax(250px,1.2fr)] items-center" onMouseEnter={() => setHv(l.id)}>
              <div className="flex items-center justify-between md:block gap-2 min-w-0"><div className="font-bold text-[14px] truncate">{l.name}</div><span className={`pill ${cls} md:mt-1`}>{label}</span></div>
              <div>
                <div className="relative h-3 rounded-full" style={{ background: "color-mix(in oklab, var(--ink) 9%, transparent)" }}>
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (l.headingFor / scale) * 100)}%`, background: `repeating-linear-gradient(135deg, color-mix(in oklab, ${l.headingFor > l.target ? "var(--bad)" : "var(--t-living)"} 30%, transparent) 0 5px, transparent 5px 9px)` }} />
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (l.spent / scale) * 100)}%`, background: l.state === "over" ? "var(--bad)" : l.state === "hot" ? "var(--warn)" : "var(--t-living)", transition: "width .6s var(--ease-out)" }} />
                  {l.target > 0 && <div className="absolute -top-1 -bottom-1 w-[2px] rounded" title="target" style={{ left: `${Math.min(100, (l.target / scale) * 100)}%`, background: "var(--ink)" }} />}
                  <div className="absolute -top-1.5 w-0 h-0" title="usual by today" style={{ left: `calc(${Math.min(100, (l.usualByNow / scale) * 100)}% - 5px)`, borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: "7px solid var(--accent)" }} />
                </div>
                <div className="flex justify-between text-[11.5px] text-muted mt-1.5"><span><b className="text-ink num">{money(l.spent)}</b> spent</span><span>target <b className="text-ink2 num">{money(l.target)}</b></span></div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[12px]">
                <div><div className="text-muted">Usual by today</div><b className="num text-[13.5px]">{money(l.usualByNow)}</b></div>
                <div><div className="text-muted">Heading for</div><b className={`num text-[13.5px] ${l.headingFor > l.target * 1.02 ? "t-bad" : ""}`}>{money(l.headingFor)}</b></div>
                <div><div className="text-muted">3-month average</div><b className="num text-[13.5px]">{l.avg3 === null ? "—" : money(l.avg3)}</b></div>
              </div>
              {hv === l.id && (
                <div className="tip absolute z-30 right-2 top-full -mt-1 px-3 py-2.5 text-[12px] w-[250px] pointer-events-none hidden md:block">
                  <div className="font-extrabold text-[13px]">{l.name}</div>
                  <div className="grid grid-cols-6 gap-1 mt-1.5 items-end h-[46px]">
                    {l.months.map((v, i) => <div key={i} className="rounded-t-[4px]" style={{ height: `${Math.max(4, (v / Math.max(1, ...l.months, l.target)) * 100)}%`, background: i === 5 ? "color-mix(in oklab, var(--t-living) 45%, transparent)" : v > l.target ? "var(--bad)" : "var(--t-living)" }} />)}
                  </div>
                  <div className="grid grid-cols-6 gap-1 text-[10px] text-muted text-center mt-0.5">{months.map((m) => <span key={m}>{mon3(m)}</span>)}</div>
                  <div className="flex justify-between mt-1.5"><span className="text-muted">last month</span><b className="num">{l.last === null ? "—" : money(l.last)}</b></div>
                  <div className="flex justify-between"><span className="text-muted">against target at month end</span><b className={`num ${l.headingFor > l.target ? "t-bad" : "t-ok"}`}>{l.headingFor > l.target ? `${money(l.headingFor - l.target)} over` : `${money(l.target - l.headingFor)} under`}</b></div>
                  {l.topMerchant && <div className="flex justify-between"><span className="text-muted truncate pr-2">biggest: {l.topMerchant.name}</span><b className="num">{money(l.topMerchant.amount)}</b></div>}
                </div>
              )}
            </div>
          );
        })}
        {!lines.length && <p className="text-[13px] text-muted py-3">Add Daily living lines in Configure and they show here.</p>}
      </div>
    </section>
  );
}

/* ================= This month ================= */
function monthFallback(k: Kairos, m: MonthRead): Review {
  const name = longMonth(k.today);
  const worst = m.lines.filter((l) => l.state === "over" || l.state === "hot")[0];
  const points: Point[] = [];
  if (m.income.toCome > 0) points.push({ kind: "watch", title: "Income still to arrive", text: `${inr(m.income.toCome)} of this month's ${inr(m.income.expected)} has not landed yet.` });
  if (worst) points.push({ kind: "slice", title: `${worst.name} is ${worst.state === "over" ? "over target" : "running hot"}`, text: `${inr(worst.spent)} spent against a usual ${inr(worst.usualByNow)} by today. It is heading for ${inr(worst.headingFor)} against a target of ${inr(worst.target)}.` });
  for (const l of m.levers.slice(0, 2)) points.push({ kind: "do", title: l.title, text: `${l.detail} Worth ${inr(l.monthly)} ${l.oneOff ? "this month" : "a month"}${!l.oneOff && l.days >= 1 ? `, and freedom arrives ${timeLabel(l.days)} sooner` : ""}.` });
  if (!worst) points.push({ kind: "good", title: "Every line is on pace", text: "No everyday line is ahead of where it usually is by today." });
  return { verdict: `Day ${m.day} of ${m.dim}. ${inr(m.income.received)} of ${inr(m.income.expected)} is in and ${inr(m.out.soFar)} has gone out. At your usual pace ${name} ends with ${inr(Math.max(0, m.keep.end))} kept, ${m.keep.gap >= 0 ? `${inr(m.keep.gap)} more than` : `${inr(-m.keep.gap)} short of`} the ${inr(m.keep.plan)} you planned to save.`, points, ask: ["Where can I cut this month without feeling it?", "Which line worries you the most?"] };
}

export function MonthView() {
  const k = useKairos()!;
  const { data, eye } = useStore();
  const m = useMemo(() => monthRead(k), [k]);
  const name = longMonth(k.today);
  const invoices = (data?.upcoming ?? []).filter((u) => u.status === "open" && u.direction !== "in");
  // money someone still owes you: the rest of a part payment, waiting to come in
  const owed: Dated[] = (data?.upcoming ?? []).filter((u) => u.status === "open" && u.direction === "in" && u.amount - (u.received ?? 0) > 0).map((u) => ({ key: u.id, date: u.due_date, label: u.counterparty ? `${u.counterparty}, still owed` : u.title, note: u.received ? `${inr(u.received)} received so far · not counted until it lands` : "the rest of a part payment · not counted until it lands", amount: u.amount - (u.received ?? 0), tag: ["Owed", "p-warn"] as [string, string] }));
  const endOfMonth = k.today.slice(0, 8) + String(m.dim).padStart(2, "0");
  const onDay = (d: number | null | undefined) => (d ? k.today.slice(0, 8) + String(Math.min(d, m.dim)).padStart(2, "0") : null);
  const out: Dated[] = [
    ...k.status.lines.filter((l) => (l.bucket === "fixed" || l.bucket === "savings") && l.spent < l.target * 0.99).map((l) => { const due = onDay(l.cat.due_day); const late = !!due && due < k.today; return { key: l.cat.id, date: due ? (late ? k.today : due) : null, label: l.cat.name, note: late ? `was due on the ${ordinal(l.cat.due_day!)}, not paid yet` : l.bucket === "savings" ? "your saving for the month" : l.cat.due_day ? "fixed commitment" : "fixed commitment · add its due day in Configure", amount: l.target - l.spent, last: l.bucket === "savings" ? 2 : 0, tag: (l.bucket === "savings" ? ["Saving", "p-ok"] : ["Bill", "p-acc"]) as [string, string] }; }),
    ...invoices.filter((u) => !u.due_date || u.due_date <= endOfMonth).map((u) => ({ key: u.id, date: u.due_date && u.due_date > k.today ? u.due_date : k.today, label: u.title, note: "invoice found in your mailbox", amount: u.amount, tag: ["Invoice", "p-warn"] as [string, string] })),
    ...k.lines.filter((c) => c.bucket === "planned" && c.due_month === Number(k.today.slice(5, 7)) && (c.annual_amount ?? 0) > 0).map((c) => ({ key: c.id, date: null, label: c.name, note: "planned extra landing this month", amount: c.annual_amount ?? 0, tag: ["Planned", "p-warn"] as [string, string] })),
    ...(m.out.livingToGo > 0 ? [{ key: "living", date: endOfMonth, label: `Daily living, the ${m.daysLeft} days left`, note: "at your usual pace for the rest of the month", amount: m.out.livingToGo, last: 1, tag: ["Everyday", "p-mute"] as [string, string] }] : []),
  ].sort(byDate);
  const inn: Dated[] = m.income.streams.filter((s) => s.state !== "received").map((s) => { const due = onDay(s.dueDay)!; return { key: s.name, date: s.state === "late" ? k.today : due, label: s.name, note: s.state === "late" ? `late: expected by the ${ordinal(s.dueDay)}` : `expected by the ${ordinal(s.dueDay)}`, amount: s.amount, tag: (s.state === "late" ? ["Late", "p-bad"] : ["Expected", "p-ok"]) as [string, string] }; });
  const got = m.income.streams.filter((s) => s.state === "received");
  const gotRows: Dated[] = got.map((s) => ({ key: "got-" + s.name, date: onDay(s.dueDay), label: s.name, note: "already in this month", amount: s.received, done: true, last: 3, tag: ["Received", "p-ok"] as [string, string] }));
  const savingLeft = out.filter((x) => x.last === 2).reduce((s, x) => s + x.amount, 0);
  const outLeft = out.reduce((s, x) => s + x.amount, 0) - savingLeft;
  return (
    <div className="space-y-4">

      <div className="eq eq-3">
        <FlowTile tint="tint-ok" kicker={`Money in · ${name}`} value={m.income.end} sub="expected from your income streams"
          bar={{ pct: m.income.end ? m.income.received / m.income.end : 0, color: "var(--ok)", label: m.income.toCome > 0 ? `${inr(m.income.received)} received · ${inr(m.income.toCome)} still to arrive` : "all of it has arrived" }} />
        <Op kind="minus" />
        <FlowTile tint="tint-living" kicker="Money out · by month end" value={m.out.end} sub="bills, planned extras and daily living at your usual pace"
          bar={{ pct: m.out.end ? m.out.soFar / m.out.end : 0, color: "var(--t-living)", label: `${inr(m.out.soFar)} gone so far · about ${inr(Math.max(0, m.out.end - m.out.soFar))} still to go` }} />
        <Op kind="equals" />
        <FlowTile tint={m.keep.gap >= 0 ? "tint-savings" : "tint-bad"} big kicker="You keep" value={Math.max(0, m.keep.end)} tone={m.keep.gap >= 0 ? "ok" : "bad"}
          sub={<>{m.keep.gap >= 0 ? <b className="t-ok">{inr(m.keep.gap)} more</b> : <b className="t-bad">{inr(-m.keep.gap)} less</b>} than the {inr(m.keep.plan)} you planned · {timeLabel(k.days(Math.max(0, m.keep.end)))} of freedom</>}
          bar={{ pct: m.keep.plan ? m.keep.movedSoFar / m.keep.plan : 0, color: "var(--t-savings)", label: m.keep.movedSoFar > 0 ? `${inr(m.keep.movedSoFar)} already moved to savings` : "nothing moved to savings yet this month" }} />
      </div>

      {k.on("ai_read") && <KairosReview key={`month.${k.today}.${eye}`} view="month" title={`Kairos on ${name}`} cacheKey={`month.${k.today}`} stamp={k.txns.length} facts={() => reviewFacts(k, "month", m, null)} fallback={monthFallback(k, m)} />}

      <IncomeBar title={`Where ${name}'s income is going`} note="Daily living is what you have spent plus your usual pace for the days left" total={m.income.end}
        parts={[{ key: "fixed", label: "Fixed", v: Math.max(m.out.fixedTarget, m.out.fixedPaid) }, { key: "living", label: "Daily living", v: m.out.livingHeading }, { key: "planned", label: "Planned extras", v: Math.max(m.out.plannedSpent, m.out.plannedTarget) }, { key: "savings", label: "You keep", v: Math.max(0, m.keep.end) }]}
        verdict={keepVerdict(Math.round(m.keep.end), m.keep.plan, k.banked.saved, false)} />

      <div className="grid gap-4 lg:grid-cols-2 items-stretch">
        <DatedList today={k.today} icon={<ArrowUpRight size={16} />} title={`Still to go out in ${name}`} sub={savingLeft > 0 ? `Bills and everyday spending. The ${inr(savingLeft)} for your own savings is listed last and is not in the total.` : "Bills not yet paid, and everyday spending for the days left."} rows={out} total={outLeft} totalLabel="still to be spent" empty={`Everything for ${name} has gone out.`} />
        <DatedList today={k.today} icon={<ArrowDownLeft size={16} />} title={`Still to come in during ${name}`} sub={got.length ? `${inr(m.income.received)} is already in.` : "Nothing has arrived yet this month."} rows={[...inn, ...owed, ...gotRows]} total={m.income.toCome} totalLabel="still to arrive" sign="+" tone="t-ok" empty={`All of ${name}'s income has arrived.`} />
      </div>

      <LineBoard lines={m.lines} today={k.today} />
      <Levers levers={m.levers} title="Where you can keep more" sub="Worked out from your own last three months. The time is how much sooner your freedom day arrives if you keep the change up every month." />
    </div>
  );
}

/* ================= Next month ================= */
function MiniBars({ values, labels, target, forecast, money }: { values: number[]; labels: string[]; target: number; forecast: number; money: (n: number) => string }) {
  const [hv, setHv] = useState<number | null>(null);
  const all = [...values.slice(0, 5), forecast];
  const max = Math.max(1, target, ...all) * 1.08;
  return (
    <div className="relative h-[58px] flex items-end gap-1.5" onMouseLeave={() => setHv(null)}>
      {target > 0 && <div className="absolute left-0 right-0 border-t border-dashed pointer-events-none" style={{ bottom: `${(target / max) * 100}%`, borderColor: "var(--ink2)" }} />}
      {all.map((v, i) => (
        <div key={i} className="relative flex-1 h-full flex items-end" onMouseEnter={() => setHv(i)}>
          <div className="w-full rounded-t-[5px]" style={{ height: `${Math.max(3, (v / max) * 100)}%`, background: i === 5 ? "repeating-linear-gradient(135deg, var(--accent) 0 4px, color-mix(in oklab, var(--accent) 45%, #fff) 4px 8px)" : v > target && target > 0 ? "color-mix(in oklab, var(--bad) 75%, #fff)" : "color-mix(in oklab, var(--t-living) 70%, #fff)", opacity: hv === null || hv === i ? 1 : 0.5, transition: "opacity .2s, height .5s var(--ease-out)" }} />
          {hv === i && <div className={`tip absolute z-30 bottom-full mb-1 px-2.5 py-1.5 text-[11.5px] whitespace-nowrap pointer-events-none ${i > 2 ? "right-0" : "left-0"}`}><div className="text-muted font-semibold">{labels[i]}{i === 5 ? " · forecast" : ""}</div><b className="num text-[13px]">{money(v)}</b>{target > 0 && <span className={`ml-1.5 ${v > target ? "t-bad" : "t-ok"}`}>{v > target ? `${money(v - target)} over` : `${money(target - v)} under`}</span>}</div>}
        </div>
      ))}
    </div>
  );
}

function nextFallback(k: Kairos, n: NextRead): Review {
  const name = longMonth(n.month);
  const rising = n.everyday.filter((l) => l.trend === "rising").sort((a, b) => (b.last ?? 0) - (a.last ?? 0))[0];
  const points: Point[] = [];
  if (n.landing.length) points.push({ kind: "watch", title: "A planned extra lands", text: `${n.landing.map((p) => `${p.name} (${inr(p.annual)})`).join(", ")} ${n.landing.length > 1 ? "are" : "is"} due in ${name}.` });
  if (rising) points.push({ kind: "watch", title: `${rising.name} is creeping up`, text: `Last month was ${inr(rising.last ?? 0)} against a three-month average of ${inr(rising.avg3 ?? 0)} and a target of ${inr(rising.target)}.` });
  for (const l of n.levers.slice(0, 2)) points.push({ kind: "slice", title: l.title, text: `${l.detail} Worth ${inr(l.monthly)} a month${l.days >= 1 ? `, and freedom arrives ${timeLabel(l.days)} sooner` : ""}.` });
  return { verdict: `${name} should bring in ${inr(n.income.expected)}. ${inr(n.commit)} is already committed and everyday spending is likely to be ${inr(n.regular)} with the buffer, which leaves ${inr(Math.max(0, n.canSave))} to keep, ${n.gap >= 0 ? `${inr(n.gap)} more than` : `${inr(-n.gap)} short of`} your ${inr(n.savePlan)} plan.`, points, ask: [`What should I change before ${name} starts?`, "Which line should I set a lower target for?"] };
}

export function NextView() {
  const k = useKairos()!;
  const { data, eye } = useStore();
  const [basis, setBasis] = useState<Basis>("avg3");
  const [buffer, setBuffer] = useState(10);
  const [off, setOff] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem("kairos.nextOff") ?? "[]")); } catch { return new Set(); } });
  const flip = (id: string) => setOff((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); try { localStorage.setItem("kairos.nextOff", JSON.stringify([...x])); } catch {} return x; });
  const n = useMemo(() => nextRead(k, basis, buffer, off), [k, basis, buffer, off]);
  const m = useMemo(() => monthRead(k), [k]);
  const money = (v: number) => (eye ? "₹••••" : inr(v));
  const name = longMonth(n.month);
  const ym = n.month.slice(0, 7);
  const dimNext = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
  const onDay = (d: number | null) => (d ? `${ym}-${String(Math.min(d, dimNext)).padStart(2, "0")}` : null);
  const invoices = (data?.upcoming ?? []).filter((u) => u.status === "open" && u.direction !== "in" && u.due_date && u.due_date.slice(0, 7) === ym);
  const basisWord = n.basis === "budget" ? "your targets" : n.basis === "last" ? "last month" : "your three-month average";
  const out: Dated[] = [
    ...n.fixed.filter((x) => !off.has(x.id)).map((x) => ({ key: x.id, date: onDay(x.dueDay), label: x.name, note: x.dueDay ? "fixed commitment" : "fixed commitment · add its due day in Configure", amount: x.amount, tag: ["Bill", "p-acc"] as [string, string] })),
    ...n.savings.filter((x) => !off.has(x.id)).map((x) => ({ key: x.id, date: onDay(x.dueDay), label: x.name, note: "your saving for the month", amount: x.amount, last: 2, tag: ["Saving", "p-ok"] as [string, string] })),
    ...n.landing.map((p) => ({ key: "land-" + p.id, date: null, label: p.name, note: "planned extra landing, paid from what you parked", amount: p.annual, tag: ["Planned", "p-warn"] as [string, string] })),
    ...invoices.map((u) => ({ key: u.id, date: u.due_date, label: u.title, note: "invoice found in your mailbox", amount: u.amount, tag: ["Invoice", "p-warn"] as [string, string] })),
    { key: "living", date: null, label: "Daily living, through the month", note: `${basisWord}${buffer ? ` plus a ${buffer}% buffer` : ""}`, amount: n.regular, last: 1, tag: ["Everyday", "p-mute"] as [string, string] },
  ].sort(byDate);
  const outTotal = out.filter((x) => x.last !== 2).reduce((s, x) => s + x.amount, 0);
  const inn: Dated[] = n.income.streams.map((s) => ({ key: s.name, date: onDay(s.day), label: s.name, note: `expected by the ${ordinal(s.day)}`, amount: s.amount, tag: ["Expected", "p-ok"] as [string, string] })).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  const labels = [...lastMonths(k.today, 6).slice(0, 5).map(mon3), name.slice(0, 3)];
  const groups = [
    { key: "fixed", title: "Fixed commitments", rows: n.fixed.map((x) => ({ id: x.id, name: x.name, note: x.dueDay ? `goes out on the ${ordinal(x.dueDay)}` : "monthly", amount: x.amount })) },
    { key: "planned", title: "Planned extras, parked a twelfth at a time", rows: n.planned.map((x) => ({ id: x.id, name: x.name, note: `${inr(x.annual)} due in ${monthName(x.dueMonth)}`, amount: x.amount })) },
    { key: "living", title: `Daily living · ${basisWord}${buffer ? ` + ${buffer}%` : ""}`, rows: n.everyday.map((x) => ({ id: x.id, name: x.name, note: `target ${inr(x.target)}`, amount: x.amount })) },
    { key: "savings", title: "Savings you planned", rows: n.savings.map((x) => ({ id: x.id, name: x.name, note: "goes to savings", amount: x.amount })) },
  ].filter((g) => g.rows.length);
  const sub = (rows: { id: string; amount: number }[]) => rows.filter((r) => !off.has(r.id)).reduce((s, r) => s + r.amount, 0);
  void m;
  return (
    <div className="space-y-4">

      <div className="eq eq-4">
        <FlowTile tint="tint-ok" kicker={`Coming in · ${name}`} value={n.income.expected} sub={`${n.income.streams.length} income stream${n.income.streams.length === 1 ? "" : "s"}`} />
        <Op kind="minus" />
        <FlowTile tint="tint-fixed" kicker="Already committed" value={n.commit} sub="bills, EMIs and the share parked for planned extras" />
        <Op kind="minus" />
        <FlowTile tint="tint-living" kicker="Everyday spending" value={n.regular} sub={`${basisWord}${buffer ? ` + ${buffer}% buffer (${inr(n.buffer)})` : ""}`} />
        <Op kind="equals" />
        <FlowTile tint={n.gap >= 0 ? "tint-savings" : "tint-bad"} big kicker="You can keep" value={Math.max(0, n.canSave)} tone={n.gap >= 0 ? "ok" : "bad"}
          sub={n.canSave < 0 ? <b className="t-bad">short by {inr(-n.canSave)}</b> : <>{n.gap >= 0 ? <b className="t-ok">{inr(n.gap)} more</b> : <b className="t-bad">{inr(-n.gap)} less</b>} than your {inr(n.savePlan)} plan · {timeLabel(k.days(Math.max(0, n.canSave)))} of freedom</>} />
      </div>

      {k.on("ai_read") && <KairosReview key={`next.${k.today}.${eye}`} view="next" title={`Kairos on ${name}`} cacheKey={`next.${k.today}`} stamp={k.txns.length} facts={() => reviewFacts(k, "next", m, n)} fallback={nextFallback(k, n)} />}

      <FilterBar>
        <Field label="Everyday spending based on"><Pills value={basis} onChange={(v) => setBasis(v)} options={[{ value: "avg3", label: "3-month average" }, { value: "last", label: "Last month" }, { value: "budget", label: "My targets" }]} /></Field>
        <Field label={`Buffer on daily living · ${buffer}%`}><div className="w-[240px] max-w-full"><input type="range" aria-label="Buffer on daily living" className="slider" style={pf(buffer, 0, 30)} min={0} max={30} step={5} value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} /></div></Field>
        <div className="fld"><div className="label">Needed to run {name}</div><div className="h-9 flex items-center text-[18px] font-extrabold num"><Money v={Math.ceil(n.needed / 1000) * 1000} /></div></div>
      </FilterBar>
      {!n.hasHistory && basis !== "budget" && <p className="text-[12px] text-muted text-center -mt-2">No spending history yet, so your targets stand in for the trend.</p>}

      <IncomeBar title={`Where ${name}'s income would go`} note={`A forecast on ${basisWord}`} total={n.income.expected}
        parts={[{ key: "fixed", label: "Fixed", v: sub(n.fixed) }, { key: "living", label: "Daily living + buffer", v: n.regular }, { key: "planned", label: "Planned extras", v: sub(n.planned) }, { key: "savings", label: "You can keep", v: Math.max(0, n.canSave) }]}
        verdict={keepVerdict(Math.round(n.canSave), n.savePlan, k.banked.saved, true)} />

      <div className="grid gap-4 lg:grid-cols-2 items-stretch">
        <GoingOut name={name} groups={groups} invoices={invoices.map((u) => ({ id: u.id, name: u.title, note: `invoice from your mailbox · due ${dShort(u.due_date!)}`, amount: u.amount }))} off={off} flip={flip} total={outTotal}
          assumptions={<ul className="mt-2 space-y-1.5 list-disc pl-5">
            <li><b className="text-ink">Fixed commitments and savings</b> come from your budget in Configure, at their monthly targets.</li>
            <li><b className="text-ink">Planned extras</b> are parked a twelfth at a time, so a yearly bill never lands as a shock.</li>
            <li><b className="text-ink">Daily living</b> uses {basisWord}{buffer ? `, plus a ${buffer}% buffer` : ""}, line by line.</li>
            <li>Savings are listed last and are not in the total.</li>
          </ul>} />
        <DatedList icon={<ArrowDownLeft size={16} />} title={`Coming in during ${name}`} sub="Each income stream on the day you expect it." rows={inn} total={n.income.expected} totalLabel="expected in" sign="+" tone="t-ok" empty="Add your income streams in Configure." />
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">The trend behind each line</h2>
        <p className="text-[12.5px] text-muted">Five full months, then the {name} forecast (striped). The dashed line is the target; red months went over. Hover a bar for the amount.</p>
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-2 xl:grid-cols-3 mt-3">
          {n.everyday.map((l) => (
            <div key={l.id} className="trend-card">
              <div className="flex items-center justify-between gap-2"><span className="font-bold text-[14px] truncate">{l.name}</span><span className={`pill ${l.trend === "rising" ? "p-bad" : l.trend === "falling" ? "p-ok" : "p-mute"}`}>{l.trend === "rising" ? "▲ rising" : l.trend === "falling" ? "▼ falling" : "steady"}</span></div>
              <div className="mt-2"><MiniBars values={l.months} labels={labels} target={l.target} forecast={l.amount} money={money} /></div>
              <div className="grid grid-cols-6 gap-1.5 text-[10px] text-muted text-center mt-0.5">{labels.map((x, i) => <span key={i} className={i === 5 ? "font-bold t-acc" : ""}>{x}</span>)}</div>
              <div className="grid grid-cols-3 gap-2 text-[11.5px] mt-2">
                <div><div className="text-muted">Target</div><b className="num text-[13px]">{money(l.target)}</b></div>
                <div><div className="text-muted">3-mo average</div><b className="num text-[13px]">{l.avg3 === null ? "—" : money(l.avg3)}</b></div>
                <div><div className="text-muted">{name} forecast</div><b className={`num text-[13px] ${l.amount > l.target * 1.02 ? "t-bad" : ""}`}>{money(l.amount)}</b></div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <Levers levers={n.levers} title={`Before ${name} starts`} sub="Changes that would stick. The time is how much sooner your freedom day arrives if you keep each one up every month." />

    </div>
  );
}
