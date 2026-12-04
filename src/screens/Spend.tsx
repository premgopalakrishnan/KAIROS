"use client";
/* Spend, Trends and Online shopping: the Nidhi money-desk views. Every number comes from the transactions; nothing is estimated. */
import { useMemo, useState } from "react";
import { addMonths, inr, monthLabel, monthOf, timeLabel } from "@/engine/budget";
import { lastMonths, recurring } from "@/engine/insights";
import type { Transaction } from "@/engine/types";
import { useKairos, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { Money, Pills, soft } from "@/ui/kit";
import { MonthBars } from "@/ui/charts";

type Period = "this" | "last" | "3m" | "6m";
const PERIODS: { value: Period; label: string }[] = [
  { value: "this", label: "This month" }, { value: "last", label: "Last month" }, { value: "3m", label: "Last 3 months" }, { value: "6m", label: "Last 6 months" },
];
const mon = (m: string) => monthLabel(m + "-01").split(" ")[0].slice(0, 3);
const PASTEL = ["#E8D9C4", "#C3D2D9", "#F1CBC0", "#C2BFDF", "#CFE6D6", "#EBCFE2", "#DCD6CF", "#F3E1B6", "#C9DCEB", "#E4C9C9"];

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

/* ---------- pastel treemap (slice and dice, like Nidhi's "What we own, by type") ---------- */
function Treemap({ rows, total, money }: { rows: { label: string; value: number }[]; total: number; money: (n: number) => string }) {
  const items = rows.filter((r) => r.value > 0).slice(0, 8);
  type Box = { label: string; value: number; x: number; y: number; w: number; h: number; c: string };
  const out: Box[] = [];
  const lay = (list: typeof items, x: number, y: number, w: number, h: number, vertical: boolean, ci: number) => {
    if (!list.length) return;
    if (list.length === 1) { out.push({ ...list[0], x, y, w, h, c: PASTEL[ci % PASTEL.length] }); return; }
    const sum = list.reduce((s, r) => s + r.value, 0);
    const f = list[0].value / sum;
    if (vertical) { out.push({ ...list[0], x, y, w: w * f, h, c: PASTEL[ci % PASTEL.length] }); lay(list.slice(1), x + w * f, y, w * (1 - f), h, !vertical, ci + 1); }
    else { out.push({ ...list[0], x, y, w, h: h * f, c: PASTEL[ci % PASTEL.length] }); lay(list.slice(1), x, y + h * f, w, h * (1 - f), !vertical, ci + 1); }
  };
  lay(items, 0, 0, 100, 100, true, 0);
  const [hv, setHv] = useState<string | null>(null);
  const hb = out.find((b) => b.label === hv);
  return (
    <div className="relative w-full h-[300px]" onMouseLeave={() => setHv(null)}>
      {out.map((b) => (
        <div key={b.label} className="absolute p-[3px]" onMouseEnter={() => setHv(b.label)}
          style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, transition: "left .5s var(--ease-out), top .5s var(--ease-out), width .5s var(--ease-out), height .5s var(--ease-out)" }}>
          <div className="w-full h-full rounded-2xl p-3 flex flex-col justify-end overflow-hidden" style={{ background: b.c, color: "#2A1530", animation: "rise .4s var(--ease-out) both", opacity: hv && hv !== b.label ? 0.55 : 1, transform: hv === b.label ? "scale(1.015)" : undefined, transition: "opacity .2s, transform .2s var(--ease-out), background-color .4s" }}>
            {b.w > 20 && b.h > 34 && <div className="text-[13px] font-semibold truncate">{b.label}</div>}
            {b.w > 14 && b.h > 24 && <div className="text-[16px] font-extrabold num truncate">{money(b.value)}</div>}
            {b.w > 8 && b.h > 12 && <div className="text-[12px] font-bold opacity-80">{total ? ((b.value / total) * 100).toFixed(1) : 0}%</div>}
          </div>
        </div>
      ))}
      {hb && (
        <div className="tip absolute z-30 px-3 py-2 text-[12px]" style={{ left: `min(${hb.x + hb.w / 2}%, calc(100% - 200px))`, top: `${Math.max(0, hb.y + hb.h / 2 - 12)}%`, width: 190 }}>
          <div className="font-extrabold text-[13px] truncate">{hb.label}</div>
          <div className="flex justify-between mt-0.5"><span className="num font-bold">{money(hb.value)}</span><span className="text-muted">{total ? ((hb.value / total) * 100).toFixed(1) : 0}% of spend</span></div>
        </div>
      )}
    </div>
  );
}

function Legend({ rows, total, money, onPick, picked }: { rows: { label: string; value: number }[]; total: number; money: (n: number) => string; onPick?: (l: string) => void; picked?: string | null }) {
  return (
    <div className="space-y-1">
      {rows.map((r, i) => (
        <button key={r.label} onClick={() => onPick?.(r.label)} className={`w-full grid grid-cols-[14px_1fr_auto_56px] items-center gap-3 px-2 py-2 rounded-xl text-left text-[14px] transition-colors ${picked === r.label ? "bg-[color:var(--accent-soft)]" : "hover:bg-[color:var(--glass-2)]"}`}>
          <span className="w-3.5 h-3.5 rounded-[5px]" style={{ background: PASTEL[i % PASTEL.length], border: "1px solid rgba(0,0,0,.06)" }} />
          <span className="truncate font-semibold">{r.label}</span>
          <b className="num">{money(r.value)}</b>
          <span className="text-right text-muted num text-[13px]">{total ? ((r.value / total) * 100).toFixed(1) : 0}%</span>
        </button>
      ))}
    </div>
  );
}

function Filters({ children }: { children: React.ReactNode }) {
  return <section className="card p-4 grid gap-4 md:grid-cols-2">{children}</section>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><div className="label mb-2">{label}</div>{children}</div>;
}

/* ================= Spend ================= */
export function SpendView() {
  const k = useKairos()!;
  const { eye } = useStore();
  const [period, setPeriod] = useState<Period>("this");
  const [bucket, setBucket] = useState<"all" | "living" | "planned" | "fixed">("all");
  const [cat, setCat] = useState<string | null>(null);
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  const months = periodMonths(k.today, period);
  const txns = spendTxns(k, months).filter((t) => bucket === "all" || k.bucketOf(t) === bucket);
  const total = txns.reduce((s, t) => s + t.amount, 0);
  const byCat = group(txns, (t) => k.categoryName(t), (t) => t.amount);
  const inCat = cat ? txns.filter((t) => k.categoryName(t) === cat) : txns;
  const byMerchant = group(inCat, (t) => k.merchantName(t), (t) => t.amount).slice(0, 10);
  const online = txns.filter(isOnline).reduce((s, t) => s + t.amount, 0);
  const budget = (bucket === "all" ? k.totals.living + k.totals.planned + k.totals.fixed : k.totals[bucket]) * months.length;
  const short = (n: number) => (eye ? "₹••" : n >= 100000 ? `₹${(n / 100000).toFixed(2)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(1)}k` : `₹${Math.round(n)}`);
  const six = lastMonths(k.today, 6);
  const sixT = spendTxns(k, six).filter((t) => bucket === "all" || k.bucketOf(t) === bucket);
  const stackRows = (["living", "planned", "fixed", "unsorted"] as const).filter((b) => bucket === "all" || bucket === b).map((b) => ({ label: b === "living" ? "Daily living" : b === "planned" ? "Planned extras" : b === "fixed" ? "Fixed" : "Not sorted yet", values: six.map((m) => sixT.filter((t) => (b === "unsorted" ? !["living", "planned", "fixed"].includes(k.bucketOf(t)) : k.bucketOf(t) === b) && monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0)) })).filter((r) => r.values.some((v) => v > 0));
  const mTot = six.map((_, i) => stackRows.reduce((s, r) => s + r.values[i], 0));
  const fullMonths = 5, avgFull = mTot.slice(0, 5).reduce((a, b) => a + b, 0) / fullMonths;
  const change = mTot[3] ? (mTot[4] - mTot[3]) / mTot[3] : 0;
  return (
    <div className="space-y-4">
      <header className="rise">
        <div className="kicker">Where the money went</div>
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Spend</h1>
      </header>
      <Filters>
        <Field label="Period"><Pills value={period} onChange={(v) => soft(() => { setPeriod(v); setCat(null); })} options={PERIODS} /></Field>
        <Field label="Bucket"><Pills value={bucket} onChange={(v) => soft(() => { setBucket(v); setCat(null); })} options={[{ value: "all", label: "All" }, { value: "living", label: "Daily living" }, { value: "planned", label: "Planned" }, { value: "fixed", label: "Fixed" }]} /></Field>
      </Filters>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 stagger">
        <div className="tile tint-living"><div className="kicker">Spent · {PERIODS.find((x) => x.value === period)?.label}</div><div className="text-[24px] font-extrabold"><Money v={total} roll /></div><div className="text-[12px] text-muted">{txns.length} payments · {timeLabel(k.days(total))} of work</div></div>
        <div className="tile tint-fixed"><div className="kicker">Average a month</div><div className="text-[24px] font-extrabold"><Money v={avgFull} roll /></div><div className="text-[12px] text-muted">last {fullMonths} full months</div></div>
        <div className={`tile ${change > 0 ? "tint-bad" : "tint-ok"}`}><div className="kicker">Change</div><div className={`text-[24px] font-extrabold ${change > 0 ? "t-bad" : "t-ok"}`}>{change > 0 ? "▲" : "▼"} {Math.abs(Math.round(change * 100))}%</div><div className="text-[12px] text-muted">last month vs the month before</div></div>
        <div className="tile tint-gold"><div className="kicker">Budget used</div><div className="text-[24px] font-extrabold">{budget ? Math.round((total / budget) * 100) : 0}%</div><div className="text-[12px] text-muted">of <Money v={budget} short /> · online <Money v={online} short /></div></div>
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Month over month</h2>
        <p className="text-[12.5px] text-muted mb-4">Spend stacked by bucket · the chip shows the change from the month before · this month is not complete.</p>
        <MonthBars months={six.map(mon)} stacks={stackRows} colors={["#C24F8B", "#C9861A", "#6E5BC7", "#BDB3BC"]} fmt={short} />
      </section>

      <section className="card p-4 md:p-5">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <div><h2 className="text-[16px] font-extrabold">By category</h2><p className="text-[12.5px] text-muted">Tap a category to see its merchants.</p></div>
          <div className="text-[14px]">Spent <b className="text-[22px] font-extrabold ml-1"><Money v={total} /></b></div>
        </div>
        <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr] mt-3 items-start">
          {byCat.length ? <Treemap rows={byCat} total={total} money={money} /> : <p className="text-muted text-[14px] py-10 text-center">Nothing spent in this period.</p>}
          <Legend rows={byCat} total={total} money={money} picked={cat} onPick={(l) => soft(() => setCat(cat === l ? null : l))} />
        </div>
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">{cat ? `${cat}: where you spent` : "Where you spent, by merchant"}</h2>
        <p className="text-[12.5px] text-muted mb-3">{cat ? "Tap the category again to see everything." : "The ten places most of the money went, and what each cost in time."}</p>
        <MerchantBars rows={byMerchant} money={money} k={k} />
      </section>
    </div>
  );
}

function MerchantBars({ rows, money, k }: { rows: { label: string; value: number }[]; money: (n: number) => string; k: Kairos }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-[13px] text-muted">Nothing here yet.</p>;
  return (
    <div className="grid gap-x-8 gap-y-2.5 md:grid-cols-2">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex justify-between text-[13.5px]"><span className="truncate pr-2 font-semibold">{r.label}</span><span className="num"><b>{money(r.value)}</b> <span className="text-muted text-[12px]">· {timeLabel(k.days(r.value))}</span></span></div>
          <div className="bar mt-1.5" style={{ "--tint": "var(--accent)" } as React.CSSProperties}><b style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

/* ---------- heat table: rows by month, shaded like Nidhi's Trends ---------- */
function HeatTable({ rows, months, money, onCell }: { rows: { label: string; values: number[] }[]; months: string[]; money: (n: number) => string; onCell?: (label: string, m: string) => void }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="ledger heat min-w-[640px]">
        <thead><tr><th>Name</th>{months.map((m) => <th key={m} className="text-right">{mon(m)} {m.slice(2, 4)}</th>)}<th className="text-right">Total</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="font-semibold whitespace-nowrap max-w-[220px] truncate">{r.label}</td>
              {r.values.map((v, i) => {
                const f = v / max;
                return (
                  <td key={i} title={v ? `${r.label} · ${mon(months[i])} ${months[i].slice(0, 4)}: ${money(v)}` : undefined} onClick={() => v && onCell?.(r.label, months[i])} className={`cell text-right num text-[13px] font-semibold ${v && onCell ? "cursor-pointer" : ""}`}
                    style={{ background: v ? `color-mix(in oklab, #7C78C8 ${Math.round(8 + f * 62)}%, transparent)` : undefined, color: f > 0.55 ? "#fff" : undefined }}>
                    {v ? money(v) : <span className="text-muted">·</span>}
                  </td>
                );
              })}
              <td className="text-right num font-extrabold">{money(r.values.reduce((a, b) => a + b, 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ================= Trends ================= */
export function TrendsPage() {
  const k = useKairos()!;
  const { eye } = useStore();
  const [by, setBy] = useState<"category" | "merchant">("merchant");
  const [span, setSpan] = useState<"3m" | "6m">("6m");
  const [bucket, setBucket] = useState<"all" | "living" | "planned">("all");
  const money = (n: number) => (eye ? "₹••" : inr(n));
  const short = (n: number) => (eye ? "₹••" : n >= 100000 ? `₹${(n / 100000).toFixed(2)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(1)}k` : `₹${Math.round(n)}`);
  const months = lastMonths(k.today, span === "3m" ? 3 : 6);
  const txns = spendTxns(k, months).filter((t) => bucket === "all" || k.bucketOf(t) === bucket);
  const rows = useMemo(() => {
    const key = (t: Transaction) => (by === "category" ? k.categoryName(t) : k.merchantName(t));
    const m = new Map<string, number[]>();
    for (const t of txns) { const r = m.get(key(t)) ?? months.map(() => 0); r[months.indexOf(monthOf(t.txn_date))] += t.amount; m.set(key(t), r); }
    return [...m.entries()].map(([label, values]) => ({ label, values }))
      .sort((a, b) => b.values[b.values.length - 1] - a.values[a.values.length - 1] || b.values.reduce((x, y) => x + y, 0) - a.values.reduce((x, y) => x + y, 0)).slice(0, 25);
  }, [txns, by, months, k]);

  // monthly living vs target
  const living = new Set(k.lines.filter((l) => l.bucket === "living").map((l) => l.id));
  const six = lastMonths(k.today, 6);
  const totals = six.map((m) => (k.txns as Transaction[]).filter((t) => t.direction === "debit" && t.category_id && living.has(t.category_id) && monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0));
  const target = k.totals.living, maxT = Math.max(target, ...totals, 1);
  const skipIds = new Set(k.lines.filter((l) => l.bucket === "savings" || /emi|loan/i.test(l.name)).map((l) => l.id));
  const rec = recurring(k.txns as never, k.today, (x) => !x.category_id || skipIds.has(x.category_id));

  return (
    <div className="space-y-4">
      <header className="rise">
        <div className="kicker">Month by month</div>
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Trends</h1>
      </header>
      <Filters>
        <Field label="Period"><Pills value={span} onChange={(v) => soft(() => setSpan(v))} options={[{ value: "3m", label: "Last 3 months" }, { value: "6m", label: "Last 6 months" }]} /></Field>
        <Field label="Bucket"><Pills value={bucket} onChange={(v) => soft(() => setBucket(v))} options={[{ value: "all", label: "All spend" }, { value: "living", label: "Daily living" }, { value: "planned", label: "Planned extras" }]} /></Field>
      </Filters>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] items-stretch">
        <section className="card p-4 md:p-5 flex flex-col">
          <h2 className="text-[16px] font-extrabold">Daily living against target</h2>
          <p className="text-[12.5px] text-muted">The dashed line is your monthly target of {money(target)}. Red months went over. This month is still running.</p>
          <div className="relative flex-1 min-h-[200px] mt-6 flex items-end gap-3">
            <div className="absolute left-0 right-0 border-t-2 border-dashed" style={{ bottom: `${(target / maxT) * 100}%`, borderColor: "var(--t-living)" }} />
            {totals.map((v, i) => (
              <div key={six[i]} className="flex-1 flex flex-col items-center justify-end h-full">
                <div className="text-[11.5px] font-bold num mb-1">{short(v)}</div>
                <div className="w-full max-w-[56px] rounded-t-xl" style={{ height: `${(v / maxT) * 100}%`, background: v > target ? "linear-gradient(180deg, #D9534F, #F0A6A0)" : "linear-gradient(180deg, #8E5A86, #D7B3CF)", transformOrigin: "bottom", animation: `growY .6s var(--ease-out) ${i * 40}ms both`, opacity: i === totals.length - 1 ? 0.65 : 1 }} />
                <div className="text-[11.5px] text-muted mt-1.5">{mon(six[i])}</div>
              </div>
            ))}
          </div>
        </section>
        <section className="card p-4 md:p-5">
          <h2 className="text-[16px] font-extrabold">Recurring charges</h2>
          <p className="text-[12.5px] text-muted">Charges that come back every month. A price rise is flagged.</p>
          <div className="mt-2 divide-y divide-[color:var(--glass-edge)]">
            {rec.slice(0, 8).map((r) => (
              <div key={r.name} className="flex items-center justify-between py-2.5 text-[14px]">
                <span className="truncate font-semibold">{r.name}</span>
                <span className="flex items-center gap-2 shrink-0">{r.rose && <span className="pill p-warn">up {money(r.rose)}</span>}<b className="num">{money(r.monthly)}</b></span>
              </div>
            ))}
            {!rec.length && <p className="text-[13px] text-muted py-2">Nothing recurring yet.</p>}
          </div>
        </section>
      </div>

      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <h2 className="text-[16px] font-extrabold">{by === "merchant" ? "Merchant" : "Category"} by month</h2>
            <p className="text-[12.5px] text-muted">Your {rows.length} biggest {by === "merchant" ? "merchants" : "categories"} in this period · sorted by the latest month, highest first · darker means more.</p>
          </div>
          <Pills size="sm" value={by} onChange={(v) => soft(() => setBy(v))} options={[{ value: "category", label: "Category" }, { value: "merchant", label: "Merchant" }]} />
        </div>
        {rows.length ? <HeatTable rows={rows} months={months} money={short} /> : <p className="text-muted text-[14px]">Nothing spent in this period.</p>}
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
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  const short = (n: number) => (eye ? "₹••" : n >= 100000 ? `₹${(n / 100000).toFixed(2)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(1)}k` : `₹${Math.round(n)}`);
  const months = periodMonths(k.today, period);
  const all = spendTxns(k, months).filter(isOnline);
  const txns = type ? all.filter((t) => shopType(t.merchant_raw) === type) : all;
  const total = txns.reduce((s, t) => s + t.amount, 0);
  const byType = group(all, (t) => shopType(t.merchant_raw), (t) => t.amount);
  const allTotal = all.reduce((s, t) => s + t.amount, 0);
  const six = lastMonths(k.today, 6);
  const sixOnline = spendTxns(k, six).filter(isOnline);
  const byMonth = six.map((m) => sixOnline.filter((t) => monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0));
  const avg = byMonth.slice(0, -1).reduce((a, b) => a + b, 0) / 5 || 0;
  const storeRows = group(sixOnline, (t) => plat(k, t), (t) => t.amount).slice(0, 15)
    .map((r) => ({ label: r.label, values: six.map((m) => sixOnline.filter((t) => plat(k, t) === r.label && monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0)) }));
  const orders = [...txns].sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1)).slice(0, 8);
  const sixF = type ? sixOnline.filter((t) => shopType(t.merchant_raw) === type) : sixOnline;
  const top5 = group(sixF, (t) => plat(k, t), (t) => t.amount).slice(0, 5).map((r) => r.label);
  const platStacks = [...top5, "Other"].map((p) => ({ label: p, values: six.map((m) => sixF.filter((t) => monthOf(t.txn_date) === m && (p === "Other" ? !top5.includes(plat(k, t)) : plat(k, t) === p)).reduce((s, t) => s + t.amount, 0)) })).filter((r) => r.values.some((v) => v > 0));
  const platRows = group(txns, (t) => plat(k, t), (t) => t.amount).map((r) => {
    const xs = txns.filter((t) => plat(k, t) === r.label).map((t) => t.txn_date).sort();
    const span = xs.length > 1 ? (new Date(xs[xs.length - 1]).getTime() - new Date(xs[0]).getTime()) / 864e5 : 0;
    return { name: r.label, spent: r.value, orders: xs.length, last: xs[xs.length - 1], every: xs.length > 1 ? span / (xs.length - 1) : 0 };
  }).slice(0, 10);

  return (
    <div className="space-y-4">
      <header className="rise">
        <div className="kicker">The spend that grows quietly</div>
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Online shopping</h1>
      </header>
      <Filters>
        <Field label="Period"><Pills value={period} onChange={(v) => soft(() => { setPeriod(v); setType(null); })} options={PERIODS} /></Field>
        <Field label="Type">
          <div className="flex flex-wrap gap-1.5">
            <button className="chip" data-on={!type} onClick={() => soft(() => setType(null))}>All</button>
            {byType.slice(0, 7).map((t) => <button key={t.label} className="chip" data-on={type === t.label} onClick={() => soft(() => setType(type === t.label ? null : t.label))}>{t.label}</button>)}
          </div>
        </Field>
      </Filters>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 stagger">
        <div className="tile tint-living"><div className="kicker">{type ?? "All online"}</div><div className="text-[24px] font-extrabold"><Money v={total} roll /></div><div className="text-[12px] text-muted">{txns.length} orders</div></div>
        <div className="tile tint-gold"><div className="kicker">In time</div><div className="text-[24px] font-extrabold">{timeLabel(k.days(total))}</div><div className="text-[12px] text-muted">of extra work</div></div>
        <div className="tile tint-fixed"><div className="kicker">Monthly average</div><div className="text-[24px] font-extrabold"><Money v={avg} roll /></div><div className="text-[12px] text-muted">last 5 full months</div></div>
        <div className={`tile ${byMonth[5] > avg * 1.2 ? "tint-bad" : "tint-ok"}`}><div className="kicker">This month</div><div className="text-[24px] font-extrabold"><Money v={byMonth[5]} roll /></div><div className="text-[12px] text-muted">{avg ? `${byMonth[5] >= avg ? "+" : "−"}${Math.abs(Math.round(((byMonth[5] - avg) / avg) * 100))}% vs usual` : "—"}</div></div>
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Month over month</h2>
        <p className="text-[12.5px] text-muted mb-4">Stacked by platform · the chip shows the change from the month before · this month is not complete.</p>
        <MonthBars months={six.map(mon)} stacks={platStacks} colors={["#A9C4E8", "#9FD3B5", "#F2B8A8", "#F3D98B", "#C9B8E8", "#E3D8DE"]} fmt={short} />
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Where it goes</h2>
        <p className="text-[12.5px] text-muted mb-2">How often, how much, how recently{type ? ` · ${type} only` : ""}.</p>
        <div className="overflow-x-auto -mx-1">
          <table className="ledger min-w-[640px]">
            <thead><tr><th>Platform</th><th className="text-right">Orders</th><th className="text-right">Spent</th><th className="text-right">Share</th><th className="text-right">Per order</th><th className="text-right">Every</th><th className="text-right">Last</th></tr></thead>
            <tbody>
              {platRows.map((r, i) => (
                <tr key={r.name}>
                  <td className="font-semibold"><span className="inline-block w-2.5 h-2.5 rounded-[4px] mr-2 align-middle" style={{ background: ["#A9C4E8", "#9FD3B5", "#F2B8A8", "#F3D98B", "#C9B8E8"][i] ?? "#E3D8DE" }} />{r.name}</td>
                  <td className="text-right num">{r.orders}</td><td className="text-right num font-bold">{money(r.spent)}</td>
                  <td className="text-right num">{total ? Math.round((r.spent / total) * 100) : 0}%</td><td className="text-right num">{money(r.spent / r.orders)}</td>
                  <td className="text-right num">{r.every ? `${r.every.toFixed(1)} d` : "—"}</td><td className="text-right">{new Date(r.last).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</td>
                </tr>
              ))}
              {!platRows.length && <tr><td colSpan={7} className="text-muted">No online orders in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2 items-stretch">
        <section className="card p-4 md:p-5">
          <h2 className="text-[16px] font-extrabold">What you buy online, by type</h2>
          <p className="text-[12.5px] text-muted mb-2">Tap a type to filter everything on this page.</p>
          <Legend rows={byType} total={allTotal} money={money} picked={type} onPick={(l) => soft(() => setType(type === l ? null : l))} />
        </section>
        <section className="card p-4 md:p-5">
          <h2 className="text-[16px] font-extrabold">Latest orders</h2>
          <p className="text-[12.5px] text-muted mb-1">What each one cost in time.</p>
          <div className="divide-y divide-[color:var(--glass-edge)]">
            {orders.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-2.5 gap-3">
                <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{plat(k, t)}</div><div className="text-[12px] text-muted">{new Date(t.txn_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {shopType(t.merchant_raw)}</div></div>
                <div className="text-right shrink-0"><b className="num">{money(t.amount)}</b><div className="text-[12px] text-muted">{timeLabel(k.days(t.amount))} of work</div></div>
              </div>
            ))}
            {!orders.length && <p className="text-[13px] text-muted py-2">No online orders in this period.</p>}
          </div>
        </section>
      </div>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">Store by month</h2>
        <p className="text-[12.5px] text-muted mb-3">Six months, biggest stores first · darker means more.</p>
        {storeRows.length ? <HeatTable rows={storeRows} months={six} money={short} /> : <p className="text-muted text-[14px]">No online orders yet.</p>}
      </section>
    </div>
  );
}
