// Connect a Gmail or Outlook mailbox (read-only). POST {action:"start"} returns the consent URL; Google/Microsoft redirect back here (GET).
import { admin, cors, household, json, member, sign, verify } from "../_shared/util.ts";
import { authUrl, exchange } from "../_shared/mail.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET") {
    let back = "https://kairos.cokindlelabs.com";
    try {
      const st = await verify<{ uid: string; provider: "gmail" | "outlook"; back: string }>(url.searchParams.get("state") ?? "");
      back = st.back;
      if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error_description") ?? url.searchParams.get("error")!);
      const t = await exchange(st.provider, url.searchParams.get("code") ?? "");
      const db = admin();
      const hh = await household();
      const { data: existing } = await db.from("mailbox_connections").select("id").eq("user_id", hh).eq("provider", st.provider).eq("email", t.email).maybeSingle();
      let id = existing?.id;
      if (!id) {
        const { data: ins, error } = await db.from("mailbox_connections").insert({ user_id: hh, provider: st.provider, email: t.email }).select("id").single();
        if (error) throw new Error(error.message);
        id = ins.id;
      } else await db.from("mailbox_connections").update({ status: "active" }).eq("id", id);
      await db.from("mailbox_tokens").upsert({ connection_id: id, refresh_token_enc: t.refresh, access_token_enc: t.access, expires_at: t.expires, updated_at: new Date().toISOString() });
      return Response.redirect(`${back}/?connected=${id}`, 302);
    } catch (e) {
      return Response.redirect(`${back}/?mail_error=${encodeURIComponent((e as Error).message)}`, 302);
    }
  }
  try {
    const { uid, role } = await member(req);
    if (role !== "admin") return json({ error: "Only an admin can connect a mailbox" }, 403);
    const { provider, return_to, login_hint } = await req.json();
    if (provider !== "gmail" && provider !== "outlook") return json({ error: "Unknown provider" }, 400);
    const back = /^https:\/\/([a-z0-9-]+\.)*(cokindlelabs\.com|vercel\.app)$|^http:\/\/localhost(:\d+)?$/.test(return_to) ? return_to : "https://kairos.cokindlelabs.com";
    const state = await sign({ uid, provider, back, exp: Date.now() + 15 * 60_000 });
    return json({ url: authUrl(provider, state, login_hint) });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
