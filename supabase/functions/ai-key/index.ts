// The household's own Anthropic key: an admin adds it, Kairos checks it works, seals it, and keeps only the last four
// characters where the app can see them. {clear:true} goes back to Kairos' own key.
import { admin, cors, household, json, member, seal } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { role } = await member(req);
    if (role !== "admin") return json({ error: "Only an admin can change the AI key" }, 403);
    const body = await req.json().catch(() => ({}));
    const db = admin();
    const hh = await household();
    if (body.clear) {
      await db.from("ai_keys").delete().eq("household_id", hh);
      await db.from("households").update({ ai_key_hint: null, ai_key_set_at: null }).eq("id", hh);
      return json({ ok: true, using: "default" });
    }
    const key = String(body.key ?? "").trim();
    if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(key)) return json({ error: "That doesn't look like an Anthropic API key (it starts with sk-ant-)." }, 400);
    // a free check: list the models the key can use. No tokens spent.
    const r = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } });
    if (!r.ok) return json({ error: r.status === 401 ? "Anthropic refused this key. Check it and try again." : `Anthropic answered ${r.status}. Try again in a minute.` }, 400);
    await db.from("ai_keys").upsert({ household_id: hh, key_enc: await seal(key) });
    await db.from("households").update({ ai_key_hint: key.slice(-4), ai_key_set_at: new Date().toISOString() }).eq("id", hh);
    return json({ ok: true, using: "own", hint: key.slice(-4) });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
