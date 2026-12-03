"use client";
import { useMemo } from "react";
import {
  addDays, categoryBucket, daysBetween, daysCost, daysWon, findLeaks, goalNow, isVariableSpend, kittyStatus,
  monthKey, monthlyAmount, monthSurplus, payCycle, safeToSpend, takeHome, d,
} from "@/engine/engine";
import type { Plan, Transaction } from "@/engine/types";
import { useStore, type Data } from "./store";

/** Today in India, as YYYY-MM-DD. */
export function todayIST() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

const STEADY = new Set(["Bills & Utilities", "Household", "Education"]);

/** The plan a month is scored against: the latest locked version effective on or before that month. */
export function planFor(plans: Plan[], month: string): Plan | undefined {
  const locked = plans.filter((p) => p.locked_at).sort((a, b) => b.version - a.version);
  return locked.find((p) => monthKey(p.effective_from) <= month) ?? locked[locked.length - 1];
}

export function buildModel(data: Data, today = todayIST()) {
  const cats = data.categories;
  const catById = new Map(cats.map((c) => [c.id, c]));
  const merchById = new Map(data.merchants.map((m) => [m.id, m]));
  const bucketOf = categoryBucket(cats);
  const month = monthKey(today);
  const plan = planFor(data.plans, month);
  const firstPlan = data.plans.filter((p) => p.locked_at).sort((a, b) => a.version - b.version)[0];
  const planStart = firstPlan?.effective_from ?? today;
  const split = plan?.split ?? { fixed: 0, living: 0, lifestyle: 0, cushion: 0, goals: 0 };
  const contrib = (gid: string) => plan?.goal_contrib?.[gid] ?? 0;
  const goals = [...data.goals].sort((a, b) => Number(b.is_focus) - Number(a.is_focus) || a.priority - b.priority);
  const focus = goals.find((g) => g.id === data.profile.focus_goal_id) ?? goals.find((g) => g.is_focus) ?? goals[0];
  const focusMonthly = focus ? contrib(focus.id) : 0;
  const payday = data.profile.payday ?? 1;
  const txns = data.transactions;
  const isSteady = (t: Transaction) => STEADY.has(catById.get(t.category_id ?? "")?.name ?? "");

  const merchantName = (t: Transaction) =>
    (t.merchant_id && merchById.get(t.merchant_id)?.clean_name) || t.merchant_raw || "Unknown";
  const categoryName = (t: Transaction) => (t.category_id ? catById.get(t.category_id)?.name : null) ?? "Uncategorised";

  // month-by-month surplus vs the plan each month was scored against
  const months: string[] = [];
  if (plan) {
    let m = monthKey(planStart);
    while (m <= month) {
      months.push(m);
      const dt = d(m + "-01");
      m = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
    }
  }
  const history = months.map((m) => {
    const p = planFor(data.plans, m) ?? plan!;
    const s = monthSurplus(m, today, p.split, txns, cats, isSteady);
    const won = focus ? daysWon(s.value, focus, p.goal_contrib?.[focus.id] ?? focusMonthly, today) : null;
    return { month: m, surplus: s, days: won?.value ?? null };
  });
  const thisMonth = history[history.length - 1];
  const cumulative = history.reduce((a, h) => a + h.surplus.value, 0);

  const goalStates = goals.map((g) => {
    const monthly = contrib(g.id);
    const st = goalNow(g, monthly, planStart, today, g.id === focus?.id ? cumulative : 0);
    const vsPlan = st.planned.months !== null && st.proj.months !== null ? Math.round((st.planned.months - st.proj.months) * 30) : null;
    return { goal: g, monthly, ...st, vsPlan };
  });

  const safe = plan ? safeToSpend(today, payday, split, txns, cats) : null;
  const cycle = payCycle(today, payday);
  const kitties = kittyStatus(data.kitties, cats, txns, month, focusMonthly);
  const leaks = findLeaks(txns.filter((t) => t.txn_date >= addDays(today, -200)), merchantName, today, focusMonthly, (t) => bucketOf(t.category_id) === "lifestyle");
  const sortQueue = txns.filter((t) => t.needs_sort).sort((a, b) => b.txn_date.localeCompare(a.txn_date));

  // upcoming 30 days: commitments by due day + regular bills
  const upcoming: { date: string; label: string; amount: number; kind: string; counts_as: string }[] = [];
  for (const c of data.commitments) {
    if (!c.due_day) continue;
    for (let k = 0; k <= 31; k++) {
      const day = addDays(today, k);
      const dt = d(day);
      if (dt.getUTCDate() !== c.due_day) continue;
      if (c.end_date && day > c.end_date) continue;
      if (c.frequency === "one_time") continue;
      if (c.frequency !== "monthly") {
        const step = { quarterly: 3, half_yearly: 6, yearly: 12 }[c.frequency];
        const s = d(c.start_date);
        const diff = (dt.getUTCFullYear() - s.getUTCFullYear()) * 12 + dt.getUTCMonth() - s.getUTCMonth();
        if (diff < 0 || diff % step !== 0) continue;
      }
      upcoming.push({ date: day, label: c.label, amount: c.amount, kind: c.kind, counts_as: c.counts_as });
    }
  }
  const nextPay = cycle.next;
  if (daysBetween(today, nextPay) <= 30) upcoming.push({ date: nextPay, label: "Payday", amount: takeHome(data.incomes).value, kind: "income", counts_as: "income" });
  upcoming.sort((a, b) => a.date.localeCompare(b.date));

  // lowest balance day: rough running money left in the cycle
  const daily = safe?.value ?? 0;

  const spendThisMonth = txns.filter((t) => monthKey(t.txn_date) === month && isVariableSpend(t, bucketOf)).reduce((s, t) => s + t.amount, 0);

  return {
    today, month, plan, planStart, split, focus, focusMonthly, goals, goalStates, payday, cycle, safe, daily,
    history, thisMonth, cumulative, kitties, leaks, sortQueue, upcoming, spendThisMonth,
    catById, merchById, bucketOf, merchantName, categoryName, contrib,
    th: takeHome(data.incomes).value,
    monthlyFixed: data.commitments.filter((c) => c.counts_as === "fixed").reduce((s, c) => s + monthlyAmount(c, today), 0),
    costInDays: (amount: number) => daysCost(amount, focusMonthly),
  };
}

export type Model = ReturnType<typeof buildModel>;

export function useModel(): Model | null {
  const { data } = useStore();
  return useMemo(() => (data?.profile ? buildModel(data) : null), [data]);
}
