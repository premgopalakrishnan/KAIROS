import { addMonths, inr, monthOf, timeLabel } from "@/engine/budget";
import { recurring } from "@/engine/insights";
import type { Transaction } from "@/engine/types";
import type { Kairos } from "./kairos";
import { timeToReach, yearsMonths } from "@/engine/goal";

/* ---------- the time meter: is this month buying time back, or costing it? ----------
   Every driver is measured "as of today" against the plan, in days of work.
   Positive = time won (needle swings left, green). Negative = time lost (right, red). */
export interface Driver { key: string; label: string; days: number; note: string }

export function timeMeter(k: Kairos) {
  const f = Math.max(0.03, k.status.dayFrac);
  const b = k.status.buckets;
  const d = (amt: number) => (k.fde.value ? amt / k.fde.value : 0);
  const savedThisMonth = k.banked.thisMonthDays * k.fde.value;
  const drivers: Driver[] = [];

  if (b.living.target) {
    const gap = b.living.target * f - b.living.spent;
    drivers.push({ key: "living", label: "Daily living", days: d(gap),
      note: gap >= 0 ? `${inr(gap)} under today's even share` : `${inr(-gap)} over today's even share` });
  }
  if (k.totals.savings) {
    const t = k.totals.savings;
    const gap = savedThisMonth >= t ? savedThisMonth - t : f > 0.5 ? -(t - savedThisMonth) * (f - 0.5) * 2 : 0;
    drivers.push({ key: "savings", label: "Savings", days: d(gap),
      note: savedThisMonth >= t ? (gap > 0 ? `${inr(gap)} more than planned` : "Done for the month") : `${inr(t - savedThisMonth)} still to put away` });
  }
  if (b.planned.target) {
    const over = Math.max(0, b.planned.spent - b.planned.target);
    drivers.push({ key: "planned", label: "Planned extras", days: -d(over), note: over ? `${inr(over)} over plan` : `${inr(b.planned.target - b.planned.spent)} still free` });
  }
  const unsorted = (k.txns as Transaction[]).filter((t) => t.direction === "debit" && monthOf(t.txn_date) === k.month && !t.category_id).reduce((s, t) => s + t.amount, 0);
  if (unsorted) drivers.push({ key: "unsorted", label: "Not sorted yet", days: -d(unsorted) * 0.25, note: `${inr(unsorted)} Kairos can't place yet` });

  const days = drivers.reduce((s, x) => s + x.days, 0);
  // the three panels around the needle: what's saved, what's spent, where the month ends
  const spentAll = b.living.spent + b.fixed.spent + b.planned.spent + unsorted;
  const projLiving = b.living.spent / Math.max(0.25, k.status.dayFrac);
  const plannedOver = Math.max(0, b.planned.spent - b.planned.target);
  const endSaved = Math.max(0, k.totals.savings + (b.living.target - projLiving) - plannedOver); // if today's pace holds
  const holdSaved = Math.max(0, k.totals.savings - plannedOver - Math.max(0, b.living.spent - b.living.target)); // if Daily living keeps to its target from here
  const panels = {
    saved: savedThisMonth, savingsPlan: k.totals.savings, incomeIn: k.incomeThisMonth, incomeExp: k.income.value,
    spent: spentAll, living: b.living.spent, livingTarget: b.living.target, livingShare: b.living.target * f, fixedPaid: b.fixed.spent, fixedTarget: b.fixed.target,
    projLiving, endSaved, endDays: d(endSaved), holdSaved, holdDays: d(holdSaved), perDay: k.safe.value,
    banked: k.banked.saved, planned: b.planned.spent, plannedTarget: b.planned.target,
  };
  const tone: "win" | "even" | "loss" = days > 0.5 ? "win" : days < -0.5 ? "loss" : "even";
  const line = tone === "win" ? `You are ${timeLabel(days)} ahead of plan. That's time bought back.`
    : tone === "loss" ? `You are ${timeLabel(-days)} behind plan. That's extra work you'll owe.`
    : "Right on plan. Hold the line.";
  return { days, drivers, tone, line, panels };
}

/* ---------- today's dose: three small moves, ranked by how much time each wins ---------- */
export interface Dose { id: string; icon: "shield" | "cut" | "repeat" | "target" | "inbox" | "lock" | "calendar"; title: string; body: string; days: number; go?: string; ask?: string }

const SUBS = /netflix|spotify|prime|hotstar|youtube|apple|google|zee5|sonyliv|jio ?cinema|audible|kindle|gym|cult/i;

export function dailyDose(k: Kairos, meterDays: number): Dose[] {
  const out: Dose[] = [];
  const d = (amt: number) => (k.fde.value ? amt / k.fde.value : 0);
  const f = Math.max(0.03, k.status.dayFrac);
  const name = (t: Transaction) => k.merchantName(t);
  const debits = (k.txns as Transaction[]).filter((t) => t.direction === "debit" && t.category_id && k.bucketOf(t) === "living");

  if (k.status.buckets.living.target) out.push({ id: "safe", icon: "shield", title: `Keep today under ${inr(k.safe.value)}`,
    body: k.safe.value ? "Stay under this and Daily living ends the month on budget." : "Daily living is used up. Every rupee today comes out of something else.", days: 0.2, go: "budget" });

  // the merchant running furthest ahead of its usual month
  const prev = [1, 2, 3].map((i) => monthOf(addMonths(k.today, -i)));
  const cur = new Map<string, number>(), usual = new Map<string, number>();
  for (const t of debits) {
    const m = monthOf(t.txn_date), n = name(t);
    if (m === k.month) cur.set(n, (cur.get(n) ?? 0) + t.amount);
    else if (prev.includes(m)) usual.set(n, (usual.get(n) ?? 0) + t.amount / 3);
  }
  const hot = [...cur].map(([n, v]) => ({ n, over: v - (usual.get(n) ?? 0) * f })).filter((x) => x.over > 500 && usual.has(x.n)).sort((a, b) => b.over - a.over)[0];
  if (hot) out.push({ id: "hot", icon: "cut", title: `${hot.n} is running hot`, body: `${inr(hot.over)} ahead of your usual pace this month. Skip it for a week and win back ${timeLabel(d(hot.over))}.`, days: d(hot.over), go: "spend" });

  const subs = recurring(k.txns as never, k.today).filter((r) => SUBS.test(r.name));
  const subTotal = subs.reduce((s, r) => s + r.monthly, 0);
  if (subs.length >= 2) out.push({ id: "subs", icon: "repeat", title: `${subs.length} subscriptions, ${inr(subTotal)} a month`, body: `That's ${timeLabel(d(subTotal * 12))} of work a year. Cancel the one you used least this month.`, days: d(subTotal * 12) / 6, go: "trends" });

  if (k.goal && k.goal.input.pace > 0) {
    const left = Math.max(0, k.goal.input.amount - k.goal.input.saved);
    const extra = Math.max(1000, Math.round(k.goal.input.pace * 0.1 / 500) * 500);
    const t0 = new Date(k.today + "T00:00:00");
    const a = timeToReach(k.goal.input.amount, k.goal.input.saved, k.goal.input.pace, k.growth, t0), b = timeToReach(k.goal.input.amount, k.goal.input.saved, k.goal.input.pace + extra, k.growth, t0);
    const gain = a && b ? a.totalDays - b.totalDays : 0;
    if (left > 0 && gain >= 15) out.push({ id: "goal", icon: "target", title: `${inr(extra)} more a month`, body: `Put it into savings every month and "${k.goal.name}" arrives ${timeLabel(gain)} sooner.`, days: d(extra), go: "plan" });
  }

  if (meterDays > 1 && k.status.buckets.living.target) {
    const surplus = Math.max(0, k.status.buckets.living.target * f - k.status.buckets.living.spent);
    if (surplus > 500) out.push({ id: "lock", icon: "lock", title: `Lock in ${inr(Math.round(surplus / 100) * 100)}`, body: "You're ahead this month. Move it to savings today, before it gets spent.", days: d(surplus), go: "budget" });
  }

  const clar = k.clarify.length;
  if (clar) out.push({ id: "clarify", icon: "inbox", title: `${clar} item${clar > 1 ? "s" : ""} to clarify`, body: "One minute. Kairos learns the payee and never asks again.", days: 0.15, go: "clarify" });

  const bill = k.alerts.find((a) => a.kind === "bill_due");
  if (bill) out.push({ id: "bill", icon: "calendar", title: bill.title, body: bill.body, days: 0.1, go: "plan" });

  return out.sort((a, b) => b.days - a.days).slice(0, 3);
}

export const DOSE_ASK = "Give me today's plan: three specific things I should do this week to save more time, based on how this month is going. Be blunt.";

/* ---------- the freedom clock: the day work becomes optional, as planned and as it now stands ---------- */
/** Within this many days of the agreed date counts as on time, everywhere. */
export const ON_TIME_DAYS = 15;
export function freedomClock(k: Kairos, meterDays: number) {
  const g = k.goal;
  if (!g || !g.input.amount) return null;
  const today = new Date(k.today + "T00:00:00");
  // the agreed date is only ever the one the household agreed to; it is never worked out on the fly
  const planned = k.planDate ? new Date(k.planDate + "T00:00:00") : null;
  const base = timeToReach(g.input.amount, g.input.saved, Math.max(0, k.pace), k.growth, today);
  if (!base) return { planned, now: null, pace: null as Date | null, paceIn: "", driftDays: 0, shiftDays: 0, onTime: true, progress: Math.min(1, g.input.saved / g.input.amount), start: k.trackingSince };
  // this month's drift: rupees ahead/behind plan push the day by how many months of saving they are worth
  const monthly = Math.max(1, k.pace || k.totals.savings);
  const driftDays = Math.round((-(meterDays * k.fde.value) / monthly) * 30.44);
  const now = new Date(base.date.getTime() + driftDays * 864e5);
  const shiftDays = planned ? Math.round((now.getTime() - planned.getTime()) / 864e5) : 0;
  return { planned, now, pace: base.date as Date | null, paceIn: yearsMonths(base.years * 12 + base.months), driftDays, shiftDays, onTime: Math.abs(shiftDays) <= ON_TIME_DAYS, progress: Math.min(1, g.input.saved / g.input.amount), start: k.trackingSince };
}
