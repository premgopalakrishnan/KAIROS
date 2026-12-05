/*
 * Sample history fitted to whatever budget was set up.
 * Reads the household's own income streams and budget lines and writes six months of believable Indian transactions
 * around them: salary on payday, EMIs and SIPs on their due days, planned extras in their month, and daily living
 * spread across real Indian merchants and online stores. Tagged is_demo, so "Remove sample transactions" takes it all back out.
 * Deterministic per day, so two fills on the same day give the same history.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

type Rand = () => number;
function rng(seed: number): Rand {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// [name, online, channel]
type M = [string, boolean, string];
const LIVING: [RegExp, M[]][] = [
  [/grocer|kirana|vegetable|food at home/i, [["Blinkit", true, "upi"], ["Zepto", true, "upi"], ["Swiggy Instamart", true, "upi"], ["BigBasket", true, "card"], ["JioMart", true, "upi"], ["DMart", false, "card"], ["Nature's Basket", false, "card"], ["Local kirana store", false, "upi"]]],
  [/eat|dining|restaurant|food|swiggy|zomato/i, [["Swiggy", true, "upi"], ["Zomato", true, "upi"], ["EatSure", true, "upi"], ["Starbucks", false, "card"], ["Third Wave Coffee", false, "upi"], ["Meghana Foods", false, "upi"], ["Chai Point", false, "upi"], ["Truffles", false, "card"]]],
  [/fuel|petrol|transport|travel|commute|cab|auto/i, [["Indian Oil", false, "card"], ["HP Petrol Pump", false, "upi"], ["Uber", true, "upi"], ["Ola", true, "upi"], ["Rapido", true, "upi"], ["Namma Metro", false, "upi"], ["FASTag recharge", true, "upi"]]],
  [/shop|cloth|fashion|amazon|online/i, [["Amazon", true, "card"], ["Flipkart", true, "card"], ["Myntra", true, "card"], ["Ajio", true, "upi"], ["Meesho", true, "upi"], ["Nykaa", true, "upi"], ["Croma", true, "card"], ["Decathlon", true, "card"], ["Tata CLiQ", true, "card"], ["Lenskart", true, "upi"], ["IKEA", true, "card"], ["FirstCry", true, "upi"], ["boAt", true, "upi"], ["Pepperfry", true, "card"]]],
  [/health|medic|pharma|doctor|fitness/i, [["Apollo Pharmacy", false, "upi"], ["Tata 1mg", true, "upi"], ["PharmEasy", true, "upi"], ["Practo consultation", true, "card"], ["Cult.fit", true, "card"]]],
  [/entertain|fun|movie|leisure|other|personal/i, [["BookMyShow", true, "upi"], ["PVR INOX", false, "card"], ["Urban Company", true, "upi"], ["Disney+ Hotstar", true, "card"], ["Amazon Prime Video", true, "card"], ["Barber and salon", false, "upi"], ["Gift shop", false, "upi"]]],
  [/kid|child|school|education|tuition/i, [["Hamleys", false, "card"], ["FirstCry", true, "upi"], ["School stationery", false, "upi"], ["Byju's", true, "card"]]],
];
const FIXED: [RegExp, string][] = [
  [/home.*(loan|emi)|housing/i, "NACH DR HOME LOAN EMI"], [/car|auto|vehicle/i, "NACH DR AUTO LOAN EMI"], [/emi|loan/i, "NACH DR LOAN EMI"],
  [/rent/i, "Rent transfer to landlord"], [/maid|help|cook|driver|staff/i, "Household help salary"], [/school|fee|tuition/i, "School fees"],
  [/insur/i, "LIC / health insurance premium"], [/subscri|internet|phone|mobile|broadband/i, "Airtel + Fibernet bills"], [/electric|power|bescom|utilit/i, "BESCOM electricity bill"],
];
const PLANNED: [RegExp, string, boolean][] = [
  [/festiv|diwali|pongal|onam|christmas/i, "Festival shopping and gifts", false], [/car|service|vehicle/i, "Maruti service centre", false],
  [/renew|subscri|annual/i, "Annual renewals (Prime, iCloud, domain)", true], [/insur/i, "Annual insurance premium", true], [/travel|holiday|trip|vacation/i, "MakeMyTrip holiday booking", true],
  [/school|fee|education/i, "Annual school fees", false], [/birthday|gift/i, "Birthday gifts", true],
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthStart = (today: string, back: number) => { const t = new Date(today + "T00:00:00Z"); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - back, 1)); };
const dayIn = (m: Date, day: number) => { const last = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate(); return iso(new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), Math.min(Math.max(1, day), last)))); };

const addDaysD = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);

export async function fillSampleHistory(sb: SupabaseClient, today: string, onStep?: (s: string) => void) {
  const { data: h } = await sb.from("households").select("id,tracking_since").order("created_at").limit(1).single();
  if (!h) throw new Error("Household not found");
  const [{ data: cats }, { data: streams }] = await Promise.all([
    sb.from("categories").select("id,name,bucket,user_id,monthly_target,annual_amount,due_month,due_day"),
    sb.from("income_sources").select("id,kind,label,amount_monthly,payday"),
  ]);
  const lines = (cats ?? []).filter((c) => c.user_id && ["fixed", "savings", "planned", "living"].includes(c.bucket));
  if (!lines.length) throw new Error("Set up the budget first, then fill history.");
  const sys = (n: string) => (cats ?? []).find((c) => !c.user_id && c.name === n)?.id ?? null;
  const r = rng(Number(today.replace(/-/g, "")));
  const between = (a: number, b: number) => a + r() * (b - a);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const rows: Record<string, unknown>[] = [];
  const add = (row: Record<string, unknown>) => rows.push({ id: crypto.randomUUID(), cash_from: null, origin: null, user_id: h.id, source: "mail", confidence: 0.96, needs_sort: false, is_demo: true, source_ref: `sample-${rows.length}-${today}`, ...row });
  const dToday = Number(today.slice(8, 10));

  onStep?.("Writing six months of history");
  for (let back = 5; back >= 0; back--) {
    const m = monthStart(today, back);
    const isNow = back === 0;
    const upto = isNow ? dToday : 31;
    // income
    for (const s of streams ?? []) {
      const pay = s.payday ?? 1;
      if (pay > upto || !s.amount_monthly) continue;
      add({ txn_date: dayIn(m, pay), amount: Number(s.amount_monthly), direction: "credit", merchant_raw: s.kind === "salary" ? `NEFT CR SALARY ${/^salary$/i.test(s.label ?? "") ? "" : (s.label ?? "").toUpperCase()}`.trim() : `UPI CR ${s.label}`, category_id: sys(s.kind === "salary" ? "Salary" : "Other income"), income_source_id: s.id, channel: "netbanking", online: false, confidence: 0.99 });
    }
    // cash: one or two ATM withdrawals a month (moves money to the wallet, not a spend; cash spends are added by hand and linked to it)
    for (let a = 0; a < (r() < 0.5 ? 1 : 2); a++) {
      const day = 2 + Math.floor(r() * 24);
      if (day > upto) continue;
      const atmId = crypto.randomUUID(), wd = pick([2000, 3000, 4000, 5000]);
      add({ id: atmId, txn_date: dayIn(m, day), amount: wd, direction: "debit", merchant_raw: pick(["ATM WDL HDFC BANK", "ATM CASH WITHDRAWAL SBI", "ATM WDL ICICI"]), category_id: sys("Transfers"), channel: "atm", online: false });
      // and a few cash spends paid out of it, linked to the withdrawal, the way Quick Add records them
      const living = lines.filter((c) => c.bucket === "living");
      const lineLike = (re: RegExp) => (living.find((c) => re.test(c.name)) ?? living[0])?.id ?? null;
      let leftCash = wd;
      for (const [what, re, lo, hi] of [["Cash: vegetables and fruit", /grocer|food|kirana/i, 300, 900], ["Cash: auto and parking", /transport|fuel|travel|commute/i, 150, 500], ["Cash: chai and snacks", /eat|dining|food|snack/i, 100, 400]] as const) {
        const amt = Math.round(between(lo, hi) / 10) * 10, cday = Math.min(upto, day + 1 + Math.floor(r() * 6));
        if (amt > leftCash || cday > upto) continue;
        leftCash -= amt;
        add({ txn_date: dayIn(m, cday), amount: amt, direction: "debit", merchant_raw: what, category_id: lineLike(re), channel: "cash", online: false, source: "manual", origin: "manual", cash_from: atmId, confidence: 1 });
      }
    }
    for (const c of lines) {
      const target = Number(c.monthly_target) || 0;
      if (c.bucket === "fixed" && target) {
        const day = c.due_day ?? 5;
        // EMIs, rent and premiums are exact; bills that depend on use (power, water, gas, phone) wander a little
        const amount = /electric|power|water|gas|internet|phone|mobile|broadband|utilit|bill/i.test(c.name) ? Math.round(target * between(0.88, 1.12) / 10) * 10 : target;
        if (day <= upto) add({ txn_date: dayIn(m, day), amount, direction: "debit", merchant_raw: FIXED.find(([re]) => re.test(c.name))?.[1] ?? `Payment: ${c.name}`, category_id: c.id, channel: /emi|loan/i.test(c.name) ? "nach" : "upi", online: false });
      }
      if (c.bucket === "savings" && target) {
        const day = c.due_day ?? 7;
        if (day <= upto) add({ txn_date: dayIn(m, day), amount: target, direction: "debit", merchant_raw: /sip|mutual|fund|stock|share/i.test(c.name) ? `NACH DR ${c.name.toUpperCase()} SIP` : `Transfer to ${c.name}`, category_id: c.id, channel: "nach", online: false });
      }
      if (c.bucket === "planned" && c.annual_amount && c.due_month === m.getUTCMonth() + 1 && (!isNow || dToday >= 12)) {
        const [, label, online] = PLANNED.find(([re]) => re.test(c.name)) ?? [null, c.name, false];
        add({ txn_date: dayIn(m, 12 + Math.floor(r() * 10)), amount: Math.round(Number(c.annual_amount) * between(0.85, 1.02) / 10) * 10, direction: "debit", merchant_raw: label, category_id: c.id, channel: "card", online });
      }
      if (c.bucket === "living" && target) {
        const pool = LIVING.find(([re]) => re.test(c.name))?.[1] ?? [["UPI payment", false, "upi"] as M, ["Local store", false, "upi"] as M];
        const shop = /shop/i.test(c.name);
        // usually 80–105% of target; this month runs to date, and Shopping runs hot to show an overspend
        let budget = target * between(0.8, 1.05) * (isNow ? dToday / 30 : 1);
        if (isNow && shop) budget = target * 1.35;
        if (back === 2 && shop) budget = target * 1.6; // a past sale month: a spike in Online shopping
        let left = budget;
        while (left > target * 0.03) {
          const [name, online, channel] = pick(pool);
          const amt = Math.min(left, Math.round(between(target * 0.03, target * (shop ? 0.28 : 0.14)) / 10) * 10);
          if (amt < 40) break;
          add({ txn_date: dayIn(m, 1 + Math.floor(r() * (upto - 1))), amount: amt, direction: "debit", merchant_raw: name, category_id: c.id, channel, online });
          left -= amt;
        }
      }
    }
  }
  // things for Clarify: payments Kairos can't place, and one credit it can't explain
  const nowM = monthStart(today, 0);
  for (const [who, amt] of [["UPI-98XXXXXX21", 1200], ["UPI-RAVI KUMAR", 450], ["UPI-PAYTM QR 77X", 860]] as [string, number][]) {
    add({ txn_date: dayIn(nowM, Math.max(1, dToday - Math.floor(r() * 3))), amount: amt, direction: "debit", merchant_raw: who, category_id: null, channel: "upi", online: false, needs_sort: true, confidence: 0.3 });
  }
  add({ txn_date: dayIn(nowM, Math.max(1, dToday - 1)), amount: 12000, direction: "credit", merchant_raw: "IMPS CR 98XXXXXX21", category_id: null, channel: "upi", online: false, needs_sort: true, confidence: 0.2 });

  onStep?.("Saving");
  await sb.from("transactions").delete().eq("is_demo", true).eq("user_id", h.id);
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from("transactions").insert(rows.slice(i, i + 200));
    if (error) throw new Error("transactions: " + error.message);
  }
  // money still owed to you: a shared bill and a loan partly paid back (Clarify › Still owed to you)
  await sb.from("upcoming").delete().like("source_ref", "demo:%").eq("user_id", h.id);
  const { error: oe } = await sb.from("upcoming").insert([
    { user_id: h.id, title: "Goa weekend hotel: you paid ₹24,000, Rohan's half to come", amount: 12000, received: 0, direction: "in", counterparty: "Rohan", status: "open", due_date: iso(addDaysD(new Date(today + "T00:00:00Z"), 10)), source_ref: "demo:owed-hotel" },
    { user_id: h.id, title: "Lent to Suresh for his bike repair: ₹15,000, ₹5,000 paid back", amount: 15000, received: 5000, direction: "in", counterparty: "Suresh", status: "open", due_date: iso(addDaysD(new Date(today + "T00:00:00Z"), 20)), source_ref: "demo:owed-loan" },
  ]);
  if (oe) throw new Error("owed: " + oe.message);
  const start = iso(monthStart(today, 5));
  if (!h.tracking_since || h.tracking_since > start) await sb.from("households").update({ tracking_since: start }).eq("id", h.id);
  return rows.length;
}
