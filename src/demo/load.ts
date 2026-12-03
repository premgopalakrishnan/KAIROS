/* Loads (or reloads) the demo persona into the signed-in user's own rows. Runs under RLS — no server secret. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { personaRows } from "./rows";

const today = () => {
  // India date, so "today" matches what the user sees
  const now = new Date(Date.now() + 330 * 60_000);
  return now.toISOString().slice(0, 10);
};

async function chunked(sb: SupabaseClient, table: string, rows: object[], size = 200) {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await sb.from(table).insert(rows.slice(i, i + size));
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

export async function loadDemo(sb: SupabaseClient, onStep?: (s: string) => void) {
  const { data: u } = await sb.auth.getUser();
  const uid = u.user?.id;
  if (!uid) throw new Error("Not signed in");

  const { data: cats, error: ce } = await sb.from("categories").select("id,name").is("user_id", null);
  if (ce || !cats) throw new Error("categories: " + ce?.message);
  const byName = new Map(cats.map((c) => [c.name, c.id]));
  const catId = (n: string) => {
    const id = byName.get(n);
    if (!id) throw new Error("missing category " + n);
    return id;
  };

  onStep?.("Clearing old data");
  await sb.from("profiles").update({ focus_goal_id: null }).eq("id", uid);
  for (const t of ["transactions", "merchants", "plans", "kitties", "commitments", "goals", "income_sources", "chat_messages", "nudges", "month_closes", "statements", "scans"]) {
    const { error } = await sb.from(t).delete().eq("user_id", uid);
    if (error) throw new Error(`clear ${t}: ${error.message}`);
  }

  const rows = personaRows(uid, today(), catId);
  onStep?.("Setting up goals and plan");
  await chunked(sb, "income_sources", rows.income_sources);
  await chunked(sb, "goals", rows.goals);
  await chunked(sb, "commitments", rows.commitments);
  await chunked(sb, "kitties", rows.kitties);
  await chunked(sb, "plans", rows.plans);
  await chunked(sb, "merchants", rows.merchants);
  onStep?.("Rebuilding six months from the inbox");
  await chunked(sb, "transactions", rows.transactions);
  const { error } = await sb.from("profiles").update(rows.profile).eq("id", uid);
  if (error) throw new Error("profile: " + error.message);
  return { transactions: rows.transactions.length };
}
