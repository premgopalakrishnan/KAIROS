"use client";
import { useMemo } from "react";
import {
  bucketTotals, expectedIncome, extraDays, freeDailyEarning, incomeStatus, isBudgetBucket, monthOf, monthStatus,
  safeToSpendToday, suggestCover, timeBanked, type BudgetCategory, type LineStatus,
} from "@/engine/budget";
import type { Category, Transaction } from "@/engine/types";
import { useStore, type Data } from "./store";

/** Today in India, as YYYY-MM-DD. */
export function todayIST() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export interface Alert {
  id: string;
  kind: "over" | "near" | "late_income" | "unknown_credit" | "clarify" | "new_month";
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
  const cats = data.categories;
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

  const alerts: Alert[] = [];
  if (needsMonthConfirm && lines.length) alerts.push({ id: "month", kind: "new_month", tone: "acc", title: "A new month has begun", body: "Same split as last month, or change it?" });
  for (const s of inc.filter((x) => x.state === "late")) {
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
  const debitsToClarify = clarify.filter((x) => x.direction === "debit").length;
  if (debitsToClarify) alerts.push({ id: "clarify", kind: "clarify", tone: "acc", title: `${debitsToClarify} spend${debitsToClarify > 1 ? "s" : ""} to clarify`, body: "Tell Kairos what they were, once. It remembers the payee." });

  return {
    today, month, lines, system, streams, txns, catById,
    income, totals, fde, status, safe, inc, banked, clarify, alerts, needsMonthConfirm, incomeThisMonth,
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
