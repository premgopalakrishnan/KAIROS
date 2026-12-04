/*
 * The goal coach. Pure maths behind an assertive voice: how big the goal is against income, how long it takes at the
 * current saving pace, and what it takes to get there sooner (more income and fewer rupees on Daily living).
 */
import { addMonths, monthOf, type Txn } from "./budget";

export interface GoalInput { amount: number; saved: number; pace: number; income: number; living: number; rate?: number }

/** Savings are assumed to grow at 11% a year by default (adjustable in Configure), compounded monthly. */
export const GROWTH = 0.11;
/** What `saved` today plus `pace` a month becomes after `months`, growing at `rate` a year. */
export function futureValue(saved: number, pace: number, months: number, rate = GROWTH) {
  const R = rate / 12;
  if (R === 0) return saved + pace * months;
  const f = Math.pow(1 + R, months);
  return saved * f + pace * ((f - 1) / R);
}
/** Exact time until saved + pace reaches `amount`: years, months and days, and the calendar date. */
export function timeToReach(amount: number, saved: number, pace: number, rate = GROWTH, from = new Date()) {
  const n = monthsToReach(amount, saved, pace, rate);
  if (!isFinite(n)) return null;
  if (n === 0) return { totalDays: 0, years: 0, months: 0, days: 0, date: from };
  const a = futureValue(saved, pace, n - 1, rate), b = futureValue(saved, pace, n, rate);
  const frac = b > a ? Math.min(1, Math.max(0, (amount - a) / (b - a))) : 1;
  const totalDays = Math.round((n - 1 + frac) * 30.4375);
  const date = new Date(from.getTime() + totalDays * 864e5);
  // calendar difference, so "14 years 3 months 12 days" lands exactly on `date`
  let years = date.getFullYear() - from.getFullYear(), months = date.getMonth() - from.getMonth(), days = date.getDate() - from.getDate();
  if (days < 0) { months -= 1; days += new Date(date.getFullYear(), date.getMonth(), 0).getDate(); }
  if (months < 0) { years -= 1; months += 12; }
  return { totalDays, years, months, days, date };
}
/** Months until saved + pace, growing at `rate`, reaches `amount`. */
export function monthsToReach(amount: number, saved: number, pace: number, rate = GROWTH) {
  if (saved >= amount) return 0;
  if (pace <= 0 && (saved <= 0 || rate <= 0)) return Infinity;
  for (let n = 1; n <= 1200; n++) if (futureValue(saved, pace, n, rate) >= amount) return n;
  return Infinity;
}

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
  const months = monthsToReach(g.amount, g.saved, g.pace, g.rate ?? GROWTH);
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
  // the monthly saving that, with what's saved and 11% growth, reaches the amount in `months`
  const R = (g.rate ?? GROWTH) / 12, n = Math.max(1, months);
  const f = Math.pow(1 + R, n);
  const perMonth = Math.max(0, R === 0 ? (g.amount - g.saved) / n : (g.amount - g.saved * f) * R / (f - 1));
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
