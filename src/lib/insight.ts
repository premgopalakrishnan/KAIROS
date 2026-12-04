/*
 * The Plan pages' thinking: one read of the month in hand and one of the month ahead.
 * Every figure here is worked out from the budget, the income streams and the transactions; Kairos (the AI) only
 * puts words around these numbers, he never works out his own.
 */
import { addMonths, daysInMonth, dayOfMonth, inr, monthOf, monthlyShare, timeLabel } from "@/engine/budget";
import { timeToReach } from "@/engine/goal";
import { lastMonths, recurring } from "@/engine/insights";
import type { Transaction } from "@/engine/types";
import type { Kairos } from "./kairos";

const SUBS = /netflix|spotify|prime|hotstar|youtube|apple|google|zee5|sonyliv|jio ?cinema|audible|kindle|gym|cult|icloud/i;

export type LineState = "over" | "hot" | "ok" | "quiet";
export interface LineRead {
  id: string; name: string; bucket: "living" | "planned";
  target: number; spent: number;
  /** what the last three complete months averaged; null when there is no history yet */
  avg3: number | null; last: number | null;
  /** six months of spend, oldest first, the last one being the month in hand */
  months: number[];
  /** where the line would normally be by today (its usual month, scaled to the days gone) */
  usualByNow: number;
  /** spent so far plus the usual spend for the days left */
  headingFor: number;
  state: LineState;
  topMerchant: { name: string; amount: number } | null;
}
export interface Lever { id: string; title: string; detail: string; monthly: number; oneOff?: boolean; days: number; ask: string }

/** How many days sooner the freedom day arrives if `monthly` more is saved every month from now. */
export function daysSooner(k: Kairos, monthly: number) {
  const g = k.goal?.input;
  if (!g || !g.amount || monthly <= 0) return 0;
  const from = new Date(k.today + "T00:00:00");
  const a = timeToReach(g.amount, g.saved, Math.max(0, k.pace), k.growth, from), b = timeToReach(g.amount, g.saved, Math.max(0, k.pace) + monthly, k.growth, from);
  return a && b ? Math.max(0, a.totalDays - b.totalDays) : 0;
}

function lineReads(k: Kairos): LineRead[] {
  const six = lastMonths(k.today, 6);
  const f = k.status.dayFrac;
  const debits = (k.txns as Transaction[]).filter((t) => t.direction === "debit" && t.category_id);
  return k.status.lines.filter((l) => l.bucket === "living" || (l.bucket === "planned" && l.spent > 0)).map((l) => {
    const mine = debits.filter((t) => t.category_id === l.cat.id);
    const months = six.map((m) => mine.filter((t) => monthOf(t.txn_date) === m).reduce((s, t) => s + t.amount, 0));
    const past = months.slice(2, 5).filter((v) => v > 0);
    const avg3 = past.length ? past.reduce((a, b) => a + b, 0) / past.length : null;
    const last = months[4] > 0 ? months[4] : null;
    const usual = avg3 ?? l.target;
    const usualByNow = usual * f;
    const headingFor = Math.max(l.spent, l.spent + usual * (1 - f));
    const state: LineState = l.spent > l.target && l.target > 0 ? "over"
      : l.spent > usualByNow * 1.3 && l.spent - usualByNow > 500 ? "hot"
      : l.spent < usualByNow * 0.6 && usualByNow - l.spent > 500 ? "quiet" : "ok";
    const by = new Map<string, number>();
    for (const t of mine) if (monthOf(t.txn_date) === k.month) by.set(k.merchantName(t), (by.get(k.merchantName(t)) ?? 0) + t.amount);
    const top = [...by].sort((a, b) => b[1] - a[1])[0];
    return { id: l.cat.id, name: l.cat.name, bucket: l.bucket as "living" | "planned", target: l.target, spent: l.spent, avg3, last, months, usualByNow, headingFor, state, topMerchant: top ? { name: top[0], amount: top[1] } : null };
  }).sort((a, b) => (b.headingFor - b.target) - (a.headingFor - a.target));
}

/** Where saving more is realistic, each with what it is worth a month and how much sooner freedom arrives. */
function levers(k: Kairos, lines: LineRead[]): Lever[] {
  const out: Lever[] = [];
  const round = (n: number) => Math.max(500, Math.round(n / 500) * 500);
  const push = (l: Omit<Lever, "days">) => out.push({ ...l, days: l.oneOff ? (k.days(l.monthly) ?? 0) : daysSooner(k, l.monthly) });
  // lines that overshoot their own target month after month
  for (const l of lines.filter((x) => x.bucket === "living" && x.avg3 !== null && x.target > 0 && x.avg3 > x.target * 1.05 && x.avg3 - x.target >= 500).slice(0, 2)) {
    const m = round(l.avg3! - l.target);
    push({ id: "back-" + l.id, title: `Bring ${l.name} back to its target`, detail: `You average ${inr(l.avg3!)} a month against a target of ${inr(l.target)}.`, monthly: m, ask: `${l.name} keeps running over its target. Where exactly is it going, and how do I pull it back by ${inr(m)} a month?` });
  }
  // the two biggest everyday lines: a tenth off each
  for (const l of lines.filter((x) => x.bucket === "living" && !out.some((o) => o.id === "back-" + x.id)).sort((a, b) => (b.avg3 ?? b.target) - (a.avg3 ?? a.target)).slice(0, 2)) {
    const base = l.avg3 ?? l.target; if (base < 5000) continue;
    const m = round(base * 0.1);
    push({ id: "trim-" + l.id, title: `Take a tenth off ${l.name}`, detail: `It runs at about ${inr(base)} a month${l.topMerchant ? `; ${l.topMerchant.name} is the biggest part this month` : ""}.`, monthly: m, ask: `If I wanted to cut ${inr(m)} a month from ${l.name}, what would you cut first?` });
  }
  // subscriptions that come back every month
  const subs = recurring(k.txns as never, k.today).filter((r) => SUBS.test(r.name));
  if (subs.length >= 2) {
    const least = [...subs].sort((a, b) => a.monthly - b.monthly)[0];
    push({ id: "subs", title: `${subs.length} subscriptions: drop one`, detail: `They add up to ${inr(subs.reduce((s, r) => s + r.monthly, 0))} a month. ${least.name} is the smallest at ${inr(least.monthly)}.`, monthly: Math.round(least.monthly), ask: "Which of my subscriptions should go first, and what does keeping all of them cost me in a year?" });
  }
  // one merchant racing ahead of its usual month
  const f = Math.max(0.03, k.status.dayFrac);
  const prev = [1, 2, 3].map((i) => monthOf(addMonths(k.today, -i)));
  const cur = new Map<string, number>(), usual = new Map<string, number>();
  for (const t of (k.txns as Transaction[]).filter((x) => x.direction === "debit" && x.category_id && k.bucketOf(x) === "living")) {
    const m = monthOf(t.txn_date), n = k.merchantName(t);
    if (m === k.month) cur.set(n, (cur.get(n) ?? 0) + t.amount); else if (prev.includes(m)) usual.set(n, (usual.get(n) ?? 0) + t.amount / 3);
  }
  const hot = [...cur].map(([n, v]) => ({ n, over: v - (usual.get(n) ?? 0) * f, v, week: (usual.get(n) ?? 0) / 4.35 })).filter((x) => x.over > 500 && usual.has(x.n)).sort((a, b) => b.over - a.over)[0];
  // money already spent can't be kept: the saving is what a week without it would have cost, from here on
  const daysLeft = Math.max(0, 1 - k.status.dayFrac) * 30.4;
  if (hot && hot.week >= 300 && daysLeft >= 7) push({ id: "hot", title: `Give ${hot.n} a week off`, detail: `${inr(hot.v)} so far this month, ${inr(hot.over)} ahead of your usual pace there. A week without it from today keeps about ${inr(hot.week)}.`, monthly: Math.round(hot.week), oneOff: true, ask: `${hot.n} is running ahead of my usual pace this month. What's already spent is gone; what should I do for the rest of the month?` });
  return out.filter((l) => l.monthly > 0).sort((a, b) => Number(!!a.oneOff) - Number(!!b.oneOff) || b.monthly - a.monthly).slice(0, 4);
}

/** The month in hand: what has come in and gone out, what is still to come, and where it will end. */
export function monthRead(k: Kairos) {
  const b = k.status.buckets, f = k.status.dayFrac;
  const dim = daysInMonth(k.today), day = dayOfMonth(k.today);
  const lines = lineReads(k);
  const living = lines.filter((l) => l.bucket === "living");
  const livingHeading = living.reduce((s, l) => s + l.headingFor, 0);
  const plannedOut = Math.max(b.planned.spent, b.planned.target);
  const fixedLeft = k.status.lines.filter((l) => l.bucket === "fixed").reduce((s, l) => s + Math.max(0, l.target - l.spent), 0);
  const incomeIn = k.incomeThisMonth, incomeExp = k.income.value;
  const incomeToCome = k.inc.filter((s) => s.state !== "received").reduce((s, x) => s + x.stream.amount_monthly, 0);
  const incomeEnd = incomeIn + incomeToCome;
  const outSoFar = b.fixed.spent + b.living.spent + b.planned.spent;
  const outEnd = Math.max(b.fixed.spent, b.fixed.target) + livingHeading + plannedOut;
  const keep = incomeEnd - outEnd;
  return {
    day, dim, daysLeft: dim - day, dayFrac: f,
    income: { expected: incomeExp, received: incomeIn, toCome: incomeToCome, end: incomeEnd, streams: k.inc.map((s) => ({ name: s.stream.label ?? s.stream.kind, amount: s.stream.amount_monthly, received: s.received, dueDay: s.dueDay, state: s.state })) },
    out: { soFar: outSoFar, end: outEnd, fixedTarget: b.fixed.target, fixedPaid: b.fixed.spent, fixedLeft, livingTarget: b.living.target, livingSpent: b.living.spent, livingHeading, livingToGo: Math.max(0, livingHeading - b.living.spent), plannedTarget: b.planned.target, plannedSpent: b.planned.spent },
    keep: { plan: k.totals.savings, end: keep, gap: keep - k.totals.savings, movedSoFar: b.savings.spent },
    lines, levers: levers(k, lines),
  };
}
export type MonthRead = ReturnType<typeof monthRead>;

export type Basis = "avg3" | "last" | "budget";
/** The month ahead: what will come in, what is committed, what everyday spending is likely to be, and what is left to keep. */
export function nextRead(k: Kairos, basis: Basis, bufferPct: number, off: Set<string> = new Set()) {
  const next = addMonths(k.today, 1);
  const nm = Number(next.slice(5, 7));
  const lines = lineReads(k);
  const living = lines.filter((l) => l.bucket === "living");
  const hasHistory = living.some((l) => l.avg3 !== null);
  const use = (l: LineRead) => (basis === "budget" || !hasHistory ? l.target : basis === "last" ? (l.last ?? l.target) : (l.avg3 ?? l.target));
  const on = <T extends { id: string }>(xs: T[]) => xs.filter((x) => !off.has(x.id));
  const fixed = k.lines.filter((l) => l.bucket === "fixed").map((l) => ({ id: l.id, name: l.name, amount: l.monthly_base ?? l.monthly_target, dueDay: l.due_day ?? null }));
  const savings = k.lines.filter((l) => l.bucket === "savings").map((l) => ({ id: l.id, name: l.name, amount: l.monthly_base ?? l.monthly_target, dueDay: l.due_day ?? null }));
  const planned = k.lines.filter((l) => l.bucket === "planned").map((l) => ({ id: l.id, name: l.name, amount: monthlyShare(l), annual: l.annual_amount ?? 0, dueMonth: l.due_month ?? 12, lands: (l.due_month ?? 12) === nm }));
  const everyday = living.map((l) => ({ id: l.id, name: l.name, amount: Math.round(use(l)), target: l.target, avg3: l.avg3, last: l.last, months: l.months, trend: l.avg3 !== null && l.last !== null ? (l.last > l.avg3 * 1.1 ? "rising" as const : l.last < l.avg3 * 0.9 ? "falling" as const : "steady" as const) : "steady" as const }));
  const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
  const commit = sum(on(fixed)) + sum(on(planned));
  const regularBase = sum(on(everyday));
  const buffer = (regularBase * bufferPct) / 100;
  const regular = regularBase + buffer;
  const income = k.income.value;
  const canSave = income - commit - regular;
  const savePlan = sum(on(savings));
  return {
    month: next, monthNum: nm, hasHistory, basis: hasHistory ? basis : "budget" as Basis,
    income: { expected: income, streams: k.streams.map((s) => ({ name: s.label ?? s.kind, amount: s.amount_monthly, day: s.payday ?? 1 })) },
    fixed, savings, planned, everyday, commit, regularBase, buffer, regular, needed: commit + regular, canSave, savePlan, gap: canSave - savePlan,
    landing: planned.filter((p) => p.lands),
    levers: levers(k, lines).filter((l) => !l.oneOff),
  };
}
export type NextRead = ReturnType<typeof nextRead>;

const r0 = (n: number) => Math.round(n);
/** The compact facts handed to Kairos for his read of a Plan page. */
export function reviewFacts(k: Kairos, view: "month" | "next", m: MonthRead, n: NextRead | null) {
  const lever = (l: Lever) => ({ move: l.title, why: l.detail, rupees: l.monthly, every_month: !l.oneOff, freedom_sooner: l.oneOff ? `${timeLabel(l.days)} of work` : timeLabel(l.days) });
  const base = { today: k.today, free_daily_earning: r0(k.fde.value), savings_plan_per_month: r0(k.totals.savings), goal: k.goal ? { name: k.goal.name, amount: k.goal.input.amount, saved: r0(k.goal.input.saved), agreed_freedom_date: k.planDate ?? "not agreed" } : null };
  if (view === "month") return { ...base, view: "this month",
    day: `${m.day} of ${m.dim}`,
    income: { expected: r0(m.income.expected), received: r0(m.income.received), still_to_arrive: r0(m.income.toCome), streams: m.income.streams.map((s) => `${s.name}: ${inr(s.amount)}, expected by day ${s.dueDay} of the month (today is day ${m.day}), ${s.state === "received" ? "received" : s.state === "late" ? "LATE, not received" : "not due yet"}`) },
    going_out: { spent_so_far: r0(m.out.soFar), likely_by_month_end: r0(m.out.end), bills_still_to_pay: r0(m.out.fixedLeft), daily_living_target: r0(m.out.livingTarget), daily_living_spent: r0(m.out.livingSpent), daily_living_heading_for: r0(m.out.livingHeading) },
    you_keep: { planned: r0(m.keep.plan), likely: r0(m.keep.end), difference: r0(m.keep.gap), already_moved_to_savings: r0(m.keep.movedSoFar) },
    lines: m.lines.map((l) => ({ name: l.name, target: r0(l.target), spent: r0(l.spent), usual_by_now: r0(l.usualByNow), heading_for: r0(l.headingFor), three_month_average: l.avg3 === null ? null : r0(l.avg3), state: l.state, biggest_this_month: l.topMerchant ? `${l.topMerchant.name} ${inr(l.topMerchant.amount)}` : null })),
    savings_moves: m.levers.map(lever),
  };
  return { ...base, view: "next month", month: n!.month.slice(0, 7), basis: n!.basis === "avg3" ? "three-month average" : n!.basis === "last" ? "last month" : "budget targets",
    income_expected: r0(n!.income.expected), income_streams: n!.income.streams.map((s) => `${s.name}: ${inr(s.amount)} around day ${s.day}`),
    commitments: r0(n!.commit), regular_spend_with_buffer: r0(n!.regular), buffer: r0(n!.buffer), needed_to_run_the_month: r0(n!.needed),
    can_save: r0(n!.canSave), savings_plan: r0(n!.savePlan), difference: r0(n!.gap),
    planned_extras_landing: n!.landing.map((p) => `${p.name}: ${inr(p.annual)}`),
    lines: n!.everyday.map((l) => ({ name: l.name, target: r0(l.target), forecast: l.amount, three_month_average: l.avg3 === null ? null : r0(l.avg3), last_month: l.last === null ? null : r0(l.last), trend: l.trend })),
    savings_moves: n!.levers.map(lever),
  };
}
