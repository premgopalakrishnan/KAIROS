/* Turns the persona into table rows for one user. Used by the in-app "Reset demo" and by the seed script. */
import { buildPersona, personaPlan } from "./persona";

export function personaRows(userId: string, today: string, catId: (name: string) => string, uuid: () => string = () => crypto.randomUUID()) {
  const p = buildPersona(today, uuid);
  const goalIds: Record<string, string> = {};
  p.goals.forEach((g) => (goalIds[g.key] = uuid()));
  const comIds: Record<string, string> = {};
  p.commitments.forEach((c) => (comIds[c.key] = uuid()));
  const plan = personaPlan(p, goalIds, comIds);

  const merchantIds: Record<string, string> = {};
  const merchants = p.merchants.map((m) => {
    const id = uuid();
    merchantIds[m.clean_name] = id;
    return { id, user_id: userId, clean_name: m.clean_name, default_category_id: catId(m.category), online: m.online, aliases: [] as string[] };
  });

  return {
    profile: { ...p.profile, focus_goal_id: goalIds.goa },
    income_sources: p.incomes.map((s) => ({ id: uuid(), user_id: userId, ...s })),
    goals: p.goals.map(({ key, ...g }) => ({ id: goalIds[key], user_id: userId, ...g })),
    commitments: p.commitments.map(({ key, goal_key, ...c }) => ({ id: comIds[key], user_id: userId, ...c, goal_id: goal_key ? goalIds[goal_key] : null, match_hint: null })),
    kitties: p.kitties.map((k) => ({ id: uuid(), user_id: userId, category_id: catId(k.category), monthly_limit: k.monthly_limit })),
    plans: [{
      id: uuid(), user_id: userId, version: 1, locked_at: p.planStart + "T09:00:00Z", effective_from: p.planStart,
      split: plan.split, goal_contrib: plan.goalContrib,
      assumptions: { push: "balanced", livingBasics: p.livingBasics, takeHome: plan.takeHome, cushionTarget: plan.cushionTarget, explanation: plan.explanation },
      is_active: true,
    }],
    merchants,
    transactions: p.transactions.map((t, i) => ({
      id: t.id, user_id: userId, txn_date: t.txn_date, amount: t.amount, direction: t.direction,
      merchant_id: t.merchant ? merchantIds[t.merchant] ?? null : null, merchant_raw: t.merchant_raw,
      category_id: t.category ? catId(t.category) : null, channel: t.channel, online: t.online, source: t.source,
      source_ref: `demo-${i}`, commitment_id: t.commitment_key ? comIds[t.commitment_key] : null,
      confidence: t.confidence, needs_sort: t.needs_sort, is_demo: true,
    })),
  };
}
