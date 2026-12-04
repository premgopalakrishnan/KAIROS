// Phone notifications (Web Push). VAPID keys are made here on first use and kept in the database, so they never leave the server.
// GET  → { publicKey }                      used by the app to subscribe
// POST { nudge_id, hook }                    called by the database when a notification is written
// POST { test: true } with a user token      sends a test notification to the caller's devices
import webpush from "npm:web-push@3.6.7";
import { admin, cors, json, userId } from "../_shared/util.ts";

async function keys(db: ReturnType<typeof admin>) {
  const { data } = await db.from("server_keys").select("name,value").in("name", ["vapid_public", "vapid_private", "push_hook"]);
  const m = new Map((data ?? []).map((r: { name: string; value: string }) => [r.name, r.value]));
  if (!m.get("vapid_public") || !m.get("vapid_private")) {
    const k = webpush.generateVAPIDKeys();
    await db.from("server_keys").upsert([{ name: "vapid_public", value: k.publicKey }, { name: "vapid_private", value: k.privateKey }], { onConflict: "name", ignoreDuplicates: true });
    const { data: again } = await db.from("server_keys").select("name,value").in("name", ["vapid_public", "vapid_private"]);
    for (const r of again ?? []) m.set(r.name, r.value);
  }
  return { pub: m.get("vapid_public")!, priv: m.get("vapid_private")!, hook: m.get("push_hook") };
}

async function sendTo(db: ReturnType<typeof admin>, uid: string | null, payload: { title: string; body: string; tag?: string }) {
  const k = await keys(db);
  webpush.setVapidDetails("mailto:kairos.outskill@gmail.com", k.pub, k.priv);
  let q = db.from("push_subscriptions").select("id,endpoint,p256dh,auth");
  if (uid) q = q.eq("user_id", uid);
  const { data: subs } = await q;
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return sent;
}

const TITLE: Record<string, string> = { daily_snapshot: "Your 10 PM snapshot", bill_due: "Coming up", income_late: "Expected income", income_landed: "Income arrived" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = admin();
  try {
    if (req.method === "GET") return json({ publicKey: (await keys(db)).pub });
    const body = await req.json().catch(() => ({}));
    if (body.test) {
      const uid = await userId(req);
      return json({ sent: await sendTo(db, uid, { title: "Kairos", body: "Phone notifications are on. Your 10 PM snapshot will arrive here.", tag: "test" }) });
    }
    const k = await keys(db);
    if (!body.hook || body.hook !== k.hook) return json({ error: "forbidden" }, 403);
    const { data: n } = await db.from("nudges").select("id,user_id,kind,body").eq("id", body.nudge_id).single();
    if (!n) return json({ error: "not found" }, 404);
    // one Kairos household: every signed-up phone gets it
    return json({ sent: await sendTo(db, null, { title: TITLE[n.kind] ?? "Kairos", body: n.body, tag: n.kind }) });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
