/* Loads (or reloads) the sample persona into the one Kairos household. Admin action; replaces the household's money data. Runs under RLS. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPersona2 } from "./persona2";
import { demoNudges } from "./nudges";

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

async function chunked(sb: SupabaseClient, table: string, rows: object[], size = 200) {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await sb.from(table).insert(rows.slice(i, i + size));
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

const MONEY_TABLES = ["wishes", "transactions", "merchants", "plans", "kitties", "commitments", "goals", "chat_messages", "nudges", "month_closes", "statements", "scans", "income_sources", "categories"];

/** Admin: wipe Kairos back to a blank first-run (logins and connected mailboxes stay), so anyone can go through setup again. */
export async function resetKairos(sb: SupabaseClient) {
  const { data: h } = await sb.from("households").select("id").order("created_at").limit(1).single();
  if (!h) throw new Error("Household not found");
  await sb.from("households").update({ focus_goal_id: null }).eq("id", h.id);
  for (const t of MONEY_TABLES) {
    const { error } = await sb.from(t).delete().eq("user_id", h.id);
    if (error) throw new Error(`clear ${t}: ${error.message}`);
  }
  await sb.from("mailbox_connections").update({ last_scan_at: null }).eq("user_id", h.id);
  const { error } = await sb.from("households").update({ name: "Kairos", onboarded: false, banked_start: 0, tracking_since: null, budget_month: null, wish_monthly: 0, goal_name: null, goal_amount: null, goal_date: null, goal_set_at: null, freedom_plan_date: null, growth_rate: 0.11 }).eq("id", h.id);
  if (error) throw new Error(error.message);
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
