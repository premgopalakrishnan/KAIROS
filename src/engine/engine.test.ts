import { describe, expect, it } from "vitest";
import {
  adviserCheck, daysCost, daysWon, findLeaks, futureValue, monthlyAmount, monthsToTarget, payCycle,
  recommendPlan, requiredMonthly, safeToSpend, spanLabel, takeHome,
} from "./engine";
import type { Category, Commitment, Goal, IncomeSource, Transaction } from "./types";

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: "g1", name: "Goa", photo_url: null, target: 100000, already_saved: 0,
  target_date: "2027-12-01", priority: 1, is_focus: true, growth_rate: 0, ...over,
});
const inc = (amount: number, varies = false): IncomeSource => ({ id: "i", kind: "salary", label: null, amount_monthly: amount, payday: 1, varies });
const com = (over: Partial<Commitment>): Commitment => ({
  id: Math.random().toString(), kind: "rent", option_type: null, label: "x", amount: 0, frequency: "monthly",
  due_day: 5, start_date: "2020-01-01", end_date: null, goal_id: null, growth_rate: null, counts_as: "fixed", ...over,
});
const extra = { user_id: null, sort: 0, monthly_target: 0, annual_amount: null, due_month: null, due_day: null, online_split: false };
const cats: Category[] = [
  { id: "food", name: "Food", bucket: "lifestyle", icon: null, color: null, ...extra },
  { id: "rent", name: "Rent", bucket: "fixed", icon: null, color: null, ...extra },
  { id: "groc", name: "Groceries", bucket: "living", icon: null, color: null, ...extra },
];
const tx = (over: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), txn_date: "2026-12-02", amount: 100, direction: "debit", merchant_id: null,
  merchant_raw: "Swiggy", category_id: "food", channel: "upi", online: true, source: "mail", income_source_id: null,
  commitment_id: null, needs_sort: false, edited: false, is_demo: false, note: null, ...over,
});

describe("growth maths", () => {
  it("matches the brief example: 1.9 Cr at 7% for 2 years ≈ 2.18 Cr", () => {
    const v = futureValue(1.9e7, 0, 7, 24);
    expect(v / 1e7).toBeCloseTo(2.18, 1);
  });
  it("required monthly and months-to-target agree with each other", () => {
    const pmt = requiredMonthly(500000, 50000, 8, 36);
    const m = monthsToTarget(500000, 50000, pmt, 8)!;
    expect(m).toBeCloseTo(36, 0);
  });
  it("zero growth is straight division", () => {
    expect(monthsToTarget(120000, 0, 10000, 0)).toBeCloseTo(12, 5);
  });
});

describe("commitments", () => {
  it("turns a yearly premium into a monthly set-aside", () => {
    expect(monthlyAmount(com({ amount: 24000, frequency: "yearly" }), "2026-12-04")).toBe(2000);
  });
  it("an ended EMI frees the money", () => {
    expect(monthlyAmount(com({ amount: 15000, end_date: "2026-11-30" }), "2026-12-04")).toBe(0);
  });
});

describe("take-home", () => {
  it("plans variable income on 85%", () => {
    expect(takeHome([inc(100000), inc(20000, true)]).value).toBe(117000);
  });
});

describe("daysCost and pace", () => {
  it("₹10,000 at ₹30,000 a month costs 10 days", () => {
    expect(daysCost(10000, 30000).value).toBe(10);
  });
  it("labels spans", () => {
    expect(spanLabel(12)).toBe("12 days");
    expect(spanLabel(61)).toBe("2 months");
  });
});

describe("plan", () => {
  const base = {
    today: "2026-12-04",
    incomes: [inc(140000)],
    goals: [goal({ target: 300000, target_date: "2027-12-04" })],
    livingBasics: 30000,
    cushionMonthsNow: 3,
  };
  it("splits take-home into buckets that add back up", () => {
    const r = recommendPlan({ ...base, commitments: [com({ amount: 30000 }), com({ kind: "vehicle_emi", amount: 12000 })], push: "balanced" });
    const s = r.split;
    expect(s.fixed + s.living + s.lifestyle + s.cushion + s.goals).toBeCloseTo(140000, 0);
    expect(s.fixed).toBe(42000);
    expect(s.goals).toBe(28000); // 20% of 140k, cushion already full
    expect(r.goalContrib.g1).toBe(28000);
  });
  it("warns when EMIs exceed 40% of take-home", () => {
    const r = recommendPlan({ ...base, commitments: [com({ kind: "home_emi", amount: 60000 })], push: "comfortable" });
    expect(r.warnings.join(" ")).toMatch(/EMIs take 43%/);
  });
  it("sends part of the saving to the cushion until it is full", () => {
    const r = recommendPlan({ ...base, cushionMonthsNow: 0, commitments: [], push: "balanced" });
    expect(r.split.cushion).toBeGreaterThan(0);
    expect(r.split.cushion + r.split.goals).toBe(28000);
  });
  it("a linked SIP counts toward its goal and is not double counted", () => {
    const sip = com({ kind: "saving", counts_as: "saving", amount: 10000, goal_id: "g1" });
    const r = recommendPlan({ ...base, commitments: [sip], push: "balanced" });
    expect(r.split.goals).toBe(28000);
    expect(r.goalContrib.g1).toBe(28000);
  });
});

describe("safe to spend", () => {
  it("divides what is left of day-to-day money by days to payday", () => {
    const split = { fixed: 40000, living: 30000, lifestyle: 40000, cushion: 0, goals: 30000 };
    const r = safeToSpend("2026-12-11", 1, split, [tx({ txn_date: "2026-12-05", amount: 10000 }), tx({ category_id: "rent", amount: 30000 })], cats);
    // left = 70000 - 10000 = 60000 ; 1 Dec → 1 Jan, 21 days from 11 Dec
    expect(r.inputs.daysToPayday).toBe(21);
    expect(r.value).toBe(Math.round(60000 / 21));
  });
  it("pay cycle handles short months", () => {
    expect(payCycle("2027-02-15", 31)).toMatchObject({ start: "2027-01-31", next: "2027-02-28" });
  });
});

describe("days won", () => {
  it("a surplus pulls the focus goal closer", () => {
    const r = daysWon(15000, goal(), 30000, "2026-12-04");
    expect(r.value).toBe(15);
  });
  it("an overspend pushes it out", () => {
    expect(daysWon(-6000, goal(), 30000, "2026-12-04").value).toBe(-6);
  });
});

describe("adviser", () => {
  it("flags a target the plan will overshoot", () => {
    const a = adviserCheck(goal({ target: 1.9e7, already_saved: 1.9e7, growth_rate: 7, target_date: "2028-12-04" }), 0, "2026-12-04", 0);
    expect(a.kind).toBe("over");
    expect(a.message).toMatch(/2.18 Cr/);
  });
  it("gives three levers with numbers when short", () => {
    const a = adviserCheck(goal({ target: 600000, target_date: "2027-12-04" }), 20000, "2026-12-04", 40000);
    expect(a.kind).toBe("short");
    expect(a.levers).toHaveLength(3);
    expect(a.levers[1].detail).toMatch(/Move ₹30,0\d\d a month/);
  });
});

describe("leaks", () => {
  it("finds a subscription and its price rise", () => {
    const t = ["2026-09-03", "2026-10-03", "2026-11-03"].map((dt, i) => tx({ txn_date: dt, amount: i === 2 ? 649 : 499, merchant_raw: "Netflix" }));
    const l = findLeaks(t, (x) => x.merchant_raw!, "2026-12-04", 30000);
    expect(l.map((x) => x.kind).sort()).toEqual(["price_rise", "subscription"]);
  });
});
