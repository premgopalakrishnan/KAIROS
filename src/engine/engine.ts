/*
 * Kairos money engine.
 * One shared module: every screen and the chat assistant read their numbers from here.
 * Pure functions, no I/O. Each headline number comes back with the formula and inputs behind it.
 */
import type {
  Category, Commitment, Explained, Frequency, Goal, IncomeSource, Kitty, Plan, PushLevel, Split, Transaction,
} from "./types";

// ---------- dates (all YYYY-MM-DD, handled in UTC so time zones never shift a day) ----------
const DAY = 86_400_000;
export const AVG_MONTH_DAYS = 30.4375;

export function d(iso: string): Date {
  return new Date(iso.slice(0, 10) + "T00:00:00Z");
}
export function iso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}
export function addDays(isoDate: string, n: number): string {
  return iso(new Date(d(isoDate).getTime() + Math.round(n) * DAY));
}
export function daysBetween(a: string, b: string): number {
  return Math.round((d(b).getTime() - d(a).getTime()) / DAY);
}
export function monthsBetween(a: string, b: string): number {
  return daysBetween(a, b) / AVG_MONTH_DAYS;
}
export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}
function clampDay(y: number, m: number, day: number): Date {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}

// ---------- money helpers ----------
export const round = (n: number, p = 0) => {
  const f = 10 ** p;
  return Math.round(n * f) / f;
};

const PER_YEAR: Record<Frequency, number> = { monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1, one_time: 0 };

/** Monthly set-aside for a commitment (yearly premium → 1/12 each month). Inactive → 0. */
export function monthlyAmount(c: Pick<Commitment, "amount" | "frequency" | "start_date" | "end_date">, onDate: string): number {
  if (c.end_date && d(c.end_date) < d(onDate)) return 0;
  if (c.start_date && d(c.start_date) > d(onDate)) return 0;
  if (c.frequency === "one_time") return 0;
  return (c.amount * PER_YEAR[c.frequency]) / 12;
}

/** Take-home per month. Variable income is planned on 85% (the lower average plus a buffer). */
export function takeHome(incomes: IncomeSource[]): Explained<number> {
  let fixed = 0, varies = 0;
  for (const s of incomes) (s.varies ? (varies += s.amount_monthly) : (fixed += s.amount_monthly));
  const value = round(fixed + varies * 0.85);
  return {
    value,
    formula: "fixed income + 85% of variable income",
    inputs: { fixedIncome: fixed, variableIncome: varies, variableFactor: 0.85 },
  };
}

// ---------- growth maths ----------
const mRate = (annualPct: number) => annualPct / 1200;

/** Value after `months` of saving `monthly` on top of `start`, compounding monthly. */
export function futureValue(start: number, monthly: number, annualPct: number, months: number): number {
  const i = mRate(annualPct);
  if (months <= 0) return start;
  if (i === 0) return start + monthly * months;
  const g = (1 + i) ** months;
  return start * g + monthly * ((g - 1) / i);
}

/** Monthly amount needed to reach `target` from `start` in `months`. */
export function requiredMonthly(target: number, start: number, annualPct: number, months: number): number {
  if (months <= 0) return Math.max(0, target - start);
  const i = mRate(annualPct);
  const grown = i === 0 ? start : start * (1 + i) ** months;
  const gap = target - grown;
  if (gap <= 0) return 0;
  if (i === 0) return gap / months;
  return (gap * i) / ((1 + i) ** months - 1);
}

/** Months until `start` + monthly saving reaches `target`. null = never at this pace (capped at 50 years). */
export function monthsToTarget(target: number, start: number, monthly: number, annualPct: number): number | null {
  if (start >= target) return 0;
  const i = mRate(annualPct);
  let bal = start;
  for (let m = 1; m <= 600; m++) {
    const prev = bal;
    bal = bal * (1 + i) + monthly;
    if (bal >= target) {
      const step = bal - prev;
      return m - 1 + (step > 0 ? (target - prev) / step : 1);
    }
    if (monthly <= 0 && i === 0) return null;
  }
  return null;
}

// ---------- plan recommendation ----------
export const SAVE_RATE: Record<PushLevel, number> = { comfortable: 0.1, balanced: 0.2, stretch: 0.3 };

export interface PlanInput {
  today: string;
  incomes: IncomeSource[];
  commitments: Commitment[];
  goals: Goal[];
  livingBasics: number; // monthly groceries, power, phone, help, fuel...
  push: PushLevel;
  cushionMonthsNow: number;
  /** override total saving (used by the plan sliders) */
  saveOverride?: number;
}

export interface PlanResult {
  takeHome: number;
  split: Split;
  goalContrib: Record<string, number>;
  saveRate: number;
  cushionTarget: number;
  cushionHave: number;
  emiShare: number;
  warnings: string[];
  explanation: string;
  arrivals: Record<string, GoalProjection>;
}

export function isEmi(c: Commitment) {
  return /emi/.test(c.kind);
}

export function recommendPlan(p: PlanInput): PlanResult {
  const th = takeHome(p.incomes).value;
  const varies = p.incomes.some((s) => s.varies);
  const active = p.commitments.filter((c) => monthlyAmount(c, p.today) > 0);
  const fixed = round(active.filter((c) => c.counts_as === "fixed").reduce((s, c) => s + monthlyAmount(c, p.today), 0));
  const savingCommit = round(active.filter((c) => c.counts_as === "saving").reduce((s, c) => s + monthlyAmount(c, p.today), 0));
  const emi = active.filter(isEmi).reduce((s, c) => s + monthlyAmount(c, p.today), 0);
  const living = round(p.livingBasics);
  const warnings: string[] = [];

  const rate = SAVE_RATE[p.push];
  let save = p.saveOverride ?? Math.max(savingCommit, th * rate);
  const lifestyleFloor = th * 0.05;
  const maxSave = Math.max(savingCommit, th - fixed - living - lifestyleFloor);
  if (save > maxSave) {
    if (p.saveOverride === undefined) warnings.push(`Your fixed costs and basics leave room to save only ₹${fmt(maxSave)} a month, not ${Math.round(rate * 100)}%.`);
    save = Math.max(0, maxSave);
  }
  save = round(save);
  const lifestyle = round(Math.max(0, th - fixed - living - save));

  const monthlyNeeds = fixed + living;
  const cushionTarget = round(monthlyNeeds * (varies ? 6 : 3));
  const cushionHave = round((p.cushionMonthsNow || 0) * monthlyNeeds);
  const gap = Math.max(0, cushionTarget - cushionHave);
  const cushion = gap > 0 ? round(Math.min((save - savingCommit) * 0.4 > 0 ? (save - savingCommit) * 0.4 : 0, gap)) : 0;
  const goalsBucket = round(save - cushion);

  if (th > 0 && emi / th > 0.4) warnings.push(`EMIs take ${Math.round((emi / th) * 100)}% of take-home. Above 40% is a stretch — clearing costly debt comes before new goals.`);
  if (th > 0 && th - fixed - living < 0) warnings.push("Fixed costs and basics are higher than take-home. Kairos can't build a plan until this gap closes.");

  // linked SIPs are already inside out[goal]; only money beyond all saving commitments is free to allocate
  const goalContrib = allocateGoals(p.goals, p.commitments, goalsBucket - savingCommit, p.today);

  const arrivals: Record<string, GoalProjection> = {};
  for (const g of p.goals) arrivals[g.id] = projectGoal(g, goalContrib[g.id] || 0, p.today);

  const ref = th > 0 ? `Your take-home is ₹${fmt(th)}. ` : "";
  const explanation =
    ref +
    `Fixed costs take ₹${fmt(fixed)}, basics ₹${fmt(living)}. ` +
    `On ${p.push} you save ₹${fmt(save)} first (${th > 0 ? Math.round((save / th) * 100) : 0}%)` +
    (cushion > 0 ? `, ₹${fmt(cushion)} of it to the safety cushion until it reaches ₹${fmt(cushionTarget)}` : "") +
    `. ₹${fmt(lifestyle)} is free for lifestyle.`;

  return {
    takeHome: th,
    split: { fixed, living, lifestyle, cushion, goals: goalsBucket },
    goalContrib,
    saveRate: th > 0 ? save / th : 0,
    cushionTarget,
    cushionHave,
    emiShare: th > 0 ? emi / th : 0,
    warnings,
    explanation,
    arrivals,
  };
}

/** Linked SIPs/RDs count to their goal first; the free goal money goes by priority to what each goal needs, any spare to the focus goal. */
export function allocateGoals(goals: Goal[], commitments: Commitment[], free: number, today: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of goals) {
    out[g.id] = commitments.filter((c) => c.goal_id === g.id && c.counts_as === "saving").reduce((s, c) => s + monthlyAmount(c, today), 0);
  }
  let left = Math.max(0, free);
  const order = [...goals].sort((a, b) => Number(b.is_focus) - Number(a.is_focus) || a.priority - b.priority || a.target_date.localeCompare(b.target_date));
  for (const g of order) {
    const need = requiredMonthly(g.target, g.already_saved, g.growth_rate, monthsBetween(today, g.target_date)) - out[g.id];
    const give = Math.min(left, Math.max(0, need));
    out[g.id] += give;
    left -= give;
  }
  if (left > 0 && order.length) out[order[0].id] += left;
  for (const k of Object.keys(out)) out[k] = round(out[k]);
  return out;
}

// ---------- goals in time ----------
export interface GoalProjection {
  goalId: string;
  monthly: number;
  months: number | null;
  arrival: string | null;
  targetDate: string;
  daysVsTarget: number | null; // + = arrives early
}

export function projectGoal(g: Goal, monthly: number, today: string, extraSaved = 0): GoalProjection {
  const months = monthsToTarget(g.target, g.already_saved + extraSaved, monthly, g.growth_rate);
  const arrival = months === null ? null : addDays(today, months * AVG_MONTH_DAYS);
  return {
    goalId: g.id,
    monthly,
    months,
    arrival,
    targetDate: g.target_date,
    daysVsTarget: arrival ? daysBetween(arrival, g.target_date) : null,
  };
}

/**
 * Where a goal stands today: setup amount grown with the plan's monthly saving since the plan began,
 * plus (focus goal only) the cumulative surplus/overspend against the plan. Then project the arrival from today.
 */
export function goalNow(g: Goal, monthly: number, planStart: string, today: string, surplusToFocus = 0) {
  const saved = savedSince(g, monthly, planStart, today, surplusToFocus);
  const proj = projectGoal(g, monthly, today, saved - g.already_saved);
  const planned = projectGoal(g, monthly, today, savedSince(g, monthly, planStart, today, 0) - g.already_saved);
  return { saved, pct: Math.min(1, saved / g.target), proj, planned };
}

/** timeToGoal = months until (already saved + growth + monthly saving) reaches the target. */
export function timeToGoal(g: Goal, monthly: number, today: string, extraSaved = 0): Explained<number | null> {
  const p = projectGoal(g, monthly, today, extraSaved);
  return {
    value: p.months === null ? null : round(p.months, 1),
    formula: "months until already saved + growth + monthly saving ≥ target",
    inputs: { target: g.target, alreadySaved: g.already_saved + extraSaved, monthly, growthRatePct: g.growth_rate, arrival: p.arrival },
  };
}

export function dailyPace(monthly: number): Explained<number> {
  return { value: monthly / 30, formula: "monthly contribution ÷ 30", inputs: { monthly } };
}

/** How many days later a goal arrives if this amount is spent instead of saved. */
export function daysCost(amount: number, monthly: number): Explained<number | null> {
  const pace = monthly / 30;
  return {
    value: pace > 0 ? round(amount / pace, 1) : null,
    formula: "amount ÷ daily pace (monthly contribution ÷ 30)",
    inputs: { amount, monthly, dailyPace: round(pace, 2) },
  };
}

/** Human label for a span of days: "12 days", "2.5 months", "1.3 years". */
export function spanLabel(days: number | null): string {
  if (days === null) return "—";
  const a = Math.abs(days);
  if (a < 1) return "less than a day";
  if (a < 45) return `${Math.round(a)} day${Math.round(a) === 1 ? "" : "s"}`;
  if (a < 548) return `${round(a / AVG_MONTH_DAYS, 1)} months`;
  return `${round(a / 365.25, 1)} years`;
}

// ---------- pay cycle & safe to spend ----------
export function payCycle(today: string, payday: number) {
  const t = d(today);
  let start = clampDay(t.getUTCFullYear(), t.getUTCMonth(), payday);
  if (start > t) start = clampDay(t.getUTCFullYear(), t.getUTCMonth() - 1, payday);
  const next = clampDay(start.getUTCFullYear(), start.getUTCMonth() + 1, payday);
  return { start: iso(start), next: iso(next), daysLeft: Math.max(1, daysBetween(today, iso(next))) };
}

export function categoryBucket(categories: Category[]) {
  const m = new Map<string, Category>();
  categories.forEach((c) => m.set(c.id, c));
  return (id: string | null) => (id ? m.get(id)?.bucket ?? "lifestyle" : "lifestyle");
}

/** Debits that come out of the day-to-day money (not fixed bills, not savings, not transfers). */
export function isVariableSpend(t: Transaction, bucketOf: (id: string | null) => string) {
  if (t.direction !== "debit" || t.commitment_id) return false;
  const b = bucketOf(t.category_id);
  return b === "living" || b === "lifestyle";
}

/** safeToSpendToday = (income this cycle − bills − pots − spent so far) ÷ days to payday */
export function safeToSpend(today: string, payday: number, split: Split, txns: Transaction[], categories: Category[]): Explained<number> {
  const cyc = payCycle(today, payday);
  const bucketOf = categoryBucket(categories);
  const spent = txns
    .filter((t) => t.txn_date >= cyc.start && t.txn_date <= today && isVariableSpend(t, bucketOf))
    .reduce((s, t) => s + t.amount, 0);
  const income = split.fixed + split.living + split.lifestyle + split.cushion + split.goals;
  const pots = split.cushion + split.goals;
  const left = income - split.fixed - pots - spent;
  return {
    value: Math.max(0, round(left / cyc.daysLeft)),
    formula: "(income this cycle − bills − pots − spent so far) ÷ days to payday",
    inputs: { income, bills: split.fixed, pots, spentSoFar: round(spent), daysToPayday: cyc.daysLeft, cycleStart: cyc.start, payday: cyc.next, leftForCycle: round(left) },
  };
}

// ---------- scoring against the locked plan ----------
export function variableSpendInMonth(month: string, txns: Transaction[], categories: Category[]) {
  const bucketOf = categoryBucket(categories);
  return txns.filter((t) => monthKey(t.txn_date) === month && isVariableSpend(t, bucketOf)).reduce((s, t) => s + t.amount, 0);
}

/**
 * Surplus for a month: the plan's day-to-day budget (living + lifestyle) minus what was really spent.
 * For the running month the budget is pro-rated to today.
 */
export function monthSurplus(
  month: string, today: string, split: Split, txns: Transaction[], categories: Category[],
  isSteady: (t: Transaction) => boolean = () => false,
): Explained<number> {
  const budgetFull = split.living + split.lifestyle;
  const first = month + "-01";
  const dim = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const isCurrent = monthKey(today) === month;
  const elapsed = isCurrent ? daysBetween(first, today) + 1 : dim;
  const bucketOf = categoryBucket(categories);
  const inMonth = txns.filter((t) => monthKey(t.txn_date) === month && isVariableSpend(t, bucketOf));
  const spent = inMonth.reduce((s, t) => s + t.amount, 0);
  if (!isCurrent) {
    return {
      value: round(budgetFull - spent),
      formula: "living + lifestyle budget − actual day-to-day spend",
      inputs: { budget: round(budgetFull), spent: round(spent), daysCounted: dim, daysInMonth: dim },
    };
  }
  // Running month: steady bills (rent-like living costs paid early in the month) are taken as on plan,
  // and only the rest of the budget is pro-rated to today — otherwise every month would "lose" on day 3.
  const steady = inMonth.filter(isSteady).reduce((s, t) => s + t.amount, 0);
  const otherBudget = ((budgetFull - steady) * elapsed) / dim;
  const otherSpent = spent - steady;
  return {
    value: round(otherBudget - otherSpent),
    formula: "(budget − steady bills) pro-rated to today − other day-to-day spend",
    inputs: { budget: round(budgetFull), steadyBills: round(steady), budgetToDate: round(otherBudget), spentToDate: round(otherSpent), daysCounted: elapsed, daysInMonth: dim },
  };
}

/**
 * daysWon: surplus goes to the focus goal and pulls its arrival closer; overspend pushes it out.
 * Compared with the locked plan's projected arrival.
 */
export function daysWon(surplus: number, focus: Goal | undefined, monthly: number, today: string): Explained<number | null> {
  if (!focus) return { value: null, formula: "no focus goal", inputs: {} };
  const planned = projectGoal(focus, monthly, today);
  const now = projectGoal(focus, monthly, today, surplus);
  // months gained × 30, the same day count daysCost uses, so Home and What-If always agree
  const value = planned.months !== null && now.months !== null ? round((planned.months - now.months) * 30) : null;
  return {
    value,
    formula: "planned arrival − projected arrival (surplus added to the focus goal)",
    inputs: { goal: focus.name, surplus: round(surplus), monthly, plannedArrival: planned.arrival, projectedArrival: now.arrival },
  };
}

/** Saved so far toward a goal since the plan began: setup amount + months of contributions + cumulative surplus (focus only). */
export function savedSince(goal: Goal, monthly: number, planStart: string, today: string, surplusToFocus = 0): number {
  const m = Math.max(0, Math.floor(monthsBetween(planStart, today)));
  return round(futureValue(goal.already_saved, monthly, goal.growth_rate, m) + (goal.is_focus ? surplusToFocus : 0));
}

// ---------- kitties ----------
export type KittyState = "green" | "amber" | "red";
export interface KittyStatus {
  kitty: Kitty;
  category: Category | undefined;
  spent: number;
  pct: number;
  state: KittyState;
  over: number;
  daysCost: number | null;
}
export function kittyStatus(kitties: Kitty[], categories: Category[], txns: Transaction[], month: string, focusMonthly: number): KittyStatus[] {
  return kitties.map((k) => {
    const spent = txns.filter((t) => t.direction === "debit" && t.category_id === k.category_id && monthKey(t.txn_date) === month).reduce((s, t) => s + t.amount, 0);
    const pct = k.monthly_limit > 0 ? spent / k.monthly_limit : 0;
    const over = Math.max(0, spent - k.monthly_limit);
    return {
      kitty: k,
      category: categories.find((c) => c.id === k.category_id),
      spent: round(spent),
      pct,
      state: pct < 0.8 ? "green" : pct <= 1 ? "amber" : "red",
      over: round(over),
      daysCost: over > 0 ? daysCost(over, focusMonthly).value : 0,
    };
  });
}

// ---------- adviser target check ----------
export type AdviceKind = "over" | "on_track" | "short";
export interface Advice {
  kind: AdviceKind;
  projected: number;
  target: number;
  ratio: number;
  message: string;
  levers: { label: string; detail: string }[];
  assumptions: string;
}
export function adviserCheck(g: Goal, monthly: number, today: string, lifestyle: number): Advice {
  const months = Math.max(0, monthsBetween(today, g.target_date));
  const projected = round(futureValue(g.already_saved, monthly, g.growth_rate, months));
  const ratio = g.target > 0 ? projected / g.target : 0;
  const assumptions = `Assumes ${g.growth_rate}% a year growth, ₹${fmt(monthly)} a month, ${round(months, 1)} months to ${g.target_date}.`;
  if (ratio > 1.1) {
    const early = monthsToTarget(g.target, g.already_saved, monthly, g.growth_rate);
    return {
      kind: "over", projected, target: g.target, ratio, assumptions,
      message: `You'll reach about ₹${fmtShort(projected)} by ${g.target_date} without changes. Bigger target, or the same target sooner?`,
      levers: [
        { label: "Bigger target", detail: `Raise it to ₹${fmtShort(projected)}` },
        { label: "Same target sooner", detail: early === null ? "" : `Arrives ${addDays(today, early * AVG_MONTH_DAYS)}` },
      ],
    };
  }
  if (ratio >= 0.9) {
    return { kind: "on_track", projected, target: g.target, ratio, assumptions, message: `On track: about ₹${fmtShort(projected)} by ${g.target_date}.`, levers: [] };
  }
  const need = requiredMonthly(g.target, g.already_saved, g.growth_rate, months);
  const extra = round(need - monthly);
  const at = monthsToTarget(g.target, g.already_saved, monthly, g.growth_rate);
  const levers = [
    { label: "Later date", detail: at === null ? "Not reachable at this pace" : `Move the date to ${addDays(today, at * AVG_MONTH_DAYS)}` },
    { label: "Move from Lifestyle", detail: extra <= lifestyle ? `Move ₹${fmt(extra)} a month from Lifestyle` : `Lifestyle has only ₹${fmt(lifestyle)} — not enough alone` },
    { label: "Add income", detail: `Find ₹${fmt(extra)} more a month` },
  ];
  return { kind: "short", projected, target: g.target, ratio, assumptions, message: `Short by ₹${fmtShort(g.target - projected)} at this pace.`, levers };
}

// ---------- leaks ----------
export interface Leak {
  kind: "subscription" | "price_rise" | "repeat_small";
  merchant: string;
  monthly: number;
  detail: string;
  daysPerMonth: number | null;
}
export function findLeaks(
  txns: Transaction[], merchantName: (t: Transaction) => string, today: string, focusMonthly: number,
  isDiscretionary: (t: Transaction) => boolean = () => true,
): Leak[] {
  const debits = txns.filter((t) => t.direction === "debit" && !t.commitment_id && isDiscretionary(t));
  const byM = new Map<string, Transaction[]>();
  for (const t of debits) {
    const k = merchantName(t);
    if (!byM.has(k)) byM.set(k, []);
    byM.get(k)!.push(t);
  }
  const leaks: Leak[] = [];
  const since30 = addDays(today, -30);
  for (const [m, list] of byM) {
    list.sort((a, b) => a.txn_date.localeCompare(b.txn_date));
    const months = new Set(list.map((t) => monthKey(t.txn_date)));
    const amounts = list.map((t) => t.amount);
    const last = amounts[amounts.length - 1];
    const med = [...amounts].sort((a, b) => a - b)[Math.floor(amounts.length / 2)];
    const similar = amounts.filter((a) => Math.abs(a - med) / med <= 0.35).length;
    const doms = list.map((t) => +t.txn_date.slice(8, 10));
    const steadyDay = Math.max(...doms) - Math.min(...doms) <= 5;
    if (months.size >= 3 && list.length <= months.size + 1 && similar >= 3 && steadyDay) {
      leaks.push({ kind: "subscription", merchant: m, monthly: round(last), detail: `Charged in ${months.size} months`, daysPerMonth: daysCost(last, focusMonthly).value });
      const prev = amounts[amounts.length - 2];
      if (prev && last > prev * 1.05) leaks.push({ kind: "price_rise", merchant: m, monthly: round(last - prev), detail: `Went from ₹${fmt(prev)} to ₹${fmt(last)}`, daysPerMonth: daysCost(last - prev, focusMonthly).value });
      continue;
    }
    const small = list.filter((t) => t.amount < 300 && t.txn_date >= since30);
    if (small.length >= 6) {
      const total = small.reduce((s, t) => s + t.amount, 0);
      leaks.push({ kind: "repeat_small", merchant: m, monthly: round(total), detail: `${small.length} small spends in 30 days`, daysPerMonth: daysCost(total, focusMonthly).value });
    }
  }
  return leaks.sort((a, b) => b.monthly - a.monthly);
}

// ---------- slice and dice ----------
export function sumBy<T>(list: T[], key: (t: T) => string, val: (t: T) => number) {
  const m = new Map<string, number>();
  for (const x of list) m.set(key(x), (m.get(key(x)) || 0) + val(x));
  return [...m.entries()].map(([k, v]) => ({ key: k, value: round(v) })).sort((a, b) => b.value - a.value);
}

// ---------- formatting (Indian grouping) ----------
export function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-IN");
}
export function fmtShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e7) return `${round(n / 1e7, 2)} Cr`;
  if (a >= 1e5) return `${round(n / 1e5, 2)} L`;
  if (a >= 1e3) return `${round(n / 1e3, 1)}k`;
  return fmt(n);
}

export type { Plan };
