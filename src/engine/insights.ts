/* Trends and online-shopping views. Pure functions over transactions and budget lines. */
import { addMonths, monthOf, type BudgetCategory, type Txn } from "./budget";

export interface NamedTxn extends Txn { merchant_raw: string | null; online?: boolean | null }

export function lastMonths(today: string, n: number) {
  return Array.from({ length: n }, (_, i) => addMonths(today, -(n - 1 - i)).slice(0, 7));
}

/** Spend per category per month, for the heat map. */
export function categoryByMonth(lines: BudgetCategory[], txns: Txn[], months: string[]) {
  const idx = new Map(months.map((m, i) => [m, i]));
  const rows = lines.map((c) => ({ cat: c, values: months.map(() => 0) }));
  const byId = new Map(rows.map((r) => [r.cat.id, r]));
  for (const t of txns) {
    if (t.direction !== "debit" || !t.category_id) continue;
    const i = idx.get(monthOf(t.txn_date)); const r = byId.get(t.category_id);
    if (i === undefined || !r) continue;
    r.values[i] += t.amount;
  }
  return rows;
}

const clean = (s: string | null) => (s ?? "").replace(/\(.*?\)/g, "").replace(/[:].*$/, "").trim().toLowerCase();

/** Charges that come back every month at about the same amount, and any that went up. */
export function recurring(txns: NamedTxn[], today: string, skip: (t: NamedTxn) => boolean = () => false) {
  const months = lastMonths(addMonths(today, -1), 4); // last four complete months
  const by = new Map<string, { name: string; amounts: Map<string, number>; counts: Map<string, number> }>();
  for (const t of txns) {
    if (t.direction !== "debit" || skip(t)) continue;
    const m = monthOf(t.txn_date); if (!months.includes(m)) continue;
    const key = clean(t.merchant_raw); if (!key) continue;
    const e = by.get(key) ?? { name: (t.merchant_raw ?? "").replace(/\(.*?\)/g, "").trim(), amounts: new Map(), counts: new Map() };
    e.amounts.set(m, (e.amounts.get(m) ?? 0) + t.amount);
    e.counts.set(m, (e.counts.get(m) ?? 0) + 1);
    by.set(key, e);
  }
  const out: { name: string; monthly: number; rose: number | null }[] = [];
  for (const e of by.values()) {
    const vals = months.map((m) => e.amounts.get(m)).filter((v): v is number => v !== undefined);
    if (vals.length < 3 || [...e.counts.values()].some((c) => c > 1)) continue; // one charge a month, most months
    const lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi / lo > 1.35) continue; // not steady enough to call it a recurring charge
    const last = vals[vals.length - 1], prev = vals[vals.length - 2];
    out.push({ name: e.name, monthly: last, rose: last > prev * 1.08 ? last - prev : null });
  }
  return out.sort((a, b) => Number(!!b.rose) - Number(!!a.rose) || b.monthly - a.monthly);
}

const TYPES: [string, RegExp][] = [
  ["Gadgets", /phone|headphone|laptop|earbud|charger|tv|croma|electronic|air fryer|mixer|watch/i],
  ["Clothes", /myntra|ajio|shirt|dress|shoe|cloth|fashion|zara|h&m/i],
  ["Home", /home|kitchen|ikea|pepperfry|decor|furniture|urban ladder|bedsheet/i],
  ["Gifts", /gift|toy|firstcry/i],
  ["Sports", /decathlon|sport|fitness|cult/i],
];
export const typeOf = (s: string | null) => TYPES.find(([, r]) => r.test(s ?? ""))?.[0] ?? "Other";

/** Online shopping: where, what and when. */
export function onlineView(txns: NamedTxn[], lines: BudgetCategory[], today: string, n = 6) {
  const shopIds = new Set(lines.filter((c) => c.bucket === "living" && /shop/i.test(c.name)).map((c) => c.id));
  const months = lastMonths(today, n);
  const online = txns.filter((t) => t.direction === "debit" && t.online && t.category_id && shopIds.has(t.category_id) && months.includes(monthOf(t.txn_date)));
  const sum = (key: (t: NamedTxn) => string, xs = online) => {
    const m = new Map<string, number>();
    for (const t of xs) m.set(key(t), (m.get(key(t)) ?? 0) + t.amount);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  };
  const store = (t: NamedTxn) => (t.merchant_raw ?? "Unknown").replace(/\(.*?\)|:.*$/g, "").trim();
  const thisMonth = online.filter((t) => monthOf(t.txn_date) === months[months.length - 1]);
  const byMonth = months.map((m) => ({ label: m, value: online.filter((t) => monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0) }));
  const avg = byMonth.slice(0, -1).reduce((s, x) => s + x.value, 0) / Math.max(1, byMonth.length - 1);
  return {
    total: online.reduce((s, t) => s + t.amount, 0),
    thisMonth: thisMonth.reduce((s, t) => s + t.amount, 0),
    avg,
    byStore: sum(store).slice(0, 8),
    byType: sum((t) => typeOf(t.merchant_raw)),
    byMonth,
    spikes: byMonth.filter((x) => avg > 0 && x.value > avg * 1.5).map((x) => x.label),
  };
}
