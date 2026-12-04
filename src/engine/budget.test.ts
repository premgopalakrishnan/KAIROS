import { describe, expect, it } from "vitest";
import { bucketTotals, extraDays, freeDailyEarning, incomeStatus, inr, monthStatus, plannedPot, safeToSpendToday, suggestCover, timeBanked, timeLabel, type BudgetCategory } from "./budget";

const cat = (id: string, bucket: string, t: number, extra: Partial<BudgetCategory> = {}): BudgetCategory => ({ id, name: id, bucket, monthly_target: t, annual_amount: null, due_month: null, due_day: null, ...extra });

describe("time labels", () => {
  it("picks the unit", () => {
    expect(timeLabel(11)).toBe("11 days");
    expect(timeLabel(1)).toBe("1 day");
    expect(timeLabel(30)).toBe("4 weeks 2 days");
    expect(timeLabel(132)).toBe("4 months 12 days");
    expect(timeLabel(820)).toBe("2 years 3 months");
    expect(timeLabel(365)).toBe("1 year");
  });
});

describe("money as time", () => {
  it("free daily earning and the phone", () => {
    const fde = freeDailyEarning(145000, 63000).value;
    expect(Math.round(fde)).toBe(2733);
    expect(Math.round(extraDays(30000, fde).value!)).toBe(11);
  });
  it("planned extras park a twelfth", () => {
    const cats = [cat("emi", "fixed", 63000), cat("fest", "planned", 0, { annual_amount: 36000, due_month: 10 }), cat("g", "living", 45000)];
    expect(bucketTotals(cats)).toEqual({ fixed: 63000, savings: 0, planned: 3000, living: 45000 });
    const pot = plannedPot(cats[1], "2026-12-04");
    expect(pot.parked).toBe(6000); // Nov, Dec
    expect(pot.monthsToNext).toBe(10);
  });
});

describe("the month", () => {
  const cats = [cat("groc", "living", 14000), cat("eat", "living", 6000), cat("fuel", "living", 7000), cat("shop", "living", 8000)];
  const t = (id: string, cid: string, amt: number, d = "2026-12-20") => ({ id, txn_date: d, amount: amt, direction: "debit" as const, category_id: cid });
  const txns = [t("1", "groc", 12000), t("2", "eat", 2000), t("3", "fuel", 2500), t("4", "shop", 13000)];
  it("status and safe to spend", () => {
    const s = monthStatus(cats, txns, "2026-12-20");
    expect(s.buckets.living.spent).toBe(29500);
    expect(s.lines.find((l) => l.cat.id === "shop")!.state).toBe("over");
    expect(s.lines.find((l) => l.cat.id === "groc")!.state).toBe("near");
    expect(safeToSpendToday(s.buckets.living, "2026-12-20").value).toBe(Math.floor((35000 - 29500) / 12));
  });
  it("cover comes from lines under pace, not from groceries", () => {
    const s = monthStatus(cats, txns, "2026-12-20");
    const c = suggestCover(s.lines.find((l) => l.cat.id === "shop")!, s.lines);
    expect(c.need).toBe(5000);
    expect(c.take.some((x) => x.id === "groc")).toBe(false);
    expect(c.take.reduce((a, x) => a + x.amount, 0) + c.uncovered).toBe(5000);
  });
});

describe("income and time banked", () => {
  it("flags a late stream", () => {
    const st = incomeStatus([{ id: "s", kind: "salary", label: "Salary", amount_monthly: 120000, payday: 1 }, { id: "r", kind: "rent", label: "Rent", amount_monthly: 25000, payday: 5 }],
      [{ id: "x", txn_date: "2026-12-01", amount: 120000, direction: "credit", category_id: null, income_source_id: "s" }], "2026-12-07");
    expect(st.map((x) => x.state)).toEqual(["received", "late"]);
  });
  it("banks time", () => {
    const tb = timeBanked({ bankedStart: 180000, trackingSince: "2026-06-01", txns: [{ id: "1", txn_date: "2026-07-07", amount: 180000, direction: "debit", category_id: "sav" }], savingsIds: new Set(["sav"]), fde: 82000 / 30, today: "2026-12-04" });
    expect(timeLabel(tb.days.value)).toBe("4 months 12 days");
  });
  it("formats rupees the Indian way", () => {
    expect(inr(145000)).toBe("₹1,45,000");
    expect(inr(-5000)).toBe("−₹5,000");
  });
});

import { billsDue, eveningSnapshot } from "./budget";
describe("notifications", () => {
  const cats = [cat("groc", "living", 14000), cat("shop", "living", 8000), cat("car", "fixed", 14500, { due_day: 10 })];
  const txns = [
    { id: "1", txn_date: "2026-12-06", amount: 1840, direction: "debit" as const, category_id: "groc" },
    { id: "2", txn_date: "2026-12-02", amount: 13000, direction: "debit" as const, category_id: "shop" },
  ];
  it("writes the 10 PM snapshot", () => {
    const s = eveningSnapshot(cats, txns, "2026-12-06");
    expect(s.body).toBe("Today you spent ₹1,840. Month to date: ₹14,840 of ₹22,000 (67%), day 6 of 31. shop is over; everything else is on track.");
  });
  it("finds bills due within 3 days", () => {
    expect(billsDue(cats, txns, "2026-12-07").map((b) => b.cat.id)).toEqual(["car"]);
    expect(billsDue(cats, txns, "2026-12-04")).toEqual([]);
  });
});

import { onlineView, recurring, typeOf } from "./insights";
describe("insights", () => {
  const t = (d: string, a: number, m: string, extra: object = {}) => ({ id: d + m, txn_date: d, amount: a, direction: "debit" as const, category_id: "shop", merchant_raw: m, online: true, ...extra });
  it("finds recurring charges and price rises", () => {
    const tx = ["2026-08-04", "2026-09-04", "2026-10-04"].map((d) => t(d, 499, "Netflix")).concat([t("2026-11-04", 649, "Netflix")]);
    expect(recurring(tx, "2026-12-04")).toEqual([{ name: "Netflix", monthly: 649, rose: 150 }]);
  });
  it("groups online shopping", () => {
    const v = onlineView([t("2026-12-02", 9800, "Amazon (sale): air fryer and headphones"), t("2026-12-03", 3200, "Myntra (sale)")], [cat("shop", "living", 8000, { name: "Shopping" })], "2026-12-04");
    expect(v.thisMonth).toBe(13000);
    expect(v.byStore.map((x) => x.label)).toEqual(["Amazon", "Myntra"]);
    expect(typeOf("Myntra (sale)")).toBe("Clothes");
  });
});

import { raiseTo, sizeOf, sooner, goalStatus, yearsMonths, futureValue, monthsToReach } from "./goal";
describe("goal coach", () => {
  const g = { amount: 5000000, saved: 375000, pace: 30000, income: 145000, living: 45000 };
  it("grows savings at 11% a year", () => {
    expect(Math.round(futureValue(100000, 0, 12))).toBe(111572); // monthly compounding
    expect(monthsToReach(5000000, 375000, 30000)).toBeLessThan(155); // growth gets there sooner than plain saving
  });
  it("sizes a goal by months at today's pace, with growth", () => {
    expect(sizeOf(g).size).toBe("big");
    expect(sizeOf({ ...g, amount: 600000 }).size).toBe("small");
  });
  it("suggests a bigger goal for a small one", () => {
    expect(raiseTo({ ...g, amount: 600000 })).toBeGreaterThan(1200000 - 1);
  });
  it("splits the gap into cuts and extra income, cuts never above a fifth of living", () => {
    const s = sooner(g, 60); // with 11% growth the monthly need is below the plain 77,083
    expect(s.perMonth).toBeLessThan(77083);
    expect(s.perMonth).toBeGreaterThan(50000);
    expect(s.cut).toBeLessThanOrEqual(9000);
    expect(s.extra + s.cut).toBeGreaterThanOrEqual(Math.round(s.gap));
  });
  it("reports on-track against an agreed date", () => {
    const st = goalStatus(g, "2026-12-04", "2031-12-01");
    expect(st.monthsToDate).toBe(60);
    expect(st.onTrack).toBe(false);
    expect(yearsMonths(155)).toBe("12 years 11 months");
  });
});
