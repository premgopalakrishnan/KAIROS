/*
 * The goal coach. Pure maths behind an assertive voice: how big the goal is against income, how long it takes at the
 * current saving pace, and what it takes to get there sooner (more income and fewer rupees on Daily living).
 */
import { addMonths, monthOf, type Txn } from "./budget";

export interface GoalInput { amount: number; saved: number; pace: number; income: number; living: number }

/** Average a month put into Savings over the last three complete months; falls back to the savings target. */
export function savingPace(txns: Txn[], savingsIds: Set<string>, today: string, target: number) {
  const months = [1, 2, 3].map((b) => monthOf(addMonths(today, -b)));
  const sums = months.map((m) => txns.filter((t) => t.direction === "debit" && t.category_id && savingsIds.has(t.category_id) && monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0));
  const seen = sums.filter((x) => x > 0);
  return seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : target;
}

export type Size = "small" | "fair" | "big" | "huge";
/** small: done inside a year at today's pace; huge: more than ten years. */
export function sizeOf(g: GoalInput): { size: Size; months: number } {
  const left = Math.max(0, g.amount - g.saved);
  const months = g.pace > 0 ? Math.ceil(left / g.pace) : Infinity;
  const size: Size = months <= 12 ? "small" : months <= 60 ? "fair" : months <= 120 ? "big" : "huge";
  return { size, months };
}

/** A bigger goal worth chasing: what three years of saving at the pace plus a 20% push would build, rounded up. */
export function raiseTo(g: GoalInput) {
  const v = g.saved + g.pace * 1.2 * 36;
  const step = v >= 1e7 ? 1e6 : v >= 1e6 ? 1e5 : 1e4;
  return Math.max(g.amount * 2, Math.ceil(v / step) * step);
}

/** To hit the goal in `months`: what is needed a month, the gap over today's pace, and one way to close it. */
export function sooner(g: GoalInput, months: number) {
  const left = Math.max(0, g.amount - g.saved);
  const perMonth = months > 0 ? left / months : left;
  const gap = Math.max(0, perMonth - g.pace);
  const cut = Math.round(Math.min(gap * 0.4, g.living * 0.2) / 500) * 500; // never more than a fifth of Daily living
  const extra = Math.max(0, Math.ceil((gap - cut) / 500) * 500);
  return { perMonth, gap, cut, extra, incomeRise: g.income ? extra / g.income : 0 };
}

export function etaDate(today: string, months: number) {
  return isFinite(months) ? addMonths(today, months) : null;
}

/** Where the goal stands: progress, finish date at today's pace, and whether that beats the agreed date. */
export function goalStatus(g: GoalInput, today: string, goalDate: string | null) {
  const { months } = sizeOf(g);
  const eta = etaDate(today, months);
  const pct = g.amount ? Math.min(1, g.saved / g.amount) : 0;
  let monthsToDate: number | null = null;
  if (goalDate) {
    const a = new Date(today + "T00:00:00Z"), b = new Date(goalDate + "T00:00:00Z");
    monthsToDate = Math.max(1, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth());
  }
  const need = monthsToDate ? sooner(g, monthsToDate) : null;
  const onTrack = need ? need.gap <= 0 : true;
  return { pct, eta, months, monthsToDate, need, onTrack };
}

const QUOTES = [
  ["Whatever the mind can conceive and believe, it can achieve.", "Napoleon Hill"],
  ["Shoot for the moon. Even if you miss, you'll land among the stars.", "Les Brown"],
  ["The future depends on what you do today.", "Mahatma Gandhi"],
  ["Dream big and dare to fail.", "Norman Vaughan"],
  ["You are never too old to set another goal or to dream a new dream.", "C. S. Lewis"],
] as const;
export const quoteFor = (seed: number) => QUOTES[Math.abs(Math.round(seed)) % QUOTES.length];

export function yearsMonths(m: number) {
  if (!isFinite(m)) return "never, at this pace";
  const y = Math.floor(m / 12), r = m % 12;
  return [y ? `${y} year${y > 1 ? "s" : ""}` : "", r ? `${r} month${r > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ") || "this month";
}
