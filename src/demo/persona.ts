/*
 * Demo persona: "Arjun Rao", a fictional salaried professional in Bengaluru.
 * Nothing here is real data. The generator is anchored to `today`, so the six months of history
 * always end today. Same seed → same story, so every Reset gives judges the identical starting point.
 */
import { addDays, d, iso, recommendPlan, round } from "../engine/engine";
import type { Commitment, Goal, IncomeSource } from "../engine/types";

type Rand = () => number;
function mulberry32(seed: number): Rand {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeedTxn {
  id: string;
  txn_date: string;
  amount: number;
  direction: "debit" | "credit";
  merchant: string | null; // clean merchant name
  merchant_raw: string;
  category: string | null; // system category name
  channel: "upi" | "card" | "netbanking" | "cash" | "nach" | "atm" | "other";
  online: boolean;
  source: "mail" | "manual" | "statement";
  commitment_key: string | null;
  needs_sort: boolean;
  confidence: number;
}

export interface Persona {
  profile: { name: string; payday: number; push_level: "balanced"; cushion_months_now: number; onboarded: true };
  incomes: Omit<IncomeSource, "id">[];
  goals: (Omit<Goal, "id"> & { key: string })[];
  commitments: (Omit<Commitment, "id" | "goal_id"> & { key: string; goal_key: string | null })[];
  kitties: { category: string; monthly_limit: number }[];
  merchants: { clean_name: string; category: string; online: boolean }[];
  transactions: SeedTxn[];
  planStart: string;
  livingBasics: number;
}

const firstOfMonth = (isoDate: string, back = 0) => {
  const t = d(isoDate);
  return iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - back, 1)));
};
const onDay = (monthStart: string, day: number) => {
  const t = d(monthStart);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(day, last))));
};

export function buildPersona(today: string, uuid: () => string = () => crypto.randomUUID()): Persona {
  const r = mulberry32(20261206);
  const between = (a: number, b: number) => a + r() * (b - a);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const money = (a: number, b: number, step = 10) => Math.round(between(a, b) / step) * step;

  const planStart = firstOfMonth(today, 6);
  const months = Array.from({ length: 7 }, (_, i) => firstOfMonth(today, 6 - i)); // 6 past months + current

  const incomes: Persona["incomes"] = [
    { kind: "salary", label: "Salary", amount_monthly: 145000, payday: 1, varies: false },
    { kind: "freelance", label: "Weekend design work", amount_monthly: 10000, payday: null, varies: true },
  ];

  const goals: Persona["goals"] = [
    { key: "goa", name: "Family trip to Goa", photo_url: "/goals/goa.jpg", target: 120000, already_saved: 35000, target_date: addDays(today, 165), priority: 1, is_focus: true, growth_rate: 0 },
    { key: "bike", name: "New bike", photo_url: "/goals/bike.jpg", target: 120000, already_saved: 20000, target_date: addDays(today, 600), priority: 2, is_focus: false, growth_rate: 6 },
    { key: "house", name: "House down payment", photo_url: "/goals/house.jpg", target: 1500000, already_saved: 420000, target_date: addDays(today, 1800), priority: 3, is_focus: false, growth_rate: 8 },
  ];

  const commitments: Persona["commitments"] = [
    { key: "rent", kind: "rent", option_type: null, label: "House rent", amount: 32000, frequency: "monthly", due_day: 5, start_date: "2024-04-01", end_date: null, goal_key: null, growth_rate: null, counts_as: "fixed" },
    { key: "car", kind: "vehicle_emi", option_type: "Vehicle loan", label: "Car loan EMI", amount: 14500, frequency: "monthly", due_day: 10, start_date: "2023-09-10", end_date: addDays(today, 620), goal_key: null, growth_rate: null, counts_as: "fixed" },
    { key: "term", kind: "insurance_protection", option_type: "Term cover", label: "Term insurance", amount: 18000, frequency: "yearly", due_day: 20, start_date: "2022-03-20", end_date: null, goal_key: null, growth_rate: null, counts_as: "fixed" },
    { key: "health", kind: "insurance_protection", option_type: "Health cover", label: "Family health insurance", amount: 24000, frequency: "yearly", due_day: 18, start_date: "2023-07-18", end_date: null, goal_key: null, growth_rate: null, counts_as: "fixed" },
    { key: "sip", kind: "saving", option_type: "MF SIP", label: "Index fund SIP", amount: 10000, frequency: "monthly", due_day: 7, start_date: "2024-01-07", end_date: null, goal_key: "house", growth_rate: 10, counts_as: "saving" },
    { key: "lic", kind: "insurance_saving", option_type: "Endowment", label: "LIC endowment", amount: 30000, frequency: "yearly", due_day: 12, start_date: "2021-01-12", end_date: null, goal_key: null, growth_rate: 5, counts_as: "saving" },
  ];

  const kitties = [
    { category: "Groceries", monthly_limit: 12000 },
    { category: "Food & Dining", monthly_limit: 9000 },
    { category: "Shopping", monthly_limit: 8000 },
    { category: "Transport", monthly_limit: 3500 },
    { category: "Fuel", monthly_limit: 4000 },
    { category: "Bills & Utilities", monthly_limit: 5000 },
    { category: "Entertainment", monthly_limit: 2500 },
    { category: "Subscriptions", monthly_limit: 3000 },
    { category: "Personal care", monthly_limit: 1500 },
  ];

  // merchant: [category, online, channel, perMonth [min,max], amount [min,max], days]
  type M = [string, string, boolean, SeedTxn["channel"], [number, number], [number, number]];
  const recurringVariable: M[] = [
    ["BigBasket", "Groceries", true, "upi", [2, 3], [1400, 3200]],
    ["Sri Ganesh Provisions", "Groceries", false, "upi", [4, 6], [180, 850]],
    ["Namdhari's Fresh", "Groceries", false, "card", [1, 2], [600, 1600]],
    ["Swiggy", "Food & Dining", true, "upi", [5, 8], [240, 780]],
    ["Zomato", "Food & Dining", true, "upi", [3, 6], [260, 820]],
    ["Chai Point", "Food & Dining", false, "upi", [8, 12], [60, 160]],
    ["Truffles", "Food & Dining", false, "card", [1, 2], [1400, 2800]],
    ["Amazon", "Shopping", true, "card", [1, 3], [450, 3200]],
    ["Meghana Foods", "Food & Dining", false, "upi", [1, 3], [900, 2200]],
    ["Toit", "Food & Dining", false, "card", [0, 2], [1800, 3600]],
    ["FirstCry", "Shopping", true, "upi", [1, 2], [700, 2400]],
    ["Decathlon", "Shopping", false, "card", [0, 1], [1200, 3800]],
    ["Third Wave Coffee", "Food & Dining", false, "upi", [3, 6], [220, 420]],
    ["Myntra", "Shopping", true, "upi", [0, 1], [900, 2600]],
    ["Uber", "Transport", true, "upi", [4, 7], [140, 420]],
    ["Rapido", "Transport", true, "upi", [3, 5], [60, 160]],
    ["Namma Metro", "Transport", false, "upi", [1, 1], [500, 500]],
    ["Indian Oil", "Fuel", false, "card", [2, 2], [1600, 2200]],
    ["Apollo Pharmacy", "Health", false, "upi", [1, 2], [220, 1100]],
    ["BookMyShow", "Entertainment", true, "upi", [1, 2], [450, 1300]],
    ["Toni & Guy", "Personal care", false, "card", [0, 1], [700, 1500]],
  ];

  const txns: SeedTxn[] = [];
  const add = (t: Omit<SeedTxn, "id" | "confidence" | "needs_sort" | "source"> & Partial<Pick<SeedTxn, "confidence" | "needs_sort" | "source">>) => {
    if (t.txn_date > today) return;
    txns.push({ id: uuid(), source: "mail", needs_sort: false, confidence: 0.96, ...t });
  };

  months.forEach((m, mi) => {
    const isCurrent = mi === months.length - 1;
    const age = months.length - 1 - mi; // 0 = this month

    // income
    add({ txn_date: onDay(m, 1), amount: 145000, direction: "credit", merchant: "Salary", merchant_raw: "NEFT CR-ACME SOFTWARE PVT LTD-SALARY", category: "Salary", channel: "netbanking", online: true, commitment_key: null });
    if ([1, 3, 5].includes(mi)) add({ txn_date: onDay(m, 18), amount: money(9000, 21000, 500), direction: "credit", merchant: "Freelance", merchant_raw: "UPI CR from studio.pixel@okhdfcbank", category: "Other income", channel: "upi", online: true, commitment_key: null });

    // fixed & savings commitments (linked)
    add({ txn_date: onDay(m, 5), amount: 32000, direction: "debit", merchant: "Rent", merchant_raw: "UPI to ravi.shetty.home@oksbi", category: "Rent", channel: "upi", online: true, commitment_key: "rent" });
    add({ txn_date: onDay(m, 10), amount: 14500, direction: "debit", merchant: "Car loan EMI", merchant_raw: "NACH DR AUTO LOAN EMI", category: "EMI", channel: "nach", online: true, commitment_key: "car" });
    add({ txn_date: onDay(m, 7), amount: 10000, direction: "debit", merchant: "MF SIP", merchant_raw: "NACH DR INDEX FUND SIP", category: "Savings & SIP", channel: "nach", online: true, commitment_key: "sip" });
    if (mi === 1) add({ txn_date: onDay(m, 18), amount: 24000, direction: "debit", merchant: "Health insurance", merchant_raw: "Health insurance premium renewal", category: "Insurance", channel: "netbanking", online: true, commitment_key: "health" });

    // bills & household
    add({ txn_date: onDay(m, 2), amount: 7500, direction: "debit", merchant: "Little Oaks Daycare", merchant_raw: "UPI to littleoaks.daycare@okhdfcbank", category: "Education", channel: "upi", online: true, commitment_key: null });
    add({ txn_date: onDay(m, 3), amount: 4000, direction: "debit", merchant: "House help", merchant_raw: "UPI to lakshmi.help@okicici", category: "Household", channel: "upi", online: true, commitment_key: null });
    add({ txn_date: onDay(m, 14), amount: money(2100, 2900), direction: "debit", merchant: "BESCOM", merchant_raw: "BESCOM electricity bill", category: "Bills & Utilities", channel: "upi", online: true, commitment_key: null });
    add({ txn_date: onDay(m, 2), amount: 999, direction: "debit", merchant: "Airtel", merchant_raw: "Airtel postpaid", category: "Bills & Utilities", channel: "card", online: true, commitment_key: null });
    add({ txn_date: onDay(m, 6), amount: 1179, direction: "debit", merchant: "ACT Fibernet", merchant_raw: "ACT Fibernet broadband", category: "Bills & Utilities", channel: "upi", online: true, commitment_key: null });

    // subscriptions (Netflix price rise two months ago)
    add({ txn_date: onDay(m, 4), amount: age <= 2 ? 649 : 499, direction: "debit", merchant: "Netflix", merchant_raw: "NETFLIX.COM", category: "Subscriptions", channel: "card", online: true, commitment_key: null });
    add({ txn_date: onDay(m, 9), amount: 119, direction: "debit", merchant: "Spotify", merchant_raw: "Spotify India", category: "Subscriptions", channel: "card", online: true, commitment_key: null });
    add({ txn_date: onDay(m, 12), amount: 1999, direction: "debit", merchant: "Cult.fit", merchant_raw: "CULTFIT membership", category: "Subscriptions", channel: "upi", online: true, commitment_key: null });

    // everyday spending
    const lastDay = isCurrent ? d(today).getUTCDate() : 28;
    for (const [name, cat, online, channel, [cMin, cMax], [aMin, aMax]] of recurringVariable) {
      let n = Math.round(between(cMin, cMax));
      if (isCurrent) n = Math.round(n * (lastDay / 30));
      for (let k = 0; k < n; k++) {
        add({ txn_date: onDay(m, 1 + Math.floor(r() * lastDay)), amount: money(aMin, aMax), direction: "debit", merchant: name, merchant_raw: name, category: cat, channel, online, commitment_key: null });
      }
    }

    // story beats
    if (age === 4) { // a weekend in Coorg
      add({ txn_date: onDay(m, 16), amount: 8400, direction: "debit", merchant: "Coorg homestay", merchant_raw: "UPI to coorg.homestay@okaxis", category: "Travel", channel: "upi", online: true, commitment_key: null });
      add({ txn_date: onDay(m, 17), amount: 1900, direction: "debit", merchant: "Indian Oil", merchant_raw: "Indian Oil", category: "Fuel", channel: "card", online: false, commitment_key: null });
    }
    if (age === 2) { // festival month: new TV and gifts — the month that cost days
      add({ txn_date: onDay(m, 20), amount: 32000, direction: "debit", merchant: "Croma", merchant_raw: "CROMA RETAIL", category: "Shopping", channel: "card", online: false, commitment_key: null });
      add({ txn_date: onDay(m, 22), amount: 6500, direction: "debit", merchant: "Tanishq", merchant_raw: "Tanishq", category: "Gifts", channel: "card", online: false, commitment_key: null });
      add({ txn_date: onDay(m, 23), amount: 3200, direction: "debit", merchant: "Haldiram's", merchant_raw: "Haldiram's sweets", category: "Gifts", channel: "upi", online: false, commitment_key: null });
    }
    if (age === 1) add({ txn_date: onDay(m, 24), amount: 2400, direction: "debit", merchant: "Cash", merchant_raw: "Cash: auto + vegetables", category: "Groceries", channel: "cash", online: false, commitment_key: null, source: "manual", confidence: 1 });
  });

  // a few unclear transfers waiting in Sort
  for (let k = 0; k < 4; k++) {
    add({ txn_date: addDays(today, -1 - k * 3), amount: pick([300, 500, 750, 1200, 2000]), direction: "debit", merchant: null, merchant_raw: pick(["UPI to 98xxxxxx21@okaxis", "UPI to rk.traders@ybl", "UPI to 9xxxxxx440@paytm", "UPI to m.joseph@oksbi"]), category: null, channel: "upi", online: true, commitment_key: null, needs_sort: true, confidence: 0.4 });
  }

  txns.sort((a, b) => a.txn_date.localeCompare(b.txn_date));

  const merchants = new Map<string, { clean_name: string; category: string; online: boolean }>();
  for (const t of txns) if (t.merchant && t.category && !merchants.has(t.merchant)) merchants.set(t.merchant, { clean_name: t.merchant, category: t.category, online: t.online });

  const livingBasics = 34000; // groceries 12k, daycare 7.5k, power 2.5k, phone+net 2.2k, help 4k, fuel 4k, travel+health ~1.8k
  return {
    profile: { name: "Arjun", payday: 1, push_level: "balanced", cushion_months_now: 2, onboarded: true },
    incomes, goals, commitments, kitties,
    merchants: [...merchants.values()],
    transactions: txns.map((t) => ({ ...t, amount: round(t.amount, 2) })),
    planStart,
    livingBasics,
  };
}

/** The locked v1 plan the persona has been scored against since `planStart`. */
export function personaPlan(p: Persona, goalIds: Record<string, string>, commitmentIds: Record<string, string>) {
  const goals: Goal[] = p.goals.map((g) => ({ ...g, id: goalIds[g.key] }));
  const commitments: Commitment[] = p.commitments.map((c) => ({ ...c, id: commitmentIds[c.key], goal_id: c.goal_key ? goalIds[c.goal_key] : null }));
  const incomes: IncomeSource[] = p.incomes.map((s, i) => ({ ...s, id: String(i) }));
  return recommendPlan({ today: p.planStart, incomes, commitments, goals, livingBasics: p.livingBasics, push: "balanced", cushionMonthsNow: p.profile.cushion_months_now });
}
