/*
 * Local one-line parser for Quick Add and What-If — no AI call, so it costs no tokens.
 * "250 auto cash", "salary 1.2L", "iPhone 80k", "₹10,000 on a new phone", "spent 1.5 lakh on sofa"
 */
export function parseAmount(s: string): number | null {
  const t = s.toLowerCase().replace(/,/g, "").replace(/₹|rs\.?|inr/g, " ");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(k|thousand|l|lac|lakh|lakhs|cr|crore)?\b/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  const u = m[2];
  if (u === "k" || u === "thousand") n *= 1e3;
  else if (u && /^l/.test(u)) n *= 1e5;
  else if (u && /^cr/.test(u)) n *= 1e7;
  return n > 0 ? Math.round(n * 100) / 100 : null;
}

const CHANNEL: [RegExp, string][] = [
  [/\bcash\b/, "cash"], [/\bcard|credit|debit\b/, "card"], [/\bupi|gpay|phonepe|paytm\b/, "upi"], [/\bneft|imps|bank\b/, "netbanking"],
];

/** keyword → system category name */
const CATS: [RegExp, string][] = [
  // habits and drinks first, so "cigarette shop" or "wine store" isn't filed as plain shopping (spellings vary on shop boards)
  [/ciga?r|cigg?e?r?e?t|tobac|paan|\bpan shop|beedi|\bbidi|gutkha|smok|vape|hookah|liquor|wine|beer|\bbar\b|\bpub\b|toddy|brew/, "Entertainment"],
  [/salary|payroll/, "Salary"], [/freelance|refund|cashback|interest|dividend/, "Other income"],
  [/rent\b/, "Rent"], [/emi|loan/, "EMI"], [/insurance|premium|lic\b/, "Insurance"],
  [/electric|bescom|water|gas|broadband|wifi|internet|recharge|airtel|jio|phone bill|bill/, "Bills & Utilities"],
  [/grocer|vegetable|veggies|milk|dairy|kirana|provision|supermarket|super market|\bmart\b|bigbasket|blinkit|zepto|instamart|dmart|fruits?|meat|chicken|fish|egg/, "Groceries"],
  [/\bauto\b|auto ?rickshaw|uber|\bola\b|rapido|\bcabs?\b|taxi|metro|\bbus\b|\btrain\b|irctc|parking|\btoll\b/, "Transport"],
  [/petrol|diesel|fuel/, "Fuel"], [/doctor|medicine|medical|chemist|pharma|hospital|clinic|diagnostic|\blab\b|apollo|medplus|netmeds|1mg/, "Health"],
  [/school|tuition|fees|course|daycare|books?/, "Education"], [/maid|help|cook|repair|plumber|electrician/, "Household"],
  [/swiggy|zomato|lunch|dinner|breakfast|coffee|\btea\b|chai|restaurant|cafe|food|chocolate|ice ?cream|dessert|cake|pizza|biryani|snack|bakery|bakers|sweets|juice|dhaba|canteen|mess\b|kfc|mcdonald|domino|starbucks/, "Food & Dining"],
  [/movie|netflix|prime|hotstar|spotify|concert|game|bookmyshow/, "Entertainment"],
  [/subscription|membership|gym|cult/, "Subscriptions"],
  [/flight|hotel|trip|holiday|travel|irctc|makemytrip/, "Travel"], [/salon|haircut|spa|parlour|grooming/, "Personal care"],
  [/gift|wedding|birthday/, "Gifts"], [/sip|mutual fund|\bfd\b|\brd\b|ppf|nps|gold/, "Savings & SIP"],
  [/phone|laptop|shoes|shirt|dress|amazon|flipkart|myntra|ajio|nykaa|shopping|clothes|textile|footwear|electronics|tv|watch|\bshop\b|\bstore\b/, "Shopping"],
];

export interface Parsed {
  amount: number | null;
  direction: "debit" | "credit";
  channel: string;
  category: string | null;
  merchant: string;
  date: string | null;
}

export function parseLine(s: string, today: string): Parsed {
  const t = s.toLowerCase();
  const amount = parseAmount(s);
  const channel = CHANNEL.find(([r]) => r.test(t))?.[1] ?? "upi";
  const category = CATS.find(([r]) => r.test(t))?.[1] ?? null;
  const direction: "debit" | "credit" = /salary|received|got paid|credited|refund|cashback|income|freelance/.test(t) ? "credit" : "debit";
  let date: string | null = today;
  if (/yesterday/.test(t)) date = new Date(new Date(today + "T00:00:00Z").getTime() - 86400000).toISOString().slice(0, 10);
  const merchant = s
    .replace(/₹|rs\.?|inr/gi, " ")
    .replace(/\d[\d,]*(?:\.\d+)?\s*(k|thousand|l|lac|lakh|lakhs|cr|crore)?\b/i, " ")
    .replace(/\b(i\s+)?(spent|paid|on|for|a|an|the|new|cash|card|upi|via|by|yesterday|today|got|received|from)\b/gi, " ")
    .replace(/\s+/g, " ").trim();
  const nice = merchant ? merchant.replace(/\b\w/g, (c) => c.toUpperCase()) : category ?? "Spend";
  return { amount, direction, channel, category, merchant: nice, date };
}
