"use client";
if (typeof window !== "undefined") (window as unknown as { __kairosPreview?: boolean }).__kairosPreview = true;
/* Dev only: renders the app on the demo persona in memory, with no network, for screenshots and layout checks. */
import { useEffect, useMemo, useState } from "react";
import { Ctx, type Data } from "@/lib/store";
import { buildPersona2 } from "@/demo/persona2";
import { demoNudges } from "@/demo/nudges";
import Lock from "@/screens/Lock";
import Shell from "@/screens/Shell";
import Login from "@/screens/Login";
import Setup from "@/screens/Setup";
import type { Category, Transaction } from "@/engine/types";

function fake(): Data {
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const p = buildPersona2(today);
  const sysNames = ["Salary", "Other income", "Transfers", "Uncategorised"];
  const base = { icon: null, color: null, monthly_target: 0, annual_amount: null, due_month: null, due_day: null, online_split: false };
  const sys: Category[] = sysNames.map((n, i) => ({ ...base, id: "sys-" + i, name: n, bucket: n === "Transfers" ? "transfer" : n === "Uncategorised" ? "lifestyle" : "income", user_id: null, sort: i }));
  const lines: Category[] = p.lines.map((l, i) => ({ ...base, id: "l-" + l.key, name: l.name, bucket: l.bucket, user_id: "u", sort: 100 + i, monthly_target: l.monthly_target, annual_amount: l.annual_amount ?? null, due_month: l.due_month ?? null, due_day: l.due_day ?? null, online_split: !!l.online_split }));
  const sysId = (n: string) => sys.find((c) => c.name === n)!.id;
  const txns: Transaction[] = p.txns.map((t, i) => ({
    id: "t" + i, txn_date: t.txn_date, amount: t.amount, direction: t.direction, merchant_id: null, merchant_raw: t.merchant_raw,
    category_id: t.line ? "l-" + t.line : t.system ? sysId(t.system) : null, channel: t.channel, online: t.online, source: t.source,
    commitment_id: null, income_source_id: t.stream ? "s-" + t.stream : null, needs_sort: t.needs_sort, edited: false, is_demo: true, note: null,
  })).reverse();
  return {
    email: "judge@kairos.demo",
    hh: { id: "h", name: "Arjun Mehta", onboarded: true },
    profile: { id: "u", name: "Arjun", role: "admin", payday: 1, push_level: "balanced", cushion_months_now: null, focus_goal_id: null, idle_lock_minutes: 5, eye_default: false, onboarded: true, last_manual_scan_at: null, scan_interval_minutes: 360, banked_start: p.profile.banked_start, tracking_since: p.profile.tracking_since, budget_month: p.profile.budget_month, wish_monthly: p.profile.wish_monthly, goal_name: "Financial freedom fund", goal_amount: 5000000, goal_date: null },
    incomes: p.streams.map((s, i) => ({ id: "s-" + s.key, kind: s.kind, label: s.label, amount_monthly: s.amount_monthly, payday: s.payday, varies: false, sort: i })),
    goals: [], commitments: [], kitties: [], plans: [], merchants: [],
    categories: [...sys, ...lines], transactions: txns,
    wishes: p.wishes.map((w, i) => ({ id: "w" + i, ...w, bought_at: null, created_at: new Date().toISOString() })),
    modules: [],
    mailItems: [{ id: "m1", ref: "x", received_at: new Date().toISOString(), sender: "friend@gmail.com", subject: "Dinner plans this weekend?", verdict: "not_bank", reason: "no amount or bank words: not a banking email" }],
    nudges: demoNudges(today, lines, txns, 120000).map((n, i) => ({ id: "n" + i, ...n })),
    mailboxes: [{ id: "m", provider: "gmail", email: "kairos.outskill@gmail.com", status: "active", scan_window_months: 6, last_scan_at: new Date().toISOString() }], scans: [],
  } as unknown as Data;
}

export default function Preview() {
  const [data, setData] = useState<Data | null>(null);
  const [eye, setEye] = useState(false);
  useEffect(() => {
    // ?data=real loads a local, untracked copy of a household (public/__real.json) so screens can be checked with its numbers
    if (new URLSearchParams(window.location.search).get("data") === "real") {
      fetch("/__real.json").then((r) => r.json()).then((j) => {
        const { id: hid, name: hname, ...money } = j.hh;
        setData({ ...fake(), email: "prem@kairos.app", hh: { id: hid, name: hname, onboarded: true }, profile: { ...j.profile, ...money, id: j.profile.id, name: j.profile.name, role: j.profile.role },
          incomes: j.incomes, categories: j.categories, transactions: j.transactions, modules: j.modules, wishes: j.wishes, nudges: [], mailItems: [], mailboxes: [], upcoming: [] } as unknown as Data);
      }).catch(() => setData(fake()));
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(fake());
  }, []);
  const value = useMemo(() => ({ data, loading: !data, error: null, refresh: async () => {}, eye, setEye, patch: (fn: (d: Data) => Data) => setData((d) => (d ? fn(d) : d)) }), [data, eye]);
  const screen = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("screen") : null;
  if (screen === "login") return <Login />;
  if (screen === "lock") return <Lock mode="locked" onOpen={() => {}} onChange={() => {}} />;
  return <Ctx.Provider value={value}>{screen === "setup" && data ? <Setup onDone={() => {}} /> : <Shell />}</Ctx.Provider>;
}
