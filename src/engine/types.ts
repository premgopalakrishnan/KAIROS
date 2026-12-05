// Kairos money engine — shared types. Every screen and the chat read numbers only through the engine.

export type Frequency = "monthly" | "quarterly" | "half_yearly" | "yearly" | "one_time";
export type PushLevel = "comfortable" | "balanced" | "stretch";
export type Bucket = "fixed" | "savings" | "planned" | "living" | "lifestyle" | "goals" | "income" | "transfer";

export interface Profile {
  id: string;
  name: string | null;
  username?: string | null;
  avatar_url?: string | null;
  age_group?: string | null;
  contact_email?: string | null;
  role: "user" | "admin" | "pending";
  payday: number | null;
  push_level: PushLevel;
  cushion_months_now: number | null;
  focus_goal_id: string | null;
  idle_lock_minutes: number;
  eye_default: boolean;
  onboarded: boolean;
  last_manual_scan_at: string | null;
  scan_interval_minutes: number;
  banked_start: number;
  tracking_since: string | null;
  budget_month: string | null;
  wish_monthly: number;
  goal_name?: string | null;
  goal_amount?: number | null;
  goal_date?: string | null;
  growth_rate?: number | null; // savings growth a year, e.g. 0.11
  freedom_plan_date?: string | null;
}

export interface IncomeSource {
  id: string;
  kind: string;
  label: string | null;
  amount_monthly: number;
  payday: number | null;
  varies: boolean;
  match_hint?: string | null;
  sort?: number;
}

export interface Goal {
  id: string;
  name: string;
  photo_url: string | null;
  target: number;
  already_saved: number;
  target_date: string; // YYYY-MM-DD
  priority: number;
  is_focus: boolean;
  growth_rate: number; // % per year
}

export interface Commitment {
  id: string;
  kind: string;
  option_type: string | null;
  label: string;
  amount: number;
  frequency: Frequency;
  due_day: number | null;
  start_date: string;
  end_date: string | null;
  goal_id: string | null;
  growth_rate: number | null;
  counts_as: "saving" | "fixed";
}

export interface Category {
  id: string;
  name: string;
  bucket: Bucket;
  icon: string | null;
  color: string | null;
  user_id: string | null;
  sort: number;
  monthly_target: number;
  annual_amount: number | null;
  due_month: number | null;
  due_day: number | null;
  online_split: boolean;
  adj_month?: string | null;
  adj_amount?: number;
  monthly_base?: number;
}

export interface Kitty {
  id: string;
  category_id: string;
  monthly_limit: number;
}

export interface Transaction {
  id: string;
  txn_date: string;
  amount: number;
  direction: "debit" | "credit";
  merchant_id: string | null;
  merchant_raw: string | null;
  category_id: string | null;
  channel: string;
  online: boolean | null;
  source: string;
  commitment_id: string | null;
  income_source_id: string | null;
  needs_sort: boolean;
  edited: boolean;
  is_demo: boolean;
  note: string | null;
  cash_from?: string | null;
  origin?: string | null;
  /** the bank's own reference number, when the alert printed one */
  bank_ref?: string | null;
  /** set when this row looks like an earlier one and Kairos could not prove it either way */
  dup_of?: string | null;
  /** where it came from: the mail id or statement row */
  source_ref?: string | null;
  /** a bank statement showed this payment: proof for a Quick Add entry */
  cleared_by_statement?: boolean;
}

export interface Split {
  fixed: number;
  living: number;
  lifestyle: number;
  cushion: number;
  goals: number;
}

export interface Plan {
  id: string;
  version: number;
  locked_at: string | null;
  effective_from: string;
  split: Split;
  goal_contrib: Record<string, number>;
  assumptions: Record<string, unknown>;
  is_active: boolean;
}

/** Every engine number travels with the inputs that produced it. */
export interface Explained<T> {
  value: T;
  formula: string;
  inputs: Record<string, number | string | null>;
}
