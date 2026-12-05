// Shared helpers for Kairos Edge Functions.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
export const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Server is missing ${k}`);
  return v;
};

export function admin(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}
/** Client acting as the caller (RLS applies). */
export function asUser(req: Request): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
}
export async function userId(req: Request): Promise<string> {
  const { data, error } = await asUser(req).auth.getUser();
  if (error || !data.user) throw new Error("Not signed in");
  return data.user.id;
}

/** The caller's login id and role; throws unless they are a member of the Kairos household. */
export async function member(req: Request): Promise<{ uid: string; role: string }> {
  const uid = await userId(req);
  const { data } = await admin().from("profiles").select("role").eq("id", uid).single();
  if (!data || !["admin", "user"].includes(data.role)) throw new Error("Your login is waiting for an admin to add you");
  return { uid, role: data.role };
}
export async function household(): Promise<string> {
  const { data, error } = await admin().from("households").select("id").order("created_at").limit(1).single();
  if (error || !data) throw new Error("Household missing");
  return data.id;
}

// ---- AES-GCM for refresh tokens ----
async function key() {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env("TOKEN_KEY")));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function seal(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(text)));
  return b64(iv) + "." + b64(ct);
}
export async function open(sealed: string) {
  const [iv, ct] = sealed.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(), unb64(ct)));
}
export async function sign(payload: object) {
  const body = b64(new TextEncoder().encode(JSON.stringify(payload)));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("TOKEN_KEY")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body))));
  return encodeURIComponent(body + "." + sig);
}
export async function verify<T>(token: string): Promise<T> {
  const [body, sig] = decodeURIComponent(token).split(".");
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("TOKEN_KEY")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("HMAC", k, unb64(sig), new TextEncoder().encode(body));
  if (!ok) throw new Error("Bad state");
  const p = JSON.parse(new TextDecoder().decode(unb64(body)));
  if (p.exp && Date.now() > p.exp) throw new Error("Link expired, try again");
  return p as T;
}

// ---- Claude ----
// The household may bring its own Anthropic key (Settings › AI key). It is sealed in ai_keys, read here once per request,
// and used for every model call of that request; without one, Kairos' own key is used.
let OWN_KEY: string | null = null;
export async function useHouseholdKey() {
  OWN_KEY = null;
  try {
    const { data } = await admin().from("ai_keys").select("key_enc").limit(1).maybeSingle();
    if (data?.key_enc) OWN_KEY = await open(data.key_enc);
  } catch (e) { console.error("own key unreadable, using the default", (e as Error).message); }
}
export const MODEL_FAST = "claude-haiku-5-5";
export const MODEL_CHAT = "claude-sonnet-5-5";
// USD per million tokens (input, output). Haiku 5.5 costs five times more once a prompt passes 100,000 tokens.
const PRICE: Record<string, [number, number]> = { "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-5": [2, 10] };
/** Every model call is logged (feature, tokens, approximate cost) for Settings › AI usage. Never blocks or breaks the answer. */
async function logUsage(feature: string, model: string, u: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | undefined) {
  try {
    const inp = (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0), out = u?.output_tokens ?? 0;
    const [pi, po] = PRICE[model] ?? [2, 10];
    const long = model === "claude-haiku-5-5" && inp > 100_000 ? 5 : 1;
    const cost = ((inp * pi + out * po) * long) / 1_000_000;
    await admin().from("ai_usage").insert({ feature, model, input_tokens: inp, output_tokens: out, cost_usd: Math.round(cost * 1e6) / 1e6 });
  } catch (e) { console.error("usage log failed", (e as Error).message); }
}

/**
 * One structured answer from Claude, returned through a tool.
 * The fast model is forced to call the tool. The chat model does not accept a forced tool, so it is asked to call it
 * (force: false); if it answers in plain words instead, those words come back under `textKey`.
 */
export async function claudeTool<T>(opts: { model: string; system: string; messages: unknown[]; tool: { name: string; description: string; input_schema: unknown }; max_tokens?: number; force?: boolean; textKey?: string; feature?: string }): Promise<T> {
  const force = opts.force ?? opts.model !== MODEL_CHAT;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": OWN_KEY ?? env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: opts.model, max_tokens: opts.max_tokens ?? 800, system: opts.system, messages: opts.messages,
      tools: [opts.tool], tool_choice: force ? { type: "tool", name: opts.tool.name } : { type: "auto" },
    }),
  });
  if (!r.ok) throw new Error(OWN_KEY && (r.status === 401 || r.status === 403) ? "Your own AI key was refused. Check or remove it in Settings › AI key." : `Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  await logUsage(opts.feature ?? "Other", opts.model, j.usage);
  const use = j.content?.find((c: { type: string }) => c.type === "tool_use");
  const text = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("\n").trim();
  if (use) {
    const input = { ...(use.input ?? {}) } as Record<string, unknown>;
    if (opts.textKey) {
      // the model sometimes writes the answer as plain text and starts the tool's copy too: keep the fuller one,
      // and if the token limit cut it short, end it at the last full sentence instead of mid-word
      const inTool = typeof input[opts.textKey] === "string" ? (input[opts.textKey] as string).trim() : "";
      let best = text.length > inTool.length ? text : inTool;
      if (j.stop_reason === "max_tokens" && best && !/[.!?…)"']$/.test(best)) {
        const cut = best.search(/[.!?…](?=[^.!?…]*$)/);
        best = cut > 20 ? best.slice(0, cut + 1) : best;
      }
      if (best) input[opts.textKey] = best;
    }
    // in auto mode the model sometimes writes its answer as plain text and calls the tool only for the mood
    if (opts.textKey && !(typeof input[opts.textKey] === "string" && (input[opts.textKey] as string).trim())) {
      if (!text) throw new Error("Claude returned no answer text");
      input[opts.textKey] = text;
    }
    return input as T;
  }
  if (text && opts.textKey) return { [opts.textKey]: text } as T;
  throw new Error("Claude returned no result");
}
