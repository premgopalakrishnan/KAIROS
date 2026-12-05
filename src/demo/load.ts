/* Loads (or reloads) the sample persona into the one Kairos household. Admin action; replaces the household's money data. Runs under RLS. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPersona2 } from "./persona2";
import { demoNudges } from "./nudges";
import { fillSampleHistory } from "./fill";

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

async function chunked(sb: SupabaseClient, table: string, rows: object[], size = 200) {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await sb.from(table).insert(rows.slice(i, i + size));
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

// a reset leaves nothing behind: Clarify's mail questions and the bills found in mail go too (the next scan reads the mailbox afresh)
const MONEY_TABLES = ["mail_items", "upcoming", "wishes", "transactions", "merchants", "plans", "kitties", "commitments", "goals", "chat_messages", "nudges", "month_closes", "statements", "scans", "income_sources", "categories"];

/** Admin: wipe Kairos back to a blank first-run (logins and connected mailboxes stay), so anyone can go through setup again. */
export async function resetKairos(sb: SupabaseClient) {
  // what Kairos said about the old data goes too: his Plan reads, Home callouts, ticked-off items, wish notes
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("kairos.") && k !== "kairos.eye") localStorage.removeItem(k); } catch {}
  const { data: h } = await sb.from("households").select("id").order("created_at").limit(1).single();
  if (!h) throw new Error("Household not found");
  await sb.from("households").update({ focus_goal_id: null }).eq("id", h.id);
  for (const t of MONEY_TABLES) {
    const { error } = await sb.from(t).delete().eq("user_id", h.id);
    if (error) throw new Error(`clear ${t}: ${error.message}`);
  }
  await sb.from("mailbox_connections").update({ last_scan_at: null }).eq("user_id", h.id);
  const { error } = await sb.from("households").update({ name: "Kairos", onboarded: false, banked_start: 0, tracking_since: null, budget_month: null, wish_monthly: 0, goal_name: null, goal_amount: null, goal_date: null, goal_set_at: null, freedom_plan_date: null, growth_rate: 0.11, demo_loaded: false }).eq("id", h.id);
  if (error) throw new Error(error.message);
}

/**
 * "Load dummy data": allowed once after a reset. If the household has already set up its income and budget, the sample is
 * built around those settings (six months of history on its own paydays, EMIs, SIPs and targets, plus a wish list scaled to
 * its income and the reminders that history would have raised). With no setup yet, the full sample person, Arjun, is loaded.
 */
export async function loadDummy(sb: SupabaseClient, onStep?: (s: string) => void): Promise<{ mode: "fitted" | "arjun"; rows: number }> {
  const { data: h } = await sb.from("households").select("id,demo_loaded,wish_monthly").order("created_at").limit(1).single();
  if (!h) throw new Error("Household not found");
  if (h.demo_loaded) throw new Error("Dummy data is already loaded. Start over first to load it again.");
  const [{ data: lines }, { data: streams }] = await Promise.all([
    sb.from("categories").select("id,name,bucket,monthly_target,annual_amount,due_month,due_day,user_id").not("user_id", "is", null),
    sb.from("income_sources").select("id,amount_monthly"),
  ]);
  const budget = (lines ?? []).filter((c) => ["fixed", "savings", "planned", "living"].includes(c.bucket));
  let out: { mode: "fitted" | "arjun"; rows: number };
  if (budget.length && (streams ?? []).length) {
    onStep?.("Building six months around your settings");
    const n = await fillSampleHistory(sb, today(), onStep);
    const income = (streams ?? []).reduce((a, s) => a + (Number(s.amount_monthly) || 0), 0);
    // a wish list sized to this income: something small, a trip, and one big temptation
    const { count } = await sb.from("wishes").select("id", { count: "exact", head: true });
    if (!count) {
      const r = (x: number) => Math.max(500, Math.round(x / 500) * 500);
      const { error: we } = await sb.from("wishes").insert([
        { user_id: h.id, name: "Noise-cancelling headphones", amount: r(income * 0.03), priority: 1 },
        { user_id: h.id, name: "Weekend trip", amount: r(income * 0.1), priority: 2 },
        { user_id: h.id, name: "New phone", amount: r(income * 0.4), priority: 3 },
      ]);
      if (we) throw new Error("wishes: " + we.message);
      if (!Number(h.wish_monthly)) await sb.from("households").update({ wish_monthly: r(income * 0.03) }).eq("id", h.id);
    }
    // the reminders the history would have produced (bill due, line running hot, income in)
    const { data: tx } = await sb.from("transactions").select("id,txn_date,amount,direction,category_id").eq("is_demo", true);
    const lineCats = budget.map((c) => ({ ...c, monthly_target: Number(c.monthly_target) })) as unknown as Parameters<typeof demoNudges>[1];
    const nudges = demoNudges(today(), lineCats, (tx ?? []) as Parameters<typeof demoNudges>[2], income);
    if (nudges.length) await chunked(sb, "nudges", nudges.map((x) => ({ ...x, user_id: h.id })));
    out = { mode: "fitted", rows: n };
  } else {
    const r = await loadDemo(sb, onStep);
    out = { mode: "arjun", rows: r.transactions };
  }
  await sb.from("households").update({ demo_loaded: true, onboarded: true }).eq("id", h.id);
  return out;
}

export async function loadDemo(sb: SupabaseClient, onStep?: (s: string) => void) {
  const { data: h } = await sb.from("households").select("id").order("created_at").limit(1).single();
  const uid = h?.id as string | undefined;
  if (!uid) throw new Error("Household not found");

  const { data: sys, error: ce } = await sb.from("categories").select("id,name").is("user_id", null);
  if (ce || !sys) throw new Error("categories: " + ce?.message);
  const sysId = new Map(sys.map((c) => [c.name, c.id]));

  onStep?.("Clearing old data");
  await sb.from("households").update({ focus_goal_id: null }).eq("id", uid);
  for (const t of MONEY_TABLES) {
    const { error } = await sb.from(t).delete().eq("user_id", uid);
    if (error) throw new Error(`clear ${t}: ${error.message}`);
  }

  const p = buildPersona2(today());
  onStep?.("Setting up income and budget");
  const lineId: Record<string, string> = {};
  const cats = p.lines.map((l, i) => {
    const id = crypto.randomUUID();
    lineId[l.key] = id;
    return { id, user_id: uid, name: l.name, bucket: l.bucket, monthly_target: l.monthly_target, annual_amount: l.annual_amount ?? null, due_month: l.due_month ?? null, due_day: l.due_day ?? null, online_split: !!l.online_split, sort: 100 + i };
  });
  const streamId: Record<string, string> = {};
  const streams = p.streams.map((s, i) => {
    const id = crypto.randomUUID();
    streamId[s.key] = id;
    return { id, user_id: uid, kind: s.kind, label: s.label, amount_monthly: s.amount_monthly, payday: s.payday, varies: s.key === "freelance", match_hint: s.match_hint, sort: i };
  });
  await chunked(sb, "categories", cats);
  await chunked(sb, "income_sources", streams);
  onStep?.("Rebuilding six months from the inbox");
  await chunked(sb, "transactions", p.txns.map((t, i) => ({
    user_id: uid, txn_date: t.txn_date, amount: t.amount, direction: t.direction, merchant_raw: t.merchant_raw,
    category_id: t.line ? lineId[t.line] : t.system ? sysId.get(t.system) ?? null : null,
    income_source_id: t.stream ? streamId[t.stream] : null,
    channel: t.channel, online: t.online, source: t.source, source_ref: `demo-${i}`, confidence: t.confidence, needs_sort: t.needs_sort, is_demo: true,
  })));
  const lineCats = cats.map((c) => ({ ...c, monthly_target: Number(c.monthly_target) }));
  const txnsForEngine = p.txns.map((t, i) => ({ id: String(i), txn_date: t.txn_date, amount: t.amount, direction: t.direction, category_id: t.line ? lineId[t.line] : null }));
  await chunked(sb, "nudges", demoNudges(today(), lineCats, txnsForEngine, 120000).map((n) => ({ ...n, user_id: uid })));
  await chunked(sb, "wishes", p.wishes.map((w) => ({ ...w, user_id: uid })));
  const { error } = await sb.from("households").update(p.profile).eq("id", uid);
  if (error) throw new Error("profile: " + error.message);
  return { transactions: p.txns.length };
}
