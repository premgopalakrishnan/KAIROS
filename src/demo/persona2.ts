/*
 * Demo persona v2 — "Arjun", fictional, Bengaluru. Matches the Batch 30 product note.
 * Salary ₹1,20,000 (1st), rent received ₹25,000 (5th), freelance, MF payout and interest. Four buckets with detailed lines.
 * Deterministic: same `today` → same six months of history, so every Reset gives judges the same start.
 * Nothing here is real data.
 */
import type { BudgetBucket } from "../engine/budget";

type Rand = () => number;
function mulberry32(seed: number): Rand {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Line { key: string; name: string; bucket: BudgetBucket; monthly_target: number; annual_amount?: number; due_month?: number; due_day?: number; online_split?: boolean }
export interface StreamSeed { key: string; kind: "salary" | "rent" | "interest" | "dividend" | "freelance"; label: string; amount_monthly: number; payday: number; match_hint: string }
export interface TxnSeed {
  txn_date: string; amount: number; direction: "debit" | "credit"; merchant_raw: string;
  line: string | null; // budget line key
  system: string | null; // system category name (income / transfers)
  stream: string | null; channel: "upi" | "card" | "netbanking" | "cash" | "nach" | "atm" | "other";
  online: boolean; source: "mail" | "manual"; needs_sort: boolean; confidence: number;
}

export const LINES: Line[] = [
  { key: "home_emi", name: "Home loan EMI", bucket: "fixed", monthly_target: 38000, due_day: 5 },
  { key: "car_emi", name: "Car EMI", bucket: "fixed", monthly_target: 14500, due_day: 10 },
  { key: "house_rent", name: "House rent", bucket: "fixed", monthly_target: 22000, due_day: 3 },
  { key: "maid", name: "Maid", bucket: "fixed", monthly_target: 6000, due_day: 1 },
  { key: "subs", name: "Insurance and subscriptions", bucket: "fixed", monthly_target: 6000 },
  { key: "sip", name: "SIPs", bucket: "savings", monthly_target: 15000, due_day: 7 },
  { key: "save", name: "Savings", bucket: "savings", monthly_target: 14000, due_day: 2 },
  { key: "fest", name: "Festivals", bucket: "planned", monthly_target: 0, annual_amount: 36000, due_month: 10 },
  { key: "carsvc", name: "Car service", bucket: "planned", monthly_target: 0, annual_amount: 24000, due_month: 3 },
  { key: "renew", name: "Yearly renewals", bucket: "planned", monthly_target: 0, annual_amount: 24000, due_month: 6 },
  { key: "tax", name: "Advance income tax", bucket: "planned", monthly_target: 0, annual_amount: 45000, due_month: 9 },
  { key: "ptax", name: "Property tax", bucket: "planned", monthly_target: 0, annual_amount: 8000, due_month: 7 },
  { key: "groc", name: "Groceries", bucket: "living", monthly_target: 14000 },
  { key: "eat", name: "Eating out", bucket: "living", monthly_target: 6000 },
  { key: "fuel", name: "Fuel and transport", bucket: "living", monthly_target: 7000 },
  { key: "shop", name: "Shopping", bucket: "living", monthly_target: 8000, online_split: true },
  { key: "bills", name: "Electricity, water and gas", bucket: "living", monthly_target: 4500 },
  { key: "health", name: "Health", bucket: "living", monthly_target: 3000 },
  { key: "fun", name: "Entertainment and other", bucket: "living", monthly_target: 7000 },
];

export const STREAMS: StreamSeed[] = [
  { key: "salary", kind: "salary", label: "Salary", amount_monthly: 120000, payday: 1, match_hint: "ACME SOFTWARE" },
  { key: "rent", kind: "rent", label: "Rent from flat", amount_monthly: 25000, payday: 5, match_hint: "R MENON" },
  { key: "freelance", kind: "freelance", label: "Freelance design work", amount_monthly: 25000, payday: 20, match_hint: "PIXELNEST" },
  { key: "mf", kind: "dividend", label: "Mutual fund payout (SWP)", amount_monthly: 3500, payday: 15, match_hint: "SWP" },
  { key: "interest", kind: "interest", label: "FD and savings interest", amount_monthly: 2400, payday: 28, match_hint: "INT.PD" },
];

const iso = (t: Date) => t.toISOString().slice(0, 10);
const first = (today: string, back: number) => { const t = new Date(today + "T00:00:00Z"); return iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - back, 1))); };
const onDay = (m: string, day: number) => { const t = new Date(m + "T00:00:00Z"); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(day, last)))); };

export function buildPersona2(today: string) {
  const r = mulberry32(20261206);
  const between = (a: number, b: number) => a + r() * (b - a);
  const money = (a: number, b: number, step = 10) => Math.round(between(a, b) / step) * step;
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const trackingSince = first(today, 6);
  const months = Array.from({ length: 7 }, (_, i) => first(today, 6 - i));
  const todayDay = Number(today.slice(8, 10));
  const txns: TxnSeed[] = [];
  const add = (t: Partial<TxnSeed> & Pick<TxnSeed, "txn_date" | "amount" | "direction" | "merchant_raw">) => {
    if (t.txn_date > today) return;
    txns.push({ line: null, system: null, stream: null, channel: "upi", online: true, source: "mail", needs_sort: false, confidence: 0.96, ...t, amount: Math.round(t.amount) });
  };

  // [merchant, line, online, channel, count range per month, amount range]
  type V = [string, string, boolean, TxnSeed["channel"], [number, number], [number, number]];
  const variable: V[] = [
    ["BigBasket", "groc", true, "upi", [2, 3], [1600, 3200]],
    ["Sri Ganesh Provisions", "groc", false, "upi", [5, 7], [250, 900]],
    ["Namdhari's Fresh", "groc", false, "card", [1, 2], [700, 1600]],
    ["Swiggy", "eat", true, "upi", [3, 5], [280, 700]],
    ["Zomato", "eat", true, "upi", [2, 3], [300, 750]],
    ["Third Wave Coffee", "eat", false, "upi", [3, 5], [220, 420]],
    ["Indian Oil", "fuel", false, "card", [2, 2], [1700, 2200]],
    ["Uber", "fuel", true, "upi", [3, 5], [150, 420]],
    ["Namma Metro", "fuel", false, "upi", [1, 1], [500, 500]],
    ["Blinkit", "groc", true, "upi", [2, 4], [250, 900]],
    ["Zepto", "groc", true, "upi", [1, 3], [200, 700]],
    ["Swiggy Instamart", "groc", true, "upi", [1, 2], [300, 800]],
    ["Amazon", "shop", true, "card", [1, 2], [600, 2600]],
    ["Flipkart", "shop", true, "card", [0, 1], [700, 2400]],
    ["Myntra", "shop", true, "upi", [0, 1], [900, 2200]],
    ["Ajio", "shop", true, "upi", [0, 1], [700, 1800]],
    ["Nykaa", "shop", true, "upi", [0, 1], [400, 1500]],
    ["Meesho", "shop", true, "upi", [0, 1], [300, 900]],
    ["Croma", "shop", true, "card", [0, 1], [1500, 3500]],
    ["Tata CLiQ", "shop", true, "card", [0, 1], [900, 2800]],
    ["Lenskart", "shop", true, "upi", [0, 1], [1200, 3000]],
    ["FirstCry", "shop", true, "upi", [0, 1], [600, 1800]],
    ["Pepperfry", "shop", true, "card", [0, 1], [1500, 4000]],
    ["Decathlon", "shop", true, "card", [0, 1], [1200, 2600]],
    ["Tata 1mg", "health", true, "upi", [0, 1], [250, 900]],
    ["Apollo Pharmacy", "health", false, "upi", [1, 2], [300, 1100]],
    ["BookMyShow", "fun", true, "upi", [1, 2], [450, 1200]],
    ["Toni & Guy", "fun", false, "card", [0, 1], [700, 1400]],
    ["Weekend outings", "fun", false, "upi", [1, 2], [900, 2200]],
  ];

  months.forEach((m, mi) => {
    const isCurrent = mi === months.length - 1;
    const mon = Number(m.slice(5, 7));
    // income
    add({ txn_date: onDay(m, 1), amount: 120000, direction: "credit", merchant_raw: "NEFT CR ACME SOFTWARE PVT LTD SALARY", system: "Salary", stream: "salary", channel: "netbanking" });
    add({ txn_date: onDay(m, 5), amount: 25000, direction: "credit", merchant_raw: "UPI CR from R MENON rent", system: "Other income", stream: "rent" });
    add({ txn_date: onDay(m, 20), amount: money(18000, 32000, 500), direction: "credit", merchant_raw: "NEFT CR PIXELNEST STUDIO invoice", system: "Other income", stream: "freelance", channel: "netbanking" });
    add({ txn_date: onDay(m, 15), amount: 3500, direction: "credit", merchant_raw: "NEFT CR HDFC MF SWP", system: "Other income", stream: "mf", channel: "netbanking" });
    add({ txn_date: onDay(m, 28), amount: money(2100, 2700), direction: "credit", merchant_raw: "INT.PD SAVINGS AND FD INTEREST", system: "Other income", stream: "interest", channel: "netbanking" });
    // the flat Arjun lives in, and the bills that come with it
    add({ txn_date: onDay(m, 3), amount: 22000, direction: "debit", merchant_raw: "UPI to landlord.kumar@okhdfc rent", line: "house_rent", channel: "upi", online: false });
    add({ txn_date: onDay(m, 12), amount: money(1800, 2900), direction: "debit", merchant_raw: "BESCOM electricity bill", line: "bills", channel: "upi" });
    add({ txn_date: onDay(m, 14), amount: money(350, 650), direction: "debit", merchant_raw: "BWSSB water bill", line: "bills", channel: "upi" });
    if (mi % 2 === 0) add({ txn_date: onDay(m, 16), amount: 905, direction: "debit", merchant_raw: "Indane gas cylinder", line: "bills", channel: "upi" });
    add({ txn_date: onDay(m, 11), amount: 1500, direction: "debit", merchant_raw: "cult.fit membership", line: "subs", channel: "card" });
    // fixed
    add({ txn_date: onDay(m, 1), amount: 6000, direction: "debit", merchant_raw: "Maid salary", line: "maid", channel: "cash", online: false, source: "manual", confidence: 1 });
    add({ txn_date: onDay(m, 5), amount: 38000, direction: "debit", merchant_raw: "NACH DR HOME LOAN EMI", line: "home_emi", channel: "nach" });
    add({ txn_date: onDay(m, 10), amount: 14500, direction: "debit", merchant_raw: "NACH DR AUTO LOAN EMI", line: "car_emi", channel: "nach" });
    add({ txn_date: onDay(m, 4), amount: mi >= 5 ? 649 : 499, direction: "debit", merchant_raw: "Netflix", line: "subs", channel: "card" });
    add({ txn_date: onDay(m, 9), amount: 119, direction: "debit", merchant_raw: "Spotify", line: "subs", channel: "card" });
    add({ txn_date: onDay(m, 2), amount: 999, direction: "debit", merchant_raw: "Airtel postpaid", line: "subs", channel: "card" });
    add({ txn_date: onDay(m, 6), amount: 1179, direction: "debit", merchant_raw: "ACT Fibernet", line: "subs" });
    add({ txn_date: onDay(m, 18), amount: 1500, direction: "debit", merchant_raw: "Health insurance (monthly)", line: "subs", channel: "nach" });
    // savings
    add({ txn_date: onDay(m, 2), amount: 15000, direction: "debit", merchant_raw: "Transfer to savings account", line: "save", channel: "netbanking" });
    add({ txn_date: onDay(m, 7), amount: 15000, direction: "debit", merchant_raw: "NACH DR INDEX FUND SIP", line: "sip", channel: "nach" });
    // planned extras, in their months
    if (mon === 10) { add({ txn_date: onDay(m, 22), amount: 18400, direction: "debit", merchant_raw: "Diwali gifts and sweets", line: "fest", channel: "card", online: false }); }
    if (mon === 11) { add({ txn_date: onDay(m, 1), amount: 9600, direction: "debit", merchant_raw: "Diwali clothes", line: "fest", channel: "card", online: false }); }
    if (mon === 6) { add({ txn_date: onDay(m, 14), amount: 22800, direction: "debit", merchant_raw: "Car insurance renewal", line: "renew", channel: "netbanking" }); }
    if (mon === 9) { add({ txn_date: onDay(m, 14), amount: 44200, direction: "debit", merchant_raw: "Income tax e-pay (advance tax)", line: "tax", channel: "netbanking", online: true }); }
    if (mon === 7) { add({ txn_date: onDay(m, 25), amount: 7850, direction: "debit", merchant_raw: "BBMP property tax", line: "ptax", channel: "netbanking", online: true }); }
    if (mon === 3) { add({ txn_date: onDay(m, 12), amount: 21500, direction: "debit", merchant_raw: "Car service, Toyota", line: "carsvc", channel: "card", online: false }); }

    // everyday spending
    const days = isCurrent ? todayDay : 28;
    for (const [name, line, online, channel, [c1, c2], [a1, a2]] of variable) {
      let n = Math.round(between(c1, c2));
      if (isCurrent) n = Math.round(n * (days / 30));
      for (let k = 0; k < n; k++) add({ txn_date: onDay(m, 1 + Math.floor(r() * days)), amount: money(a1, a2), direction: "debit", merchant_raw: name, line, channel, online });
    }
    // cash bits
    if (!isCurrent || todayDay > 8) add({ txn_date: onDay(m, 8), amount: money(300, 700), direction: "debit", merchant_raw: "Cash: vegetables", line: "groc", channel: "cash", online: false, source: "manual", confidence: 1 });
    // story: festival month shopping blows past the budget (new TV)
    if (mon === 10) add({ txn_date: onDay(m, 20), amount: 32000, direction: "debit", merchant_raw: "Croma", line: "shop", channel: "card", online: false });
  });

  // this month: a sale purchase that tips Shopping over (₹13,000 on an ₹8,000 target)
  add({ txn_date: onDay(months[6], Math.min(2, todayDay)), amount: 9800, direction: "debit", merchant_raw: "Amazon (sale): air fryer and headphones", line: "shop", channel: "card", online: true });
  add({ txn_date: onDay(months[6], Math.min(3, todayDay)), amount: 3200, direction: "debit", merchant_raw: "Myntra (sale)", line: "shop", channel: "upi", online: true });
  // a credit Kairos does not know, and a few unclear transfers, waiting in Clarify
  add({ txn_date: onDay(months[6], Math.min(3, todayDay)), amount: 12000, direction: "credit", merchant_raw: "UPI CR from 98xxxxxx21@okaxis", needs_sort: true, confidence: 0.3 });
  for (let k = 0; k < 3; k++) {
    const dte = new Date(today + "T00:00:00Z"); dte.setUTCDate(dte.getUTCDate() - 1 - k * 2);
    add({ txn_date: iso(dte), amount: pick([300, 500, 750, 1200]), direction: "debit", merchant_raw: pick(["UPI to rk.traders@ybl", "UPI to 9xxxxxx440@paytm", "UPI to m.joseph@oksbi"]), needs_sort: true, confidence: 0.4 });
  }
  txns.sort((a, b) => a.txn_date.localeCompare(b.txn_date));
  return {
    profile: { name: "Arjun", payday: 1, banked_start: 180000, tracking_since: trackingSince, budget_month: first(today, 1), onboarded: true, wish_monthly: 6000, goal_name: "Financial freedom fund", goal_amount: 5000000, goal_date: "2031-12-01", goal_set_at: new Date().toISOString() },
    wishes: [
      { name: "Noise-cancelling headphones", amount: 5500, priority: 1 },
      { name: "Coorg weekend", amount: 18000, priority: 2 },
      { name: "New phone", amount: 80000, priority: 3 },
    ],
    lines: LINES, streams: STREAMS, txns,
  };
}
