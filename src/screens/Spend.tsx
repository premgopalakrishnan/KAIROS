"use client";
/* Expenses, Trends and Online shopping: the Nidhi money-desk views. Every number comes from the transactions; nothing is estimated. */
import { useEffect, useMemo, useRef, useState } from "react";
import { addMonths, inr, monthLabel, monthOf, timeLabel } from "@/engine/budget";
import { lastMonths, recurring } from "@/engine/insights";
import type { Transaction } from "@/engine/types";
import { useKairos, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { Field, FilterBar, Money, Pills } from "@/ui/kit";
import { MonthBars } from "@/ui/charts";

type Period = "this" | "last" | "3m" | "6m";
const PERIODS: { value: Period; label: string }[] = [
  { value: "this", label: "This month" }, { value: "last", label: "Last month" }, { value: "3m", label: "3 months" }, { value: "6m", label: "6 months" },
];
const mon = (m: string) => monthLabel(m + "-01").split(" ")[0].slice(0, 3);

export const ONLINE_STORES = /amazon|flipkart|myntra|ajio|meesho|nykaa|tata ?cliq|croma|decathlon|firstcry|lenskart|ikea|pepperfry|urban ladder|blinkit|zepto|instamart|bigbasket|swiggy|zomato|1mg|pharmeasy|netmeds|bookmyshow|netflix|spotify|hotstar|prime|apple|google play|jiomart|snapdeal|boat|uber|ola|rapido|makemytrip|irctc|cleartrip|udemy|coursera/i;
const NOT_SHOP = /emi|loan|nach|insurance|postpaid|fibernet|broadband|electricity|rent|sip|mutual|^\d|x{3,}|traders/i;
const isOnline = (t: Transaction) => t.direction === "debit" && ONLINE_STORES.test(t.merchant_raw ?? "") && !NOT_SHOP.test(t.merchant_raw ?? "");
/* one name per platform: "Amazon (Sale): Air fryer" -> "Amazon" */
const plat = (k: Kairos, t: Transaction) => { const m = (t.merchant_raw ?? "").match(ONLINE_STORES); return m ? m[0].replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Bigbasket$/, "BigBasket").replace(/^Bookmyshow$/, "BookMyShow") : k.merchantName(t); };

function periodMonths(today: string, p: Period) {
  if (p === "this") return [monthOf(today)];
  if (p === "last") return [monthOf(addMonths(today, -1))];
  return lastMonths(today, p === "3m" ? 3 : 6);
}

/* spend that counts: debits in a budget line that isn't savings, plus uncategorised debits; own transfers never count */
function spendTxns(k: Kairos, months: string[]) {
  const transfer = new Set(k.system.filter((c) => /transfer/i.test(c.name)).map((c) => c.id));
  return (k.txns as Transaction[]).filter((t) => t.direction === "debit" && months.includes(monthOf(t.txn_date)) && !(t.category_id && transfer.has(t.category_id)) && k.bucketOf(t) !== "savings");
}

function group<T>(xs: T[], key: (x: T) => string, val: (x: T) => number) {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + val(x));
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

/* ---------- treemap: every tile carries its name, amount and share; colour is the bucket, size is the share of spend ---------- */
// pastel buckets, the same soft family as Online shopping and the heat tables
const BUCKET_INK: Record<string, string> = { living: "#E58F9A", planned: "#E8BE5A", fixed: "#9A8FE0", other: "#BFB3BE" };
const BUCKET_NAME: Record<string, string> = { living: "Daily living", planned: "Planned extras", fixed: "Fixed", other: "To be clarified" };
export type CatRow = { label: string; value: number; bucket: string; n: number };
const tintOf = (bucket: string, rank: number) => `color-mix(in oklab, ${BUCKET_INK[bucket] ?? BUCKET_INK.other} ${Math.max(22, 62 - rank * 8)}%, #fff)`;
/** rank of each row inside its own bucket, so shades step down from the biggest line */
function ranks(rows: CatRow[]) { const seen: Record<string, number> = {}; return rows.map((r) => { const i = seen[r.bucket] ?? 0; seen[r.bucket] = i + 1; return i; }); }

type Box = { i: number; x: number; y: number; w: number; h: number };
/** squarified treemap (Bruls, Huizing, van Wijk): rows of tiles kept as close to square as the space allows */
function squarify(values: number[], W: number, H: number): Box[] {
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const areas = values.map((v, i) => ({ i, a: (v / total) * W * H }));
  const out: Box[] = [];
  let x = 0, y = 0, w = W, h = H, row: typeof areas = [];
  const worst = (r: typeof areas, side: number) => { const s = r.reduce((q, z) => q + z.a, 0); const mx = Math.max(...r.map((z) => z.a)), mn = Math.min(...r.map((z) => z.a)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  const flush = () => {
    const s = row.reduce((q, z) => q + z.a, 0);
    if (w >= h) { const cw = s / h; let cy = y; for (const z of row) { const ch = z.a / cw; out.push({ i: z.i, x, y: cy, w: cw, h: ch }); cy += ch; } x += cw; w -= cw; }
    else { const ch = s / w; let cx = x; for (const z of row) { const cw = z.a / ch; out.push({ i: z.i, x: cx, y, w: cw, h: ch }); cx += cw; } y += ch; h -= ch; }
    row = [];
  };
  for (const z of areas) {
    const side = Math.min(w, h);
    if (!row.length || worst([...row, z], side) <= worst(row, side)) row.push(z); else { flush(); row.push(z); }
  }
  if (row.length) flush();
  return out;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function Treemap({ rows, total, money, short, onPick, picked }: { rows: CatRow[]; total: number; money: (n: number) => string; short: (n: number) => string; onPick?: (l: string) => void; picked?: string | null }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const H = W && W < 520 ? 320 : 360;
  // anything too small to carry its own name is gathered into one tile, so no tile is ever left unlabelled
  const min = W ? (W < 520 ? 0.045 : 0.022) : 0.03;
  const big = rows.filter((r) => r.value > 0 && r.value / (total || 1) >= min);
  const small = rows.filter((r) => r.value > 0 && r.value / (total || 1) < min);
  const items: CatRow[] = small.length > 1 ? [...big, { label: `${small.length} smaller lines`, value: small.reduce((s, r) => s + r.value, 0), bucket: "other", n: small.reduce((s, r) => s + r.n, 0) }] : [...big, ...small];
  const rk = ranks(items);
  const boxes = W ? squarify(items.map((r) => r.value), W, H) : [];
  const [hv, setHv] = useState<number | null>(null);
  const hb = hv !== null ? boxes.find((b) => b.i === hv) : null;
  return (
    <div>
      <div ref={ref} className="relative w-full" style={{ height: H }} onMouseLeave={() => setHv(null)}>
        {boxes.map((b) => {
          const r = items[b.i], pct = total ? (r.value / total) * 100 : 0;
          const size = b.w >= 120 && b.h >= 78 ? "l" : b.w >= 84 && b.h >= 50 ? "m" : "s";
          const dim = picked ? picked !== r.label : hv !== null && hv !== b.i;
          return (
            <button key={r.label} type="button" className="absolute p-[3px] text-left" onMouseEnter={() => setHv(b.i)} onFocus={() => setHv(b.i)} onClick={() => !/smaller lines$/.test(r.label) && onPick?.(r.label)}
              aria-label={`${r.label}: ${money(r.value)}, ${pct.toFixed(1)}% of spend`}
              style={{ left: b.x, top: b.y, width: b.w, height: b.h, transition: "left .5s var(--ease-out), top .5s var(--ease-out), width .5s var(--ease-out), height .5s var(--ease-out)" }}>
              <div className="w-full h-full rounded-2xl flex flex-col justify-end overflow-hidden" style={{ padding: size === "s" ? "6px 8px" : "10px 12px", background: tintOf(r.bucket, rk[b.i]), color: "#2A1530", opacity: dim ? 0.5 : 1, outline: picked === r.label ? "2px solid var(--accent)" : undefined, outlineOffset: -2, transition: "opacity .2s" }}>
                <div className={`${size === "l" ? "text-[13.5px]" : size === "m" ? "text-[12px]" : "text-[10.5px]"} font-semibold leading-tight ${size === "l" ? "truncate" : size === "s" && b.h < 60 ? "truncate" : "line-clamp-2"}`}>{r.label}</div>
                {size === "l" && <div className="text-[18px] font-extrabold num truncate leading-tight mt-0.5">{money(r.value)}</div>}
                {(size !== "s" || b.h >= 46) && <div className={`${size === "s" ? "text-[10.5px]" : "text-[12px]"} font-bold opacity-80 num truncate`}>{size === "l" ? `${pct.toFixed(1)}%` : size === "m" ? `${short(r.value)} · ${pct.toFixed(pct < 10 ? 1 : 0)}%` : b.w >= 70 ? `${short(r.value)} · ${pct.toFixed(0)}%` : `${pct.toFixed(0)}%`}</div>}
              </div>
            </button>
          );
        })}
        {hb && (() => { const r = items[hb.i]; const left = Math.min(Math.max(8, hb.x + hb.w / 2 - 105), Math.max(8, W - 218)); const top = hb.y + hb.h / 2 > H / 2 ? Math.max(4, hb.y - 62) : Math.min(H - 80, hb.y + hb.h - 14);
          return (
            <div className="tip absolute z-30 px-3 py-2 text-[12px] pointer-events-none" style={{ left, top, width: 210 }}>
              <div className="font-extrabold text-[13px] truncate">{r.label}</div>
              <div className="flex justify-between mt-0.5"><span className="num font-bold">{money(r.value)}</span><span className="text-muted">{total ? ((r.value / total) * 100).toFixed(1) : 0}% of spend</span></div>
              <div className="text-muted mt-0.5">{BUCKET_NAME[r.bucket] ?? r.bucket} · {r.n} payment{r.n === 1 ? "" : "s"}</div>
            </div>
          ); })()}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[12px] text-ink2">
        <span className="text-muted">Size is the share of spend. Colour is the bucket:</span>
        {[...new Set(items.map((r) => r.bucket))].map((b) => <span key={b} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[4px]" style={{ background: tintOf(b, 0) }} />{BUCKET_NAME[b] ?? b}</span>)}
      </div>
    </div>
  );
}

/* the same lines as a list: fixed height beside the map, scrolls when it runs long */
function CatList({ rows, total, money, onPick, picked, max }: { rows: CatRow[]; total: number; money: (n: number) => string; onPick?: (l: string) => void; picked?: string | null; max?: number }) {
  const rk = ranks(rows);
  return (
    <div className="space-y-0.5 overflow-y-auto pr-1 scroll-soft" style={{ maxHeight: max }}>
      {rows.map((r, i) => (
        <button key={r.label} onClick={() => onPick?.(r.label)} className={`w-full grid grid-cols-[12px_1fr_auto] items-center gap-2.5 px-2 py-1.5 rounded-xl text-left text-[13px] transition-colors ${picked === r.label ? "bg-[color:var(--accent-soft)]" : "hover:bg-[color:var(--glass-2)]"}`}>
          <span className="w-3 h-3 rounded-[4px]" style={{ background: tintOf(r.bucket, rk[i]), border: "1px solid rgba(0,0,0,.06)" }} />
          <span className="min-w-0"><span className="block truncate font-semibold">{r.label}</span><span className="block text-[11px] text-muted num">{total ? ((r.value / total) * 100).toFixed(1) : 0}% · {r.n} payment{r.n === 1 ? "" : "s"}</span></span>
          <b className="num">{money(r.value)}</b>
        </button>
      ))}
    </div>
  );
}

/* filters inside a page update in place: the pill slides, numbers roll, bars and tiles tween to their new size.
   A whole-page crossfade on top of that doubled the motion and made switches look choppy, so it is kept for page changes only. */
const inPlace = (f: () => void) => f();

const shortOf = (eye: boolean) => (n: number) => (eye ? "₹••" : n >= 100000 ? `₹${(n / 100000).toFixed(2)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(1)}k` : `₹${Math.round(n)}`);

/* ================= Expenses ================= */
export function SpendView() {
  const k = useKairos()!;
  const { eye } = useStore();
  const [period, setPeriod] = useState<Period>("this");
  const [bucket, setBucket] = useState<"all" | "living" | "planned" | "fixed">("all");
  const [cat, setCat] = useState<string | null>(null);
  const [pick, setPick] = useState<number | null>(null); // a month clicked in the bars: the whole page follows it
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  const short = shortOf(eye);
  const six = lastMonths(k.today, 6);
  const months = pick !== null ? [six[pick]] : periodMonths(k.today, period);
  const bk = (t: Transaction) => { const b = k.bucketOf(t); return b === "living" || b === "planned" || b === "fixed" ? b : "other"; };
  const txns = spendTxns(k, months).filter((t) => bucket === "all" || k.bucketOf(t) === bucket);
  const total = txns.reduce((s, t) => s + t.amount, 0);
  const catName = (t: Transaction) => (bk(t) === "other" ? "To be clarified" : k.categoryName(t));
  const byCat: CatRow[] = useMemo(() => {
    const m = new Map<string, CatRow>();
    for (const t of txns) { const n = catName(t); const e = m.get(n) ?? { label: n, value: 0, bucket: bk(t), n: 0 }; e.value += t.amount; e.n += 1; m.set(n, e); }
    return [...m.values()].sort((a, b) => b.value - a.value);
  }, [txns]); // eslint-disable-line react-hooks/exhaustive-deps
  const inCat = cat ? txns.filter((t) => catName(t) === cat) : txns;
  const byMerchant = useMemo(() => {
    const m = new Map<string, { label: string; value: number; n: number }>();
    for (const t of inCat) { const n = k.merchantName(t); const e = m.get(n) ?? { label: n, value: 0, n: 0 }; e.value += t.amount; e.n += 1; m.set(n, e); }
    return [...m.values()].sort((a, b) => b.value - a.value).slice(0, 10);
  }, [inCat, k]);
  const inCatTotal = inCat.reduce((s, t) => s + t.amount, 0);
  const online = txns.filter(isOnline).reduce((s, t) => s + t.amount, 0);
  const budget = (bucket === "all" ? k.totals.living + k.totals.planned + k.totals.fixed : k.totals[bucket]) * months.length;
  const sixT = spendTxns(k, six).filter((t) => bucket === "all" || k.bucketOf(t) === bucket);
  const stackRows = (["living", "planned", "fixed", "other"] as const).filter((b) => bucket === "all" || bucket === b).map((b) => ({ label: BUCKET_NAME[b], values: six.map((m) => sixT.filter((t) => bk(t) === b && monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0)) })).filter((r) => r.values.some((v) => v > 0));
  const stackColors = (["living", "planned", "fixed", "other"] as const).filter((b) => stackRows.some((r) => r.label === BUCKET_NAME[b])).map((b) => `color-mix(in oklab, ${BUCKET_INK[b]} 72%, #fff)`);
  const mTot = six.map((_, i) => stackRows.reduce((s, r) => s + r.values[i], 0));
  const full = mTot.slice(0, 5).filter((v) => v > 0);
  const avgFull = full.length ? full.reduce((a, b) => a + b, 0) / full.length : 0;
  const ci = pick !== null && pick > 0 ? pick : 4; // the month the Change tile compares: the picked one, else last month
  const change = mTot[ci - 1] ? (mTot[ci] - mTot[ci - 1]) / mTot[ci - 1] : 0;
  const periodLabel = pick !== null ? monthLabel(six[pick] + "-01") : PERIODS.find((x) => x.value === period)?.label ?? "";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 stagger">
        <div className="tile tint-living"><div className="kicker">Spent · {periodLabel}</div><div className="text-[24px] font-extrabold"><Money v={total} roll /></div><div className="text-[12px] text-muted">{txns.length} payments · {timeLabel(k.days(total))} of work</div></div>
        <div className="tile tint-fixed"><div className="kicker">Average a month</div><div className="text-[24px] font-extrabold"><Money v={avgFull} roll /></div><div className="text-[12px] text-muted">{full.length ? `last ${full.length} full month${full.length === 1 ? "" : "s"}` : "no full month yet"}</div></div>
        <div className={`tile ${change > 0 ? "tint-bad" : "tint-ok"}`}><div className="kicker">Change</div><div className={`text-[24px] font-extrabold ${change > 0 ? "t-bad" : "t-ok"}`}>{mTot[ci - 1] ? <>{change > 0 ? "▲" : "▼"} {Math.abs(Math.round(change * 100))}%</> : "—"}</div><div className="text-[12px] text-muted">{mon(six[ci])} against {mon(six[ci - 1])}</div></div>
        <div className="tile tint-gold"><div className="kicker">Budget used</div><div className="text-[24px] font-extrabold">{budget ? Math.round((total / budget) * 100) : 0}%</div><div className="text-[12px] text-muted">of <Money v={budget} short /> · online <Money v={online} short /></div></div>
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Month over month</h2>
        <div className="flex items-start justify-between gap-2 flex-wrap mb-4">
          <p className="text-[12.5px] text-muted">Six months of spending, stacked by bucket, with the income that came in each month as the green line. <b className="text-ink2">Click a month to filter the whole page to it</b>; click it again or the empty chart to go back. This month is still running.</p>
          {pick !== null && <button className="chip h-7" data-on="true" onClick={() => inPlace(() => setPick(null))}>Showing {mon(six[pick])} only · clear</button>}
        </div>
        <MonthBars months={six.map(mon)} stacks={stackRows} colors={stackColors} fmt={short} picked={pick} onPick={(i) => inPlace(() => { setPick(i); setCat(null); })}
          line={{ label: "Income that came in", color: "#2E9A68", values: six.map((m) => k.txns.filter((t) => t.direction === "credit" && monthOf(t.txn_date) === m && !["transfer", "savings"].includes(k.bucketOf(t))).reduce((s, t) => s + t.amount, 0)) }} />
      </section>

      <FilterBar>
        <Field label="Period"><Pills value={pick !== null ? ("__m" as Period) : period} onChange={(v) => inPlace(() => { setPeriod(v); setPick(null); setCat(null); })} options={PERIODS} /></Field>
        <Field label="Bucket"><Pills value={bucket} onChange={(v) => inPlace(() => { setBucket(v); setCat(null); })} options={[{ value: "all", label: "All" }, { value: "living", label: "Daily living" }, { value: "planned", label: "Planned" }, { value: "fixed", label: "Fixed" }]} /></Field>
      </FilterBar>

      <section className="card p-4 md:p-5">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <div><h2 className="text-[16px] font-extrabold">By category · {periodLabel.toLowerCase()}</h2><p className="text-[12.5px] text-muted">Tap a tile or a line to see where that money went, below.</p></div>
          <div className="text-[14px]">Spent <b className="text-[22px] font-extrabold ml-1"><Money v={total} /></b></div>
        </div>
        {byCat.length ? (
          <div className="grid gap-4 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] mt-3 items-start">
            <Treemap rows={byCat} total={total} money={money} short={short} picked={cat} onPick={(l) => inPlace(() => setCat(cat === l ? null : l))} />
            <CatList rows={byCat} total={total} money={money} picked={cat} max={360} onPick={(l) => inPlace(() => setCat(cat === l ? null : l))} />
          </div>
        ) : <p className="text-muted text-[14px] py-10 text-center">Nothing spent in this period.</p>}
      </section>

      <section className="card p-4 md:p-5">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <h2 className="text-[16px] font-extrabold">{cat ? `${cat}: where you spent` : "Where you spent, by merchant"}</h2>
          {cat && <button className="chip h-7" onClick={() => inPlace(() => setCat(null))}>Show every category</button>}
        </div>
        <p className="text-[12.5px] text-muted mb-3">The ten places most of the money went, and what each cost in time. Hover a bar for the detail.</p>
        <MerchantBars rows={byMerchant} total={inCatTotal} money={money} k={k} />
      </section>
    </div>
  );
}

function MerchantBars({ rows, total, money, k }: { rows: { label: string; value: number; n: number }[]; total: number; money: (n: number) => string; k: Kairos }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const [hv, setHv] = useState<string | null>(null);
  if (!rows.length) return <p className="text-[13px] text-muted">Nothing here yet.</p>;
  return (
    <div className="grid gap-x-8 gap-y-2.5 md:grid-cols-2" onMouseLeave={() => setHv(null)}>
      {rows.map((r) => (
        <div key={r.label} className="relative" onMouseEnter={() => setHv(r.label)}>
          <div className="flex justify-between text-[13.5px]"><span className="truncate pr-2 font-semibold">{r.label}</span><span className="num"><b>{money(r.value)}</b> <span className="text-muted text-[12px]">· {timeLabel(k.days(r.value))}</span></span></div>
          <div className="bar mt-1.5" style={{ "--tint": "var(--accent)" } as React.CSSProperties}><b style={{ width: `${(r.value / max) * 100}%` }} /></div>
          {hv === r.label && (
            <div className="tip absolute z-30 left-0 top-full mt-1 px-3 py-2 text-[12px] w-[230px] pointer-events-none">
              <div className="font-extrabold text-[13px] truncate">{r.label}</div>
              <div className="flex justify-between mt-0.5"><span className="num font-bold">{money(r.value)}</span><span className="text-muted">{total ? ((r.value / total) * 100).toFixed(1) : 0}% of this view</span></div>
              <div className="text-muted mt-0.5">{r.n} payment{r.n === 1 ? "" : "s"} · {money(r.value / r.n)} each on average · {timeLabel(k.days(r.value))} of work</div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ---------- heat table: rows by month, shaded; click a heading to sort, hover a cell for the detail ---------- */
function HeatTable({ rows, months, money, full, unit = "spend", pinLast = false }: { rows: { label: string; values: number[] }[]; months: string[]; money: (n: number) => string; full: (n: number) => string; unit?: string; pinLast?: boolean }) {
  const [sort, setSort] = useState<number | "total" | "name">("total");
  const [tip, setTip] = useState<{ x: number; y: number; r: number; c: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const tot = (r: { values: number[] }) => r.values.reduce((a, b) => a + b, 0);
  // pinLast keeps a catch-all row (e.g. "12 other stores") at the bottom whatever the sort
  const sorted = useMemo(() => {
    const body = pinLast ? rows.slice(0, -1) : rows;
    const out = [...body].sort((a, b) => (sort === "name" ? a.label.localeCompare(b.label) : sort === "total" ? tot(b) - tot(a) : b.values[sort] - a.values[sort] || tot(b) - tot(a)));
    return pinLast && rows.length ? [...out, rows[rows.length - 1]] : out;
  }, [rows, sort, pinLast]);
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  const colTot = months.map((_, i) => rows.reduce((s, r) => s + r.values[i], 0));
  const grand = colTot.reduce((a, b) => a + b, 0);
  const at = (e: React.MouseEvent, r: number, c: number) => { const w = wrap.current!.getBoundingClientRect(), q = (e.currentTarget as HTMLElement).getBoundingClientRect(); setTip({ x: Math.min(Math.max(8, q.left - w.left + q.width / 2 - 110), w.width - 228), y: q.top - w.top, r, c }); };
  const th = (id: number | "total" | "name", label: string, right = true) => (
    <th key={String(id)} className={right ? "text-right" : ""} aria-sort={sort === id ? "descending" : undefined}><button className={`heat-th ${sort === id ? "on" : ""}`} onClick={() => setSort(id)}>{label}{sort === id ? " ▾" : ""}</button></th>
  );
  const tr = tip ? sorted[tip.r] : null;
  return (
    <div ref={wrap} className="relative" onMouseLeave={() => setTip(null)}>
      <div className="overflow-x-auto -mx-1">
        <table className="ledger heat min-w-[640px]">
          <thead><tr>{th("name", "Name", false)}{months.map((m, i) => th(i, `${mon(m)} ${m.slice(2, 4)}`))}{th("total", "Total")}</tr></thead>
          <tbody>
            {sorted.map((r, ri) => (
              <tr key={r.label} className={tip?.r === ri ? "heat-row-on" : ""}>
                <td className="font-semibold whitespace-nowrap max-w-[220px] truncate">{r.label}</td>
                {r.values.map((v, i) => {
                  const f = v / max;
                  return (
                    <td key={i} onMouseEnter={(e) => at(e, ri, i)} className="cell text-right num text-[13px] font-semibold"
                      style={{ background: v ? `color-mix(in oklab, #7C78C8 ${Math.round(8 + f * 62)}%, transparent)` : undefined, color: f > 0.82 ? "#fff" : undefined, outline: tip?.r === ri && tip.c === i ? "2px solid var(--accent)" : undefined, outlineOffset: -2 }}>
                      {v ? money(v) : <span className="text-muted">·</span>}
                    </td>
                  );
                })}
                <td className="text-right num font-extrabold" onMouseEnter={(e) => at(e, ri, -1)}>{money(tot(r))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td className="font-extrabold">All {rows.length} shown</td>{colTot.map((v, i) => <td key={i} className="text-right num font-extrabold">{money(v)}</td>)}<td className="text-right num font-extrabold">{money(grand)}</td></tr></tfoot>
        </table>
      </div>
      {tip && tr && (
        <div className="tip absolute z-30 px-3 py-2 text-[12px] pointer-events-none" style={{ left: tip.x, top: tip.y, width: 220, transform: "translateY(calc(-100% - 6px))" }}>
          <div className="font-extrabold text-[13px] truncate">{tr.label}</div>
          {tip.c >= 0 ? <>
            <div className="flex justify-between mt-0.5"><span className="text-muted">{mon(months[tip.c])} {months[tip.c].slice(0, 4)}</span><b className="num">{full(tr.values[tip.c])}</b></div>
            <div className="flex justify-between"><span className="text-muted">share of that month</span><span className="num">{colTot[tip.c] ? ((tr.values[tip.c] / colTot[tip.c]) * 100).toFixed(1) : 0}%</span></div>
          </> : null}
          <div className="flex justify-between"><span className="text-muted">total, {months.length} months</span><b className="num">{full(tot(tr))}</b></div>
          <div className="flex justify-between"><span className="text-muted">average a month</span><span className="num">{full(tot(tr) / months.length)}</span></div>
          <div className="text-muted mt-0.5">{grand ? ((tot(tr) / grand) * 100).toFixed(1) : 0}% of the {unit} shown</div>
        </div>
      )}
    </div>
  );
}

/** bank descriptors arrive in capitals ("NACH DR HOME LOAN EMI"): read them as words, keep short codes like EMI and LIC */
const pretty = (s: string) => (s === s.toUpperCase() ? s.replace(/^(NACH|ACH|ECS)\s+DR\s+/i, "").toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Emi|Lic|Sip|Upi|Atm|Hdfc|Icici|Sbi)\b/g, (m) => m.toUpperCase()) : s);

/* ================= Trends ================= */
export function TrendsPage() {
  const k = useKairos()!;
  const { eye } = useStore();
  const [by, setBy] = useState<"category" | "merchant">("category");
  const [span, setSpan] = useState<"3m" | "6m">("6m");
  const [bucket, setBucket] = useState<"all" | "living" | "planned" | "fixed">("all");
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  const short = shortOf(eye);
  const months = lastMonths(k.today, span === "3m" ? 3 : 6);
  const txns = spendTxns(k, months).filter((t) => bucket === "all" || k.bucketOf(t) === bucket);
  const rows = useMemo(() => {
    const key = (t: Transaction) => (by === "category" ? (["living", "planned", "fixed"].includes(k.bucketOf(t)) ? k.categoryName(t) : "To be clarified") : k.merchantName(t));
    const m = new Map<string, number[]>();
    for (const t of txns) { const r = m.get(key(t)) ?? months.map(() => 0); r[months.indexOf(monthOf(t.txn_date))] += t.amount; m.set(key(t), r); }
    const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);
    return [...m.entries()].map(([label, values]) => ({ label, values })).sort((a, b) => sum(b.values) - sum(a.values)).slice(0, 25);
  }, [txns, by, months, k]);

  // monthly living vs target
  const living = new Set(k.lines.filter((l) => l.bucket === "living").map((l) => l.id));
  const six = lastMonths(k.today, 6);
  const totals = six.map((m) => (k.txns as Transaction[]).filter((t) => t.direction === "debit" && t.category_id && living.has(t.category_id) && monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0));
  const target = k.totals.living, maxT = Math.max(target, ...totals, 1) * 1.14;
  const [hb, setHb] = useState<number | null>(null);
  const skipIds = new Set(k.lines.filter((l) => l.bucket === "savings").map((l) => l.id));
  const rec = recurring(k.txns as never, k.today, (x) => !x.category_id || skipIds.has(x.category_id));
  const recTotal = rec.reduce((s, r) => s + r.monthly, 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-[1.4fr_1fr] items-stretch">
        <section className="card p-4 md:p-5 flex flex-col">
          <h2 className="text-[16px] font-extrabold">Daily living against target</h2>
          <p className="text-[12.5px] text-muted">The dashed line is your monthly target of {money(target)}. Red months went over. This month is still running. Hover a bar.</p>
          <div className="relative flex-1 min-h-[220px] mt-5 flex items-end gap-3" onMouseLeave={() => setHb(null)}>
            {totals.map((v, i) => {
              const last = i === totals.length - 1, over = v > target;
              return (
                <div key={six[i]} className="relative flex-1 flex flex-col items-center justify-end h-full" onMouseEnter={() => setHb(i)}>
                  <div className="relative w-full flex-1 flex items-end justify-center">
                    <div className="absolute left-[-6px] right-[-6px] border-t-2 border-dashed pointer-events-none" style={{ bottom: `${(target / maxT) * 100}%`, borderColor: "var(--t-living)" }} />
                    <div className="relative w-full max-w-[56px] rounded-t-xl" style={{ height: `${(v / maxT) * 100}%`, background: over ? "linear-gradient(180deg, #D9534F, #F0A6A0)" : "linear-gradient(180deg, #8E5A86, #D7B3CF)", transformOrigin: "bottom", animation: `growY .6s var(--ease-out) ${i * 40}ms both`, opacity: (last ? 0.65 : 1) * (hb === null || hb === i ? 1 : 0.55), transition: "opacity .2s" }}>
                      <span className="absolute left-1/2 -translate-x-1/2 -top-[22px] text-[11.5px] font-bold num whitespace-nowrap px-1 rounded-md" style={{ background: "color-mix(in oklab, #fff 88%, transparent)" }}>{short(v)}</span>
                    </div>
                    {hb === i && (
                      <div className={`tip absolute z-30 bottom-[40%] px-3 py-2 text-[12px] w-[200px] pointer-events-none ${i > 2 ? "right-[55%]" : "left-[55%]"}`}>
                        <div className="font-extrabold text-[13px]">{monthLabel(six[i] + "-01")}{last ? " so far" : ""}</div>
                        <div className="flex justify-between mt-0.5"><span className="text-muted">Daily living</span><b className="num">{money(v)}</b></div>
                        <div className="flex justify-between"><span className="text-muted">target</span><span className="num">{money(target)}</span></div>
                        <div className={`font-bold mt-0.5 ${over ? "t-bad" : "t-ok"}`}>{over ? `${money(v - target)} over` : `${money(target - v)} under`}{last ? " with days still to go" : ""}</div>
                      </div>
                    )}
                  </div>
                  <div className="text-[11.5px] text-muted mt-1.5">{mon(six[i])}</div>
                </div>
              );
            })}
          </div>
        </section>
        <section className="card p-4 md:p-5 flex flex-col">
          <div className="flex items-baseline justify-between gap-2"><h2 className="text-[16px] font-extrabold">Recurring charges</h2>{rec.length > 0 && <b className="num text-[14px]">{money(recTotal)}<span className="text-muted font-normal text-[12px]"> a month</span></b>}</div>
          <p className="text-[12.5px] text-muted">Charges that come back every month at about the same amount. A price rise is flagged.</p>
          <div className="mt-2 divide-y divide-[color:var(--glass-edge)] overflow-y-auto scroll-soft max-h-[250px] pr-1">
            {rec.map((r) => (
              <div key={r.name} className="flex items-center justify-between py-2.5 text-[14px]" title={`${r.name}: ${money(r.monthly)} a month, ${money(r.monthly * 12)} a year`}>
                <span className="truncate font-semibold">{pretty(r.name)}</span>
                <span className="flex items-center gap-2 shrink-0">{r.rose && <span className="pill p-warn">up {money(r.rose)}</span>}<b className="num">{money(r.monthly)}</b></span>
              </div>
            ))}
            {!rec.length && <p className="text-[13px] text-muted py-2">Nothing recurring yet.</p>}
          </div>
        </section>
      </div>

      <FilterBar>
        <Field label="Period"><Pills value={span} onChange={(v) => inPlace(() => setSpan(v))} options={[{ value: "3m", label: "Last 3 months" }, { value: "6m", label: "Last 6 months" }]} /></Field>
        <Field label="Bucket"><Pills value={bucket} onChange={(v) => inPlace(() => setBucket(v))} options={[{ value: "all", label: "All" }, { value: "living", label: "Daily living" }, { value: "planned", label: "Planned" }, { value: "fixed", label: "Fixed" }]} /></Field>
        <Field label="Show by"><Pills value={by} onChange={(v) => inPlace(() => setBy(v))} options={[{ value: "category", label: "Category" }, { value: "merchant", label: "Merchant" }]} /></Field>
      </FilterBar>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">{by === "merchant" ? "Merchant" : "Category"} by month</h2>
        <p className="text-[12.5px] text-muted mb-3">Your {rows.length} biggest {by === "merchant" ? "merchants" : "categories"}, highest total first. Click a heading to sort by that month. Darker means more. Hover a cell for the detail.</p>
        <div style={{ minHeight: 320 }}>{rows.length ? <HeatTable rows={rows} months={months} money={short} full={money} /> : <p className="text-muted text-[14px]">Nothing spent in this period.</p>}</div>
      </section>
    </div>
  );
}

/* ================= Online shopping ================= */
const TYPE_RULES: [string, RegExp][] = [
  ["Groceries", /blinkit|zepto|instamart|bigbasket|jiomart|dmart/i],
  ["Food delivery", /swiggy(?! instamart)|zomato|eatsure/i],
  ["Fashion", /myntra|ajio|meesho|zara|h&m|tata ?cliq|westside/i],
  ["Beauty", /nykaa|purplle|mamaearth/i],
  ["Electronics", /croma|reliance digital|boat|apple|vijay sales/i],
  ["Home", /ikea|pepperfry|urban ladder|home centre/i],
  ["Health", /1mg|pharmeasy|netmeds|apollo/i],
  ["Kids", /firstcry|hamleys/i],
  ["Sports", /decathlon|cult/i],
  ["Subscriptions", /netflix|spotify|hotstar|prime|youtube|google play|icloud/i],
  ["Travel", /makemytrip|irctc|cleartrip|uber|ola|rapido|goibibo/i],
  ["Marketplaces", /amazon|flipkart|snapdeal/i],
];
export const shopType = (s: string | null) => TYPE_RULES.find(([, r]) => r.test(s ?? ""))?.[0] ?? "Other";

export function OnlinePage() {
  const k = useKairos()!;
  const { eye } = useStore();
  const [period, setPeriod] = useState<Period>("6m");
  const [type, setType] = useState<string | null>(null);
  const [by, setBy] = useState<"store" | "type">("store");
  const [span, setSpan] = useState<"3m" | "6m">(period === "3m" ? "3m" : "6m");
  const [pick, setPick] = useState<number | null>(null); // a month clicked in the bars filters the tiles, tables and orders below
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  const short = shortOf(eye);
  const trendMonths = period === "3m" ? lastMonths(k.today, 3) : lastMonths(k.today, 6);
  const months = pick !== null && trendMonths[pick] ? [trendMonths[pick]] : periodMonths(k.today, period);
  const all = spendTxns(k, months).filter(isOnline);
  const txns = type ? all.filter((t) => shopType(t.merchant_raw) === type) : all;
  const total = txns.reduce((s, t) => s + t.amount, 0);
  const byType = group(all, (t) => shopType(t.merchant_raw), (t) => t.amount);
  const allTotal = all.reduce((s, t) => s + t.amount, 0);
  const six = lastMonths(k.today, 6);
  const sixOnline = spendTxns(k, six).filter(isOnline);
  // the month-by-month views follow the period: 3 months or 6 months; a single month shows the six around it
  const trendOnline = spendTxns(k, trendMonths).filter(isOnline);
  // the month-by-month table has its own 3 / 6 months switch, like Trends
  const heatMonths = lastMonths(k.today, span === "3m" ? 3 : 6);
  const heatOnline = spendTxns(k, heatMonths).filter(isOnline);
  const heatF = type ? heatOnline.filter((t) => shopType(t.merchant_raw) === type) : heatOnline;
  // the types on offer never reorder: the fixed list, kept to those with an order in the last six months
  const seen = new Set(sixOnline.map((t) => shopType(t.merchant_raw)));
  const typeOpts = [...TYPE_RULES.map(([n]) => n), "Other"].filter((n) => seen.has(n));
  const byMonth = six.map((m) => sixOnline.filter((t) => monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0));
  const avg = byMonth.slice(0, -1).reduce((a, b) => a + b, 0) / 5 || 0;
  const trendF = type ? trendOnline.filter((t) => shopType(t.merchant_raw) === type) : trendOnline;
  const byMonthOf = (xs: Transaction[], key: (t: Transaction) => string) => {
    const m = new Map<string, number[]>();
    for (const t of xs) { const r = m.get(key(t)) ?? heatMonths.map(() => 0); r[heatMonths.indexOf(monthOf(t.txn_date))] += t.amount; m.set(key(t), r); }
    const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);
    return [...m.entries()].map(([label, values]) => ({ label, values })).sort((a2, b2) => sum(b2.values) - sum(a2.values));
  };
  // the 14 biggest stores, the rest folded into one row, so the table adds up to the same total as the tiles and bars
  const storeAll = byMonthOf(heatF, (t) => plat(k, t));
  const storeRows = storeAll.length > 15 ? [...storeAll.slice(0, 14), { label: `${storeAll.length - 14} other stores`, values: heatMonths.map((_, j) => storeAll.slice(14).reduce((sum, r) => sum + r.values[j], 0)) }] : storeAll;
  const typeRows = byMonthOf(heatF, (t) => shopType(t.merchant_raw));
  const heatRows = by === "store" ? storeRows : typeRows;
  const orders = [...txns].sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1)).slice(0, 8);
  const sixF = trendF;
  const top5 = group(sixF, (t) => plat(k, t), (t) => t.amount).slice(0, 5).map((r) => r.label);
  const platStacks = [...top5, "Other"].map((p) => ({ label: p, values: trendMonths.map((m) => sixF.filter((t) => monthOf(t.txn_date) === m && (p === "Other" ? !top5.includes(plat(k, t)) : plat(k, t) === p)).reduce((s, t) => s + t.amount, 0)) })).filter((r) => r.values.some((v) => v > 0));
  const platRows = group(txns, (t) => plat(k, t), (t) => t.amount).map((r) => {
    const xs = txns.filter((t) => plat(k, t) === r.label).map((t) => t.txn_date).sort();
    const span = xs.length > 1 ? (new Date(xs[xs.length - 1]).getTime() - new Date(xs[0]).getTime()) / 864e5 : 0;
    return { name: r.label, spent: r.value, orders: xs.length, last: xs[xs.length - 1], every: xs.length > 1 ? span / (xs.length - 1) : 0 };
  }).slice(0, 10);

  return (
    <div className="space-y-4">
      <FilterBar className="one-row">
        <Field label="Period"><Pills value={pick !== null ? ("__m" as Period) : period} onChange={(v) => inPlace(() => { setPeriod(v); setPick(null); })} options={PERIODS} /></Field>
        <Field label="Type"><Pills pinFirst value={type ?? "__all"} onChange={(v) => inPlace(() => setType(v === "__all" ? null : v))} options={[{ value: "__all", label: "All" }, ...typeOpts.map((t) => ({ value: t, label: t }))]} /></Field>
      </FilterBar>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 stagger">
        <div className="tile tint-living"><div className="kicker">{type ?? "All online"}{pick !== null ? ` · ${mon(trendMonths[pick])}` : ""}</div><div className="text-[24px] font-extrabold"><Money v={total} roll /></div><div className="text-[12px] text-muted">{txns.length} orders</div></div>
        <div className="tile tint-gold"><div className="kicker">In time</div><div className="text-[24px] font-extrabold">{timeLabel(k.days(total))}</div><div className="text-[12px] text-muted">of extra work</div></div>
        <div className="tile tint-fixed"><div className="kicker">Monthly average</div><div className="text-[24px] font-extrabold"><Money v={avg} roll /></div><div className="text-[12px] text-muted">last 5 full months</div></div>
        <div className={`tile ${byMonth[5] > avg * 1.2 ? "tint-bad" : "tint-ok"}`}><div className="kicker">This month</div><div className="text-[24px] font-extrabold"><Money v={byMonth[5]} roll /></div><div className="text-[12px] text-muted">{avg ? `${byMonth[5] >= avg ? "+" : "−"}${Math.abs(Math.round(((byMonth[5] - avg) / avg) * 100))}% vs usual` : "—"}</div></div>
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Month over month</h2>
        <div className="flex items-start justify-between gap-2 flex-wrap mb-4">
          <p className="text-[12.5px] text-muted">Stacked by platform. <b className="text-ink2">Click a month to filter the page to it</b>; click it again or the empty chart to go back. This month is not complete.</p>
          {pick !== null && <button className="chip h-7" data-on="true" onClick={() => inPlace(() => setPick(null))}>Showing {mon(trendMonths[pick])} only · clear</button>}
        </div>
        <MonthBars months={trendMonths.map(mon)} stacks={platStacks} colors={["#A9C4E8", "#9FD3B5", "#F2B8A8", "#F3D98B", "#C9B8E8", "#E3D8DE"]} fmt={short} picked={pick} onPick={(i) => inPlace(() => setPick(i))} />
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Where it goes</h2>
        <p className="text-[12.5px] text-muted mb-2">How often, how much, how recently{type ? ` · ${type} only` : ""}. Click a heading to sort.</p>
        <PlatTable rows={platRows} total={total} money={money} />
      </section>

      <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 items-stretch">
        <section className="card p-4 md:p-5 min-w-0">
          <h2 className="text-[16px] font-extrabold">What you buy online, by type</h2>
          <p className="text-[12.5px] text-muted mb-2">Tap a type to filter everything on this page.</p>
          <TypeBars rows={byType} total={allTotal} money={money} picked={type} onPick={(l) => inPlace(() => setType(type === l ? null : l))} />
        </section>
        <section className="card p-4 md:p-5 min-w-0">
          <h2 className="text-[16px] font-extrabold">Latest orders</h2>
          <p className="text-[12.5px] text-muted mb-1">What each one cost in time.</p>
          <div className="divide-y divide-[color:var(--glass-edge)]">
            {orders.map((t) => (
              <div key={t.id} className="row-hl flex items-center justify-between py-2.5 px-2 -mx-2 gap-3">
                <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{plat(k, t)}</div><div className="text-[12px] text-muted">{new Date(t.txn_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {shopType(t.merchant_raw)}</div></div>
                <div className="text-right shrink-0"><b className="num">{money(t.amount)}</b><div className="text-[12px] text-muted">{timeLabel(k.days(t.amount))} of work</div></div>
              </div>
            ))}
            {!orders.length && <p className="text-[13px] text-muted py-2">No online orders in this period.</p>}
          </div>
        </section>
      </div>

      <section className="card p-4 md:p-5 min-w-0">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-[16px] font-extrabold">{by === "store" ? "Store" : "Type"} by month</h2>
            <p className="text-[12.5px] text-muted">{by === "store" ? "Biggest stores first" : "Every type of online shopping"}{type ? ` · ${type} only` : ""}. Click a heading to sort by that month. Darker means more. Hover a cell for the detail.</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Pills size="sm" value={span} onChange={(v) => inPlace(() => setSpan(v))} options={[{ value: "3m", label: "Last 3 months" }, { value: "6m", label: "Last 6 months" }]} />
            <Pills size="sm" value={by} onChange={(v) => inPlace(() => setBy(v))} options={[{ value: "store", label: "Store" }, { value: "type", label: "Type" }]} />
          </div>
        </div>
        <div className="mt-3" style={{ minHeight: 320 }}>{heatRows.length ? <HeatTable key={by} rows={heatRows} months={heatMonths} money={short} full={money} unit="online spend" pinLast={by === "store" && storeAll.length > 15} /> : <p className="text-muted text-[14px]">No online orders in these months.</p>}</div>
      </section>
    </div>
  );
}

/* "Where it goes": sortable, with a share bar and order counts shaded by how often you order */
type PlatRow = { name: string; spent: number; orders: number; last: string; every: number };
function PlatTable({ rows, total, money }: { rows: PlatRow[]; total: number; money: (n: number) => string }) {
  type Key = "name" | "orders" | "spent" | "per" | "every" | "last";
  const [sort, setSort] = useState<[Key, 1 | -1]>(["spent", -1]);
  const val = (r: PlatRow, k: Key) => (k === "name" ? r.name : k === "orders" ? r.orders : k === "spent" ? r.spent : k === "per" ? r.spent / r.orders : k === "every" ? r.every || 1e9 : r.last);
  const list = [...rows].sort((a, b) => { const x = val(a, sort[0]), y = val(b, sort[0]); return sort[1] * (typeof x === "string" ? String(x).localeCompare(String(y)) : (x as number) - (y as number)); });
  const maxO = Math.max(1, ...rows.map((r) => r.orders));
  const th = (k: Key, label: string, right = true) => (
    <th className={right ? "text-right" : ""}><button type="button" className={`heat-th ${sort[0] === k ? "on" : ""}`} onClick={() => setSort(([k0, d]) => [k, k0 === k ? (d === 1 ? -1 : 1) : k === "name" ? 1 : -1])}>{label}{sort[0] === k ? (sort[1] === 1 ? " ▲" : " ▼") : ""}</button></th>
  );
  const COL = ["#C24F8B", "#6E5BC7", "#C9861A", "#2E9A68", "#3E86B5", "#D0543F", "#BDB3BC"];
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="ledger min-w-[680px]">
        <thead><tr>{th("name", "Platform", false)}<th className="w-[16%]"><button type="button" className={`heat-th ${sort[0] === "orders" ? "on" : ""}`} onClick={() => setSort(([k0, d]) => ["orders", k0 === "orders" ? (d === 1 ? -1 : 1) : -1])}>Orders{sort[0] === "orders" ? (sort[1] === 1 ? " ▲" : " ▼") : ""}</button></th>{th("spent", "Spent")}<th className="w-[22%]">Share</th>{th("per", "Per order")}{th("every", "Every")}{th("last", "Last")}</tr></thead>
        <tbody>
          {list.map((r) => { const i = rows.indexOf(r); const c = COL[i % COL.length]; const share = total ? r.spent / total : 0; return (
            <tr key={r.name}>
              <td className="font-semibold"><span className="inline-block w-2.5 h-2.5 rounded-[4px] mr-2 align-middle" style={{ background: `color-mix(in oklab, ${c} 70%, #fff)` }} />{r.name}</td>
              <td><div className="flex items-center gap-2"><span className="num font-bold w-7 text-right">{r.orders}</span><div className="flex-1 flex justify-center"><div className="h-2.5 rounded-full" style={{ width: `${Math.max(6, (r.orders / maxO) * 100)}%`, background: `color-mix(in oklab, ${c} 55%, #fff)` }} /></div></div></td>
              <td className="text-right num font-bold">{money(r.spent)}</td>
              <td><div className="flex items-center gap-2"><div className="h-2 flex-1 rounded-full overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 7%, transparent)" }}><div className="h-full rounded-full" style={{ width: `${Math.max(2, share * 100)}%`, background: `linear-gradient(90deg, color-mix(in oklab, ${c} 38%, #fff), color-mix(in oklab, ${c} 82%, #fff))` }} /></div><span className="num text-[12.5px] w-10 text-right">{Math.round(share * 100)}%</span></div></td>
              <td className="text-right num">{money(r.spent / r.orders)}</td>
              <td className="text-right num">{r.every ? `${r.every.toFixed(1)} d` : "—"}</td>
              <td className="text-right">{new Date(r.last).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</td>
            </tr>
          ); })}
          {!rows.length && <tr><td colSpan={7} className="text-muted">No online orders in this period.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/* "What you buy online, by type": one long horizontal bar per type, biggest first; tap one to filter the page */
function TypeBars({ rows, total, money, picked, onPick }: { rows: { label: string; value: number }[]; total: number; money: (n: number) => string; picked: string | null; onPick: (l: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const COL = ["#C24F8B", "#6E5BC7", "#C9861A", "#2E9A68", "#3E86B5", "#D0543F", "#BDB3BC", "#B8649E"];
  if (!rows.length) return <p className="text-[13px] text-muted">No online orders in this period.</p>;
  return (
    <div className="space-y-0.5">
      {rows.map((r, i) => { const c = COL[i % COL.length]; const on = picked === r.label; const share = total ? r.value / total : 0; return (
        <button key={r.label} type="button" onClick={() => onPick(r.label)} title={`${r.label}: ${money(r.value)} · ${(share * 100).toFixed(1)}%`}
          className={`row-hl w-full grid grid-cols-[minmax(84px,110px)_1fr_auto_40px] items-center gap-3 px-2 py-1.5 rounded-xl text-left text-[13.5px] ${on ? "bg-[color:var(--accent-soft)]" : ""}`} style={{ opacity: picked && !on ? 0.45 : 1 }}>
          <span className="truncate font-semibold">{r.label}</span>
          <span className="h-2.5 rounded-full overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 6%, transparent)" }}><span className="block h-full rounded-full bar-grow" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: `linear-gradient(90deg, color-mix(in oklab, ${c} 40%, #fff), color-mix(in oklab, ${c} 82%, #fff))` }} /></span>
          <b className="num text-[13px]">{money(r.value)}</b>
          <span className="num text-right text-muted text-[12.5px]">{Math.round(share * 100)}%</span>
        </button>
      ); })}
    </div>
  );
}
