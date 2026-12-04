"use client";
import { goalStatus, savingPace } from "@/engine/goal";
import { useMemo } from "react";
import {
  bankedSeries, billsDue, bucketTotals, dailySpend, expectedIncome, extraDays, freeDailyEarning, incomeStatus, isBudgetBucket, monthOf, monthStatus,
  safeToSpendToday, suggestCover, timeBanked, wishStatus, type BudgetCategory, type LineStatus,
} from "@/engine/budget";
import type { Category, Transaction } from "@/engine/types";
import { useStore, type Data } from "./store";

/** Today in India, as YYYY-MM-DD. */
export function todayIST() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export interface Alert {
  id: string;
  kind: "over" | "near" | "late_income" | "unknown_credit" | "clarify" | "new_month" | "bill_due";
  tone: "bad" | "warn" | "acc";
  title: string;
  body: string;
  lineId?: string;
  streamId?: string;
  txnId?: string;
}

/** Turns "UPI to rk.traders@ybl" into "Rk Traders". */
export function cleanName(raw: string | null) {
  if (!raw) return "Unknown";
  const m = raw.match(/(?:to|from)\s+([^@\s]+)@/i);
  const base = m ? m[1] : raw;
  return base.replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

export function buildKairos(data: Data, today = todayIST()) {
  // a "this month only" reallocation rides on top of the standing target
  const ym = today.slice(0, 7);
  const cats = data.categories.map((c) => (c.adj_month === ym && c.adj_amount ? { ...c, monthly_base: c.monthly_target, monthly_target: c.monthly_target + c.adj_amount } : { ...c, monthly_base: c.monthly_target }));
  const catById = new Map(cats.map((c) => [c.id, c]));
  const lines = cats.filter((c) => c.user_id && isBudgetBucket(c.bucket)).sort((a, b) => a.sort - b.sort) as (Category & BudgetCategory)[];
  const system = cats.filter((c) => !c.user_id);
  const streams = data.incomes;
  const txns = data.transactions;
  const month = monthOf(today);

  const income = expectedIncome(streams);
  const totals = bucketTotals(lines);
  const fde = freeDailyEarning(income.value, totals.fixed);
  const status = monthStatus(lines, txns, today);
  const safe = safeToSpendToday(status.buckets.living, today);
  const inc = incomeStatus(streams, txns, today);
  const savingsIds = new Set(lines.filter((l) => l.bucket === "savings").map((l) => l.id));
  const banked = timeBanked({ bankedStart: data.profile.banked_start ?? 0, trackingSince: data.profile.tracking_since, txns, savingsIds, fde: fde.value, today });
  const bankedHistory = bankedSeries({ bankedStart: data.profile.banked_start ?? 0, trackingSince: data.profile.tracking_since, txns, savingsIds, fde: fde.value, today });
  const daily = dailySpend(lines, txns, today);
  const clarify = txns.filter((t) => t.needs_sort).sort((a, b) => b.txn_date.localeCompare(a.txn_date));
  const days = (amount: number) => extraDays(amount, fde.value).value;
  const categoryName = (t: Transaction) => (t.category_id ? catById.get(t.category_id)?.name : null) ?? (t.direction === "credit" ? "Money in" : "Uncategorised");
  const bucketOf = (t: Transaction) => {
    const c = t.category_id ? catById.get(t.category_id) : null;
    if (!c) return t.direction === "credit" ? "income" : "unsorted";
    return c.bucket;
  };
  const incomeThisMonth = txns.filter((t) => t.direction === "credit" && monthOf(t.txn_date) === month && t.income_source_id).reduce((s, t) => s + t.amount, 0);
  const needsMonthConfirm = !data.profile.budget_month || monthOf(data.profile.budget_month) < month;

  const nudges = data.nudges ?? [];
  const thisMonthNudges = nudges.filter((n) => monthOf(n.created_at.slice(0, 10)) === month);
  const acked = new Set(thisMonthNudges.filter((n) => n.kind === "income_ack").map((n) => String(n.data?.stream_id)));
  const landed = thisMonthNudges.find((n) => n.kind === "income_landed");
  const fmtK = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
  const snapshot = `Fixed ${fmtK(totals.fixed)} · Savings ${fmtK(totals.savings)} · Planned ${fmtK(totals.planned)} · Daily living ${fmtK(totals.living)}.`;

  const alerts: Alert[] = [];
  if (needsMonthConfirm && lines.length) {
    const sal = inc.find((x) => x.state === "received");
    alerts.push({ id: "month", kind: "new_month", tone: "acc",
      title: landed ? landed.body.split(". ")[0] + "." : sal ? `${sal.stream.label ?? "Income"} of ${fmtK(sal.received)} arrived` : "A new month has begun",
      body: `This month's budget: ${snapshot} Same split, or change it?` });
  }
  for (const b of billsDue(lines, txns, today)) {
    alerts.push({ id: "bill-" + b.cat.id, kind: "bill_due", tone: "warn", lineId: b.cat.id, title: `Due on the ${ordinal(b.cat.due_day!)}: ${b.cat.name}`, body: `${fmtK(b.target - b.spent)} will go out. It's already set aside in ${b.bucket === "savings" ? "Savings" : "Fixed commitments"}.` });
  }
  for (const s of inc.filter((x) => x.state === "late" && !acked.has(x.stream.id))) {
    alerts.push({ id: "late-" + s.stream.id, kind: "late_income", tone: "warn", streamId: s.stream.id, title: `${s.stream.label ?? s.stream.kind} hasn't arrived`, body: `₹${s.stream.amount_monthly.toLocaleString("en-IN")} was expected by the ${ordinal(s.dueDay)}. Any update?` });
  }
  for (const t of clarify.filter((x) => x.direction === "credit")) {
    alerts.push({ id: "cr-" + t.id, kind: "unknown_credit", tone: "acc", txnId: t.id, title: `₹${t.amount.toLocaleString("en-IN")} arrived`, body: `From ${cleanName(t.merchant_raw)}. What is it?` });
  }
  for (const l of status.lines.filter((x) => x.bucket === "living" && x.state === "over")) {
    const cover = suggestCover(l, status.lines);
    alerts.push({ id: "over-" + l.cat.id, kind: "over", tone: "bad", lineId: l.cat.id, title: `${l.cat.name} is ₹${Math.round(l.spent - l.target).toLocaleString("en-IN")} over target`,
      body: cover.take.length ? `Kairos suggests covering it from ${cover.take.map((x) => `${x.name} (₹${x.amount.toLocaleString("en-IN")})`).join(" and ")}.` : "No other category has room to cover it this month." });
  }
  for (const l of status.lines.filter((x) => x.bucket === "living" && x.state === "near")) {
    alerts.push({ id: "near-" + l.cat.id, kind: "near", tone: "warn", lineId: l.cat.id, title: `${l.cat.name} is at ${Math.round(l.pct * 100)}%`, body: `₹${Math.round(l.left).toLocaleString("en-IN")} left for the rest of the month.` });
  }
  // look-alike payments: same amount, day and payee as an earlier one, with nothing to prove whether it is a repeat alert or a second payment
  const dupes = txns.filter((t) => t.dup_of && txns.some((o) => o.id === t.dup_of));
  if (dupes.length) alerts.push({ id: "dupes", kind: "clarify", tone: "warn", title: `${dupes.length} possible duplicate${dupes.length > 1 ? "s" : ""}`, body: "The same amount to the same payee on the same day, twice. One payment or two? Tell Kairos in Clarify." });
  const debitsToClarify = clarify.filter((x) => x.direction === "debit").length;
  if (debitsToClarify) alerts.push({ id: "clarify", kind: "clarify", tone: "acc", title: `${debitsToClarify} spend${debitsToClarify > 1 ? "s" : ""} to clarify`, body: "Tell Kairos what they were, once. It remembers the payee." });

  const order: Alert["kind"][] = ["new_month", "over", "unknown_credit", "late_income", "bill_due", "near", "clarify"];
  alerts.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const unread = nudges.filter((n) => !n.read_at && n.kind !== "income_ack");
  const modOff = new Set((data.modules ?? []).filter((m) => !m.enabled).map((m) => m.key));
  const on = (key: string) => !modOff.has(key);
  const wishes = wishStatus(data.wishes ?? [], data.profile.wish_monthly ?? 0, fde.value);
  const pace = savingPace(txns, savingsIds, today, totals.savings);
  const growth = data.profile.growth_rate ?? 0.11;
  const goalIn = { amount: Number(data.profile.goal_amount) || 0, saved: banked.saved, pace, income: income.value, living: totals.living, rate: growth };
  const goal = goalIn.amount ? { name: data.profile.goal_name || "My goal", date: data.profile.goal_date ?? null, input: goalIn, ...goalStatus(goalIn, today, data.profile.goal_date ?? null) } : null;
  return {
    on, wishes, bankedHistory, daily, pace, goal, goalBase: goalIn, growth,
    planDate: (data.profile.freedom_plan_date ?? data.profile.goal_date ?? null) as string | null, trackingSince: data.profile.tracking_since ?? null,
    today, month, lines, nudges: nudges.filter((n) => n.kind !== "income_ack"), unread, snapshot, system, streams, txns, catById,
    income, totals, fde, status, safe, inc, banked, clarify, dupes, alerts, needsMonthConfirm, incomeThisMonth,
    days, categoryName, bucketOf,
    cover: (l: LineStatus) => suggestCover(l, status.lines),
    merchantName: (t: Transaction) => (t.income_source_id ? streams.find((s) => s.id === t.income_source_id)?.label ?? cleanName(t.merchant_raw) : cleanName(t.merchant_raw)),
  };
}
export type Kairos = ReturnType<typeof buildKairos>;

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function useKairos(): Kairos | null {
  const { data } = useStore();
  return useMemo(() => (data ? buildKairos(data) : null), [data]);
}
