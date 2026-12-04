/* History for the demo's notification centre: payday snapshot on the 1st and the last few 10 PM summaries. */
import { bucketTotals, eveningSnapshot, inr, type BudgetCategory, type Txn } from "../engine/budget";

const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

export function demoNudges(today: string, lines: BudgetCategory[], txns: Txn[], salary: number) {
  const out: { kind: string; body: string; data: Record<string, unknown>; created_at: string; read_at: string | null }[] = [];
  const m0 = today.slice(0, 8) + "01";
  const t = bucketTotals(lines);
  out.push({ kind: "income_landed", body: `Salary of ${inr(salary)} arrived. This month's budget: Fixed ${inr(t.fixed)} · Savings ${inr(t.savings)} · Planned ${inr(t.planned)} · Daily living ${inr(t.living)}. Same split, or change it?`, data: { amount: salary }, created_at: at(m0, "09:12"), read_at: at(m0, "09:30") });
  const day = Number(today.slice(8, 10));
  for (let d = Math.max(1, day - 3); d < day; d++) {
    const ds = today.slice(0, 8) + String(d).padStart(2, "0");
    const s = eveningSnapshot(lines, txns, ds);
    out.push({ kind: "daily_snapshot", body: s.body, data: { spent_today: s.spentToday, spent: s.spent, target: s.target }, created_at: at(ds, "22:00"), read_at: d < day - 1 ? at(ds, "22:10") : null });
  }
  return out.reverse();
}
