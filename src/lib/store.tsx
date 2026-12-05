"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { sb } from "./sb";
import type { Category, Commitment, Goal, IncomeSource, Kitty, Plan, Profile, Transaction } from "@/engine/types";

export interface Merchant { id: string; clean_name: string; aliases: string[]; default_category_id: string | null; online: boolean }
export interface Mailbox { id: string; provider: "gmail" | "outlook"; email: string; status: string; scan_window_months: number; last_scan_at: string | null }
export interface Nudge { id: string; kind: string; body: string; data: Record<string, unknown>; created_at: string; read_at: string | null }
export interface Wish { id: string; name: string; amount: number; priority: number | null; ai_note?: string | null; bought_at: string | null; created_at: string; added_by?: string | null }
export interface AppModule { key: string; label: string; enabled: boolean; sort: number }
export interface MailItem { id: string; ref: string; received_at: string; sender: string | null; subject: string | null; verdict: "transaction" | "not_bank" | "promo" | "skipped" | "ask" | "awaiting" | "pick" | "invoice" | "linked" | "resolved"; reason: string | null; question?: string | null; amount?: number | null; direction?: "debit" | "credit" | null; merchant?: string | null; txn_date?: string | null; candidates?: string[] | null; matched_txn?: string | null; total_amount?: number | null }
/** direction "out": a bill or invoice still to pay. "in": money someone still owes you (the rest of a part payment) */
export interface UpcomingItem { id: string; title: string; amount: number; due_date: string | null; status: "open" | "paid" | "dismissed"; source_ref: string | null; created_at: string; direction?: "in" | "out"; counterparty?: string | null; received?: number }
export interface Scan { id: string; mailbox_id: string | null; trigger: string; status: string; started_at: string; finished_at: string | null; found: number; added: number; skipped: number; error: string | null }

export interface Household { id: string; name: string; onboarded: boolean }

export interface Data {
  /** the signed-in login (id, name, role, own preferences) with the household's money settings folded in */
  profile: Profile;
  hh: Household;
  email: string;
  incomes: IncomeSource[];
  goals: Goal[];
  commitments: Commitment[];
  categories: Category[];
  kitties: Kitty[];
  plans: Plan[];
  merchants: Merchant[];
  transactions: Transaction[];
  mailboxes: Mailbox[];
  scans: Scan[];
  nudges: Nudge[];
  wishes: Wish[];
  modules: AppModule[];
  mailItems: MailItem[];
  upcoming: UpcomingItem[];
}

interface Store {
  data: Data | null;
  loading: boolean;
  error: string | null;
  refresh: (only?: (keyof Data)[]) => Promise<void>;
  eye: boolean; // true = amounts hidden
  setEye: (v: boolean) => void;
  patch: (fn: (d: Data) => Data) => void;
}

export const Ctx = createContext<Store | null>(null);

const num = <T extends object>(rows: T[] | null, keys: (keyof T)[]): T[] =>
  (rows ?? []).map((r) => {
    const o = { ...r } as Record<string, unknown>;
    for (const k of keys) if (o[k as string] != null) o[k as string] = Number(o[k as string]);
    return o as T;
  });

async function fetchAll(uid: string, email: string, only?: (keyof Data)[]): Promise<Partial<Data>> {
  const c = sb();
  if (!only) {
    const { data: me } = await c.from("profiles").select("role").eq("id", uid).maybeSingle();
    if (!me || me.role === "pending") throw new Error("PENDING");
  }
  const want = (k: keyof Data) => !only || only.includes(k);
  const since = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const q = {
    profile: want("profile") ? c.from("profiles").select("*").eq("id", uid).single() : null,
    hh: want("profile") ? c.from("households").select("*").order("created_at").limit(1).maybeSingle() : null,
    incomes: want("incomes") ? c.from("income_sources").select("*").order("sort").order("created_at") : null,
    goals: want("goals") ? c.from("goals").select("*").order("priority") : null,
    commitments: want("commitments") ? c.from("commitments").select("*").order("created_at") : null,
    categories: want("categories") ? c.from("categories").select("*").order("sort") : null,
    kitties: want("kitties") ? c.from("kitties").select("*") : null,
    plans: want("plans") ? c.from("plans").select("*").order("version") : null,
    merchants: want("merchants") ? c.from("merchants").select("*") : null,
    transactions: want("transactions") ? c.from("transactions").select("*").gte("txn_date", since).order("txn_date", { ascending: false }).limit(5000) : null,
    mailboxes: want("mailboxes") ? c.from("mailbox_connections").select("id,provider,email,status,scan_window_months,last_scan_at").order("created_at") : null,
    scans: want("scans") ? c.from("scans").select("*").order("started_at", { ascending: false }).limit(20) : null,
    wishes: want("wishes") ? c.from("wishes").select("*").order("created_at") : null,
    mailItems: want("mailItems") ? c.from("mail_items").select("id,ref,received_at,sender,subject,verdict,reason,question,amount,direction,merchant,txn_date,candidates,matched_txn,total_amount").order("received_at", { ascending: false }).limit(150) : null,
    upcoming: want("upcoming") ? c.from("upcoming").select("*").eq("status", "open").order("due_date", { ascending: true, nullsFirst: false }) : null,
    modules: want("modules") ? c.from("app_modules").select("key,label,enabled,sort").order("sort") : null,
    nudges: want("nudges") ? c.from("nudges").select("id,kind,body,data,created_at,read_at").order("created_at", { ascending: false }).limit(60) : null,
  };
  const keys = Object.keys(q) as (keyof typeof q)[];
  const res = await Promise.all(keys.map((k) => q[k]));
  const out: Record<string, unknown> = {};
  keys.forEach((k, i) => {
    const r = res[i] as { data: unknown; error: { message: string } | null } | null;
    if (!r) return;
    if (r.error) throw new Error(`${k}: ${r.error.message}`);
    out[k] = r.data;
  });
  if (out.profile) {
    // one Kairos household for every login: money settings come from the household row
    const me = out.profile as Profile;
    const h = (out.hh ?? {}) as Record<string, unknown>;
    const { id: hid, name: hname, created_at: _c, ...money } = h;
    void _c;
    out.profile = { ...me, ...money, id: me.id, name: me.name, role: me.role } as Profile;
    out.hh = { id: hid as string, name: (hname as string) ?? "", onboarded: !!money.onboarded };
  }
  if (out.profile) out.profile = num([out.profile as Profile], ["cushion_months_now", "banked_start", "wish_monthly", "goal_amount", "growth_rate"])[0];
  if (out.incomes) out.incomes = num(out.incomes as IncomeSource[], ["amount_monthly"]);
  if (out.goals) out.goals = num(out.goals as Goal[], ["target", "already_saved", "growth_rate"]);
  if (out.commitments) out.commitments = num(out.commitments as Commitment[], ["amount", "growth_rate"]);
  if (out.categories) out.categories = num(out.categories as Category[], ["monthly_target", "annual_amount", "due_month", "due_day", "adj_amount"]);
  if (out.wishes) out.wishes = num(out.wishes as Wish[], ["amount"]);
  if (out.upcoming) out.upcoming = num(out.upcoming as UpcomingItem[], ["amount", "received"]);
  if (out.mailItems) out.mailItems = num(out.mailItems as MailItem[], ["amount"]);
  if (out.kitties) out.kitties = num(out.kitties as Kitty[], ["monthly_limit"]);
  if (out.transactions) out.transactions = num(out.transactions as Transaction[], ["amount"]);
  if (out.plans) {
    out.plans = (out.plans as Plan[]).map((p) => ({
      ...p,
      split: Object.fromEntries(Object.entries(p.split).map(([k, v]) => [k, Number(v)])) as unknown as Plan["split"],
      goal_contrib: Object.fromEntries(Object.entries(p.goal_contrib || {}).map(([k, v]) => [k, Number(v)])),
    }));
  }
  out.email = email;
  return out as Partial<Data>;
}

export function StoreProvider({ uid, email, children }: { uid: string; email: string; children: ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [eye, setEyeState] = useState(false);

  const refresh = useCallback(async (only?: (keyof Data)[]) => {
    try {
      const part = await fetchAll(uid, email, only);
      setData((d) => ({ ...(d ?? ({} as Data)), ...part }) as Data);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [uid, email]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    try { const v = localStorage.getItem("kairos.eye"); if (v !== null) setEyeState(v === "1"); } catch {}
  }, []);
  useEffect(() => {
    if (data?.profile && localStorage.getItem("kairos.eye") === null) setEyeState(!!data.profile.eye_default);
  }, [data?.profile]);

  const setEye = (v: boolean) => { setEyeState(v); try { localStorage.setItem("kairos.eye", v ? "1" : "0"); } catch {} };
  const patch = (fn: (d: Data) => Data) => setData((d) => (d ? fn(d) : d));

  const value = useMemo(() => ({ data, loading, error, refresh, eye, setEye, patch }), [data, loading, error, refresh, eye]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("StoreProvider missing");
  return s;
}
