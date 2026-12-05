/*
 * Kairos budget engine (v2, Hackathon Batch 30 product note).
 * Pure functions only. Every number on screen comes from here, with the formula that made it.
 *
 *   free daily earning = (expected income − fixed commitments) ÷ 30
 *   extra days of work = amount ÷ free daily earning
 *   time banked        = (savings before Kairos + money put into Savings since) ÷ free daily earning
 *   safe to spend today = (Daily living target − Daily living spent this month) ÷ days left in the month
 */
import type { Explained } from "./types";

export type BudgetBucket = "fixed" | "savings" | "planned" | "living";
export const BUCKETS: BudgetBucket[] = ["fixed", "savings", "planned", "living"];
export const BUCKET_LABEL: Record<BudgetBucket, string> = {
  fixed: "Fixed commitments",
  savings: "Savings and investments",
  planned: "Planned extras",
  living: "Daily living",
};
export const BUCKET_HINT: Record<BudgetBucket, string> = {
  fixed: "Same every month. Goes out first.",
  savings: "Becomes time banked.",
  planned: "Costs that do not come every month. A share is parked each month.",
  living: "Changes with your choices. This is where budget control happens.",
};

export interface BudgetCategory {
  id: string;
  name: string;
  bucket: string; // BudgetBucket for budget lines; "income" / "transfer" / legacy values otherwise
  monthly_target: number;
  annual_amount: number | null;
  due_month: number | null;
  due_day: number | null;
}

export interface Stream {
  id: string;
  kind: string;
  label: string | null;
  amount_monthly: number;
  payday: number | null; // expected day of month
}

export interface Txn {
  id: string;
  txn_date: string; // YYYY-MM-DD
  amount: number;
  direction: "debit" | "credit";
  category_id: string | null;
  income_source_id?: string | null;
  needs_sort?: boolean;
}

/* ---------- dates ---------- */
const dt = (s: string) => new Date(s + "T00:00:00Z");
export const monthOf = (s: string) => s.slice(0, 7);
export function daysInMonth(s: string) {
  const t = dt(s);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
}
export function dayOfMonth(s: string) { return dt(s).getUTCDate(); }
/** Days left in the month, counting today. */
export function daysLeft(today: string) { return daysInMonth(today) - dayOfMonth(today) + 1; }
export function monthNum(s: string) { return dt(s).getUTCMonth() + 1; }
export function addMonths(s: string, n: number) {
  const t = dt(s);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + n, 1)).toISOString().slice(0, 10);
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (m: number) => MONTHS[(m - 1 + 12) % 12];
export function monthLabel(s: string) { const t = dt(s); return `${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`; }

/* ---------- money formatting (Indian grouping) ---------- */
export function inr(n: number): string {
  const v = Math.round(Math.abs(n));
  const s = String(v);
  const out = s.length <= 3 ? s : s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(-3);
  return (n < 0 ? "−" : "") + "₹" + out;
}

/* ---------- time: picks its own unit ---------- */
/**
 * Days under 14 stay days; up to 59 days show weeks; up to a year, months and days; beyond, years and months.
 * 11 → "11 days", 30 → "4 weeks 2 days", 132 → "4 months 12 days", 820 → "2 years 3 months".
 */
export function timeLabel(days: number | null | undefined, opts: { short?: boolean } = {}): string {
  if (days == null || !isFinite(days)) return "—";
  if (Math.abs(days) < 0.5) return opts.short ? "<1d" : "under a day";
  const d = Math.round(Math.abs(days));
  const p = (n: number, one: string, many: string, s: string) => (opts.short ? `${n}${s}` : `${n} ${n === 1 ? one : many}`);
  const join = (a: string, b: string | null) => (b ? `${a} ${b}` : a);
  if (d < 14) return p(d, "day", "days", "d");
  if (d < 60) { const w = Math.floor(d / 7), r = d % 7; return join(p(w, "week", "weeks", "w"), r ? p(r, "day", "days", "d") : null); }
  if (d < 365) { const m = Math.floor(d / 30), r = d % 30; return join(p(m, "month", "months", "m"), r ? p(r, "day", "days", "d") : null); }
  const y = Math.floor(d / 365), r = Math.floor((d % 365) / 30);
  return join(p(y, "year", "years", "y"), r ? p(r, "month", "months", "m") : null);
}

/* ---------- targets ---------- */
/** The monthly share of a line. A planned extra with a yearly amount parks one twelfth each month. */
export function monthlyShare(c: BudgetCategory): number {
  if (c.bucket === "planned" && c.annual_amount) return Math.round(c.annual_amount / 12);
  return c.monthly_target || 0;
}

export const isBudgetBucket = (b: string): b is BudgetBucket => (BUCKETS as string[]).includes(b);

export function expectedIncome(streams: Stream[]): Explained<number> {
  const value = streams.reduce((s, x) => s + (x.amount_monthly || 0), 0);
  return { value, formula: "sum of expected monthly income streams", inputs: Object.fromEntries(streams.map((s) => [s.label || s.kind, s.amount_monthly])) };
}

export function bucketTotals(cats: BudgetCategory[]) {
  const t: Record<BudgetBucket, number> = { fixed: 0, savings: 0, planned: 0, living: 0 };
  for (const c of cats) if (isBudgetBucket(c.bucket)) t[c.bucket] += monthlyShare(c);
  return t;
}

export function freeDailyEarning(income: number, fixed: number): Explained<number> {
  const value = Math.max(0, (income - fixed) / 30);
  return { value, formula: "(expected income − fixed commitments) ÷ 30", inputs: { income, fixed } };
}

export function extraDays(amount: number, fde: number): Explained<number | null> {
  const value = fde > 0 ? amount / fde : null;
  return { value, formula: "amount ÷ free daily earning", inputs: { amount, freeDailyEarning: Math.round(fde) } };
}

/** Suggested split of what is left after fixed commitments: 40% savings, 7% planned extras, the rest daily living. */
export function suggestSplit(income: number, fixed: number) {
  const left = Math.max(0, income - fixed);
  const savings = Math.round((left * 0.37) / 500) * 500;
  const planned = Math.round((left * 0.085) / 500) * 500;
  return { savings, planned, living: left - savings - planned, left };
}

/* ---------- the month ---------- */
export interface LineStatus {
  cat: BudgetCategory;
  bucket: BudgetBucket;
  target: number;
  spent: number;
  left: number;
  pct: number; // 0..∞
  state: "ok" | "near" | "over";
  pace: number; // spent ÷ expected-by-today (living only)
}

export function monthStatus(cats: BudgetCategory[], txns: Txn[], today: string) {
  const m = monthOf(today);
  const lines = cats.filter((c) => isBudgetBucket(c.bucket));
  const spentBy = new Map<string, number>();
  for (const t of txns) {
    if (t.direction !== "debit" || monthOf(t.txn_date) !== m || !t.category_id) continue;
    spentBy.set(t.category_id, (spentBy.get(t.category_id) ?? 0) + t.amount);
  }
  const frac = dayOfMonth(today) / daysInMonth(today);
  const status: LineStatus[] = lines.map((c) => {
    const target = monthlyShare(c);
    const spent = spentBy.get(c.id) ?? 0;
    const pct = target > 0 ? spent / target : spent > 0 ? 9.99 : 0;
    const pace = target > 0 && frac > 0 ? spent / (target * frac) : 0;
    const state: LineStatus["state"] = pct > 1 ? "over" : pct >= 0.8 ? "near" : "ok";
    return { cat: c, bucket: c.bucket as BudgetBucket, target, spent, left: target - spent, pct, state, pace };
  });
  const by = (b: BudgetBucket) => status.filter((s) => s.bucket === b);
  const sum = (xs: LineStatus[], k: "target" | "spent") => xs.reduce((s, x) => s + x[k], 0);
  const buckets = Object.fromEntries(BUCKETS.map((b) => {
    const xs = by(b);
    const target = sum(xs, "target"), spent = sum(xs, "spent");
    return [b, { target, spent, left: target - spent, pct: target ? spent / target : 0, lines: xs }];
  })) as Record<BudgetBucket, { target: number; spent: number; left: number; pct: number; lines: LineStatus[] }>;
  const unbudgeted = txns.filter((t) => t.direction === "debit" && monthOf(t.txn_date) === m && t.category_id && !lines.some((c) => c.id === t.category_id)).reduce((s, t) => s + t.amount, 0);
  return { lines: status, buckets, unbudgeted, dayFrac: frac };
}

export function safeToSpendToday(living: { target: number; spent: number }, today: string): Explained<number> {
  const left = Math.max(0, living.target - living.spent);
  const days = daysLeft(today);
  return { value: Math.floor(left / days), formula: "(Daily living target − spent this month) ÷ days left", inputs: { target: living.target, spent: Math.round(living.spent), daysLeft: days } };
}

/* ---------- income ---------- */
export interface StreamStatus {
  stream: Stream;
  received: number;
  dueDay: number;
  state: "received" | "due" | "late";
}
/** Which expected income has landed this month. A stream is late once its expected day has passed with nothing in. */
export function incomeStatus(streams: Stream[], txns: Txn[], today: string): StreamStatus[] {
  const m = monthOf(today);
  const day = dayOfMonth(today);
  return streams.map((s) => {
    const received = txns.filter((t) => t.direction === "credit" && t.income_source_id === s.id && monthOf(t.txn_date) === m).reduce((a, t) => a + t.amount, 0);
    const dueDay = Math.min(s.payday ?? 1, daysInMonth(today));
    const state: StreamStatus["state"] = received > 0 ? "received" : day > dueDay ? "late" : "due";
    return { stream: s, received, dueDay, state };
  });
}

/* ---------- time banked ---------- */
export function timeBanked(opts: {
  bankedStart: number; trackingSince: string | null; txns: Txn[]; savingsIds: Set<string>; fde: number; today: string;
}) {
  const { bankedStart, trackingSince, txns, savingsIds, fde, today } = opts;
  const m = monthOf(today);
  let put = 0, thisMonth = 0;
  for (const t of txns) {
    if (t.direction !== "debit" || !t.category_id || !savingsIds.has(t.category_id)) continue;
    if (trackingSince && t.txn_date < trackingSince) continue;
    put += t.amount;
    if (monthOf(t.txn_date) === m) thisMonth += t.amount;
  }
  const saved = bankedStart + put;
  const days = fde > 0 ? saved / fde : 0;
  return {
    saved,
    days: { value: days, formula: "(savings before Kairos + money put into Savings) ÷ free daily earning", inputs: { before: bankedStart, putIn: Math.round(put), freeDailyEarning: Math.round(fde) } } as Explained<number>,
    thisMonth,
    thisMonthDays: fde > 0 ? thisMonth / fde : 0,
  };
}

/* ---------- planned extras ---------- */
/** How much of a planned extra is parked so far for its next due month. */
export function plannedPot(c: BudgetCategory, today: string) {
  const share = monthlyShare(c);
  const due = c.due_month ?? 12;
  const now = monthNum(today);
  const monthsSinceLast = ((now - due + 12) % 12) || 12; // months parked since the last due month
  const monthsToNext = ((due - now + 12) % 12) || 12;
  return { share, parked: Math.min(c.annual_amount ?? share * 12, share * monthsSinceLast), monthsToNext, dueLabel: monthName(due) };
}

/* ---------- overspend cover ---------- */
/**
 * When a Daily living line goes over, suggest a cover from lines running under pace.
 * Takes from the lines with the most room versus where they should be by today, never more than their spare.
 */
/** Essentials are the last place Kairos looks for a cover. */
const ESSENTIAL = /grocer|health|medic|pharma|school|fees/i;

export function suggestCover(over: LineStatus, all: LineStatus[]) {
  const need = Math.max(0, over.spent - over.target);
  // spare = what is left beyond what this line still needs at its current pace
  const scored = all
    .filter((l) => l.bucket === over.bucket && l.cat.id !== over.cat.id && l.left > 0)
    .map((l) => {
      const projected = l.pace > 0 ? l.target * l.pace : l.spent; // projected month-end spend at current pace
      const spare = Math.max(0, Math.floor((l.target - Math.max(projected, l.spent)) / 500) * 500);
      return { l, spare };
    })
    .filter((x) => x.spare > 0)
    .sort((a, b) => Number(ESSENTIAL.test(a.l.cat.name)) - Number(ESSENTIAL.test(b.l.cat.name)) || b.spare - a.spare);
  const take: { id: string; name: string; amount: number }[] = [];
  let left = need;
  // spread the cover: no single line gives more than half of what is needed when others can help
  const cap = scored.length > 1 ? Math.ceil(need / 2 / 500) * 500 : need;
  for (const { l, spare } of scored) {
    if (left <= 0) break;
    const a = Math.min(spare, cap, left);
    if (a > 0) { take.push({ id: l.cat.id, name: l.cat.name, amount: a }); left -= a; }
  }
  return { need, take, uncovered: Math.max(0, left) };
}

/* ---------- reallocate ---------- */
/** Move an amount between two lines; the total stays the same. */
export function reallocate(cats: BudgetCategory[], fromId: string, toId: string, amount: number): BudgetCategory[] {
  return cats.map((c) =>
    c.id === fromId ? { ...c, monthly_target: Math.max(0, c.monthly_target - amount) }
    : c.id === toId ? { ...c, monthly_target: c.monthly_target + amount }
    : c);
}

/* ---------- notifications ---------- */
/** The 10 PM snapshot, same words as the nightly job in the database. */
export function eveningSnapshot(cats: BudgetCategory[], txns: Txn[], day: string) {
  const s = monthStatus(cats, txns.filter((t) => t.txn_date <= day), day);
  const ids = new Set(cats.filter((c) => c.bucket === "living" || c.bucket === "planned").map((c) => c.id));
  const spentToday = txns.filter((t) => t.direction === "debit" && t.txn_date === day && t.category_id && ids.has(t.category_id)).reduce((a, t) => a + t.amount, 0);
  const l = s.buckets.living;
  const overs = s.lines.filter((x) => x.bucket === "living" && x.target > 0 && x.spent > x.target).map((x) => x.cat.name);
  const body = `Today you spent ${inr(spentToday)}. Month to date: ${inr(l.spent)} of ${inr(l.target)}${l.target ? ` (${Math.round((l.spent * 100) / l.target)}%)` : ""}, day ${dayOfMonth(day)} of ${daysInMonth(day)}. ` +
    (overs.length ? `${overs.join(", ")} ${overs.length > 1 ? "are" : "is"} over; everything else is on track.` : "Everything is on track.");
  return { body, spentToday, spent: l.spent, target: l.target };
}

/** Fixed or savings lines due in the next `within` days and not yet paid this month. */
export function billsDue(cats: BudgetCategory[], txns: Txn[], today: string, within = 3) {
  const s = monthStatus(cats, txns, today);
  const d = dayOfMonth(today);
  return s.lines.filter((l) => (l.bucket === "fixed" || l.bucket === "savings") && l.cat.due_day && l.cat.due_day >= d && l.cat.due_day - d <= within && l.spent < l.target * 0.99);
}

/* ---------- plan: what-if ---------- */
export interface WhatIf { extraSave: number; extraIncome: number; trimPct: number; purchase: number; months: number }
/**
 * Time banked month by month, as things are and with the changes.
 * Extra income is assumed to be saved; trimming Daily living moves that share into savings; a purchase comes out of savings today.
 */
export function projectPlan(base: { saved: number; monthlySave: number; income: number; fixed: number; living: number }, w: WhatIf) {
  const fde0 = Math.max(1, (base.income - base.fixed) / 30);
  const fde1 = Math.max(1, (base.income + w.extraIncome - base.fixed) / 30);
  const m1 = base.monthlySave + w.extraSave + w.extraIncome + base.living * w.trimPct;
  const rows = Array.from({ length: w.months + 1 }, (_, i) => ({
    i,
    before: (base.saved + base.monthlySave * i) / fde0,
    after: Math.max(0, base.saved - w.purchase + m1 * i) / fde1,
  }));
  const end = rows[rows.length - 1];
  return { rows, before: end.before, after: end.after, gain: end.after - end.before, monthlyAfter: m1, fdeAfter: fde1, purchaseDays: w.purchase / fde1 };
}

/** How much more a month it takes to have `targetDays` banked in `months`. */
export function neededForTarget(base: { saved: number; monthlySave: number; income: number; fixed: number }, targetDays: number, months: number) {
  const fde = Math.max(1, (base.income - base.fixed) / 30);
  const need = months > 0 ? (targetDays * fde - base.saved) / months : 0;
  return { perMonth: Math.max(0, need), gap: Math.max(0, need - base.monthlySave), fde };
}

/* ---------- wish list ---------- */
export interface Wish { id: string; name: string; amount: number; priority: number | null; ai_note?: string | null; bought_at: string | null; added_by?: string | null }
/** Sorts wishes by when they fit the monthly wish-list fund, without touching savings. */
export function wishStatus(wishes: Wish[], fund: number, fde: number) {
  const open = wishes.filter((w) => !w.bought_at).sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999) || a.amount - b.amount);
  let used = 0;
  return open.map((w) => {
    const months = fund > 0 ? Math.max(0, Math.ceil((used + w.amount) / fund) - 1) : Infinity;
    used += w.amount;
    const state = months === 0 ? "ready" : months <= 6 ? "soon" : "hold";
    return { wish: w, months, state: state as "ready" | "soon" | "hold", days: fde > 0 ? w.amount / fde : 0 };
  });
}

/* ---------- series for charts ---------- */
/** Time banked at the end of each of the last `n` months (this month = so far). */
export function bankedSeries(opts: { bankedStart: number; trackingSince: string | null; txns: Txn[]; savingsIds: Set<string>; fde: number; today: string }, n = 6) {
  const out: { month: string; days: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = addMonths(opts.today, -i).slice(0, 7);
    const end = i === 0 ? opts.today : addMonths(opts.today, -i + 1);
    const saved = opts.bankedStart + opts.txns.filter((t) => t.direction === "debit" && t.category_id && opts.savingsIds.has(t.category_id) && (!opts.trackingSince || t.txn_date >= opts.trackingSince) && t.txn_date < (i === 0 ? "9999" : end)).reduce((s, t) => s + t.amount, 0);
    out.push({ month: m, days: opts.fde > 0 ? saved / opts.fde : 0 });
  }
  return out;
}

/** Daily living spend for each of the last `n` days, against the even daily share of the target. */
export function dailySpend(cats: BudgetCategory[], txns: Txn[], today: string, n = 14) {
  const ids = new Set(cats.filter((c) => c.bucket === "living").map((c) => c.id));
  const target = cats.filter((c) => c.bucket === "living").reduce((s, c) => s + monthlyShare(c), 0);
  const days = Array.from({ length: n }, (_, i) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - (n - 1 - i)); return d.toISOString().slice(0, 10); });
  const by = new Map(days.map((d) => [d, 0]));
  for (const t of txns) if (t.direction === "debit" && t.category_id && ids.has(t.category_id) && by.has(t.txn_date)) by.set(t.txn_date, by.get(t.txn_date)! + t.amount);
  return { days: days.map((d) => ({ day: d, value: by.get(d)! })), pace: target / 30 };
}
