// Username sign-in. The browser sends a username and password; Kairos finds that login's email on the server and signs in
// with it, so a username works even after its owner adds a real email (and the email is never shown to anyone).
// The same answer for a wrong username or a wrong password, so nobody can tell which usernames exist.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Server is missing ${k}`); return v; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { username, password } = await req.json().catch(() => ({}));
    const u = String(username ?? "").trim().toLowerCase();
    const no = () => json({ error: "That username or password doesn't match." }, 400);
    if (!/^[a-z0-9._-]{2,40}$/.test(u) || typeof password !== "string" || !password || password.length > 200) return no();
    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const { data: p } = await db.from("profiles").select("id").eq("username", u).maybeSingle();
    let email = `${u}@kairos.app`;
    if (p?.id) { const { data } = await db.auth.admin.getUserById(p.id); if (data?.user?.email) email = data.user.email; }
    const r = await fetch(`${env("SUPABASE_URL")}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: env("SUPABASE_ANON_KEY"), "content-type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    const j = await r.json();
    if (!r.ok) return r.status === 429 ? json({ error: "Too many tries. Wait a minute and try again." }, 429) : no();
    return json({ access_token: j.access_token, refresh_token: j.refresh_token });
  } catch {
    return json({ error: "Sign-in failed. Try again." }, 400);
  }
});
