// Setup check: says which keys are set (yes/no only, never the values) and whether Google is configured.
const keys = ["ANTHROPIC_API_KEY", "TOKEN_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
Deno.serve(() => {
  const set = Object.fromEntries(keys.map((k) => [k, !!Deno.env.get(k)]));
  const gid = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
  return new Response(JSON.stringify({ set, google_id_looks_right: gid.endsWith(".apps.googleusercontent.com"), token_key_length_ok: (Deno.env.get("TOKEN_KEY") ?? "").length >= 24 }), { headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
});
