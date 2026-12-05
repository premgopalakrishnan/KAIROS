// Gmail + Outlook (Microsoft Graph) helpers: OAuth, token refresh, listing money mails.
import { env, open, seal } from "./util.ts";

export const REDIRECT = () => `${env("SUPABASE_URL")}/functions/v1/mail-connect`;

export function authUrl(provider: "gmail" | "outlook", state: string, loginHint?: string) {
  if (provider === "gmail") {
    const p = new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: REDIRECT(), response_type: "code", access_type: "offline", prompt: "consent",
      scope: "openid email https://www.googleapis.com/auth/gmail.readonly", state, include_granted_scopes: "true",
    });
    if (loginHint) p.set("login_hint", loginHint);
    return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  }
  const p = new URLSearchParams({
    client_id: env("MS_CLIENT_ID"), redirect_uri: REDIRECT(), response_type: "code", response_mode: "query",
    scope: "offline_access openid email User.Read Mail.Read", state, prompt: "select_account",
  });
  if (loginHint) p.set("login_hint", loginHint);
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${p}`;
}

async function tokenCall(provider: "gmail" | "outlook", body: Record<string, string>) {
  const url = provider === "gmail" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
  const creds = provider === "gmail"
    ? { client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET") }
    : { client_id: env("MS_CLIENT_ID"), client_secret: env("MS_CLIENT_SECRET") };
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...creds, ...body }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || "token error");
  return j as { access_token: string; refresh_token?: string; expires_in: number; id_token?: string };
}

export async function exchange(provider: "gmail" | "outlook", code: string) {
  const t = await tokenCall(provider, { code, grant_type: "authorization_code", redirect_uri: REDIRECT() });
  let email = "";
  if (provider === "gmail") {
    const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${t.access_token}` } });
    email = (await r.json()).emailAddress;
  } else {
    const r = await fetch("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", { headers: { Authorization: `Bearer ${t.access_token}` } });
    const j = await r.json();
    email = j.mail || j.userPrincipalName;
  }
  if (!t.refresh_token) throw new Error("No long-lived access was granted. Remove Kairos from your account's connected apps and try again.");
  return { email, refresh: await seal(t.refresh_token), access: await seal(t.access_token), expires: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString() };
}

export async function accessToken(provider: "gmail" | "outlook", tok: { refresh_token_enc: string; access_token_enc: string | null; expires_at: string | null }) {
  if (tok.access_token_enc && tok.expires_at && new Date(tok.expires_at) > new Date()) return { token: await open(tok.access_token_enc), refreshed: null };
  const t = await tokenCall(provider, { refresh_token: await open(tok.refresh_token_enc), grant_type: "refresh_token" });
  return {
    token: t.access_token,
    refreshed: { access_token_enc: await seal(t.access_token), expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(), ...(t.refresh_token ? { refresh_token_enc: await seal(t.refresh_token) } : {}) },
  };
}

export interface Mail { id: string; thread: string; date: string; from: string; subject: string; text: string }

// every folder: inbox, sent, spam, bin, archive and every tab, whoever sent it. Only drafts and chats are left out.
const MONEY_Q = `-in:drafts -in:chats`;

function strip(html: string) {
  return html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8377;|&#x20b9;/gi, "₹").replace(/\s+/g, " ").trim();
}
function b64url(s: string) {
  try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return ""; }
}
type Part = { mimeType: string; body?: { data?: string }; parts?: Part[] };
function gmailText(p: Part): string {
  if (p.mimeType === "text/plain" && p.body?.data) return b64url(p.body.data);
  if (p.parts) { for (const x of p.parts) { const t = gmailText(x); if (t) return t; } }
  if (p.mimeType === "text/html" && p.body?.data) return strip(b64url(p.body.data));
  return "";
}

/** Lists the mails since `sinceIso`. `known` holds the ids already judged: their bodies are not downloaded again. `listed` is how many the mailbox returned in all. */
export async function listMoneyMails(provider: "gmail" | "outlook", token: string, sinceIso: string, max = 60, known: Set<string> = new Set()): Promise<{ mails: Mail[]; listed: number }> {
  const H = { Authorization: `Bearer ${token}` };
  const out: Mail[] = [];
  let listed = 0;
  if (provider === "gmail") {
    const after = Math.floor(new Date(sinceIso).getTime() / 1000);
    let page = "";
    const ids: string[] = [];
    do {
      const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=100&includeSpamTrash=true&q=${encodeURIComponent(`${MONEY_Q} after:${after}`)}${page ? `&pageToken=${page}` : ""}`, { headers: H });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message ?? "Gmail error");
      (j.messages ?? []).forEach((m: { id: string }) => ids.push(m.id));
      page = j.nextPageToken ?? "";
    } while (page && ids.length < max);
    listed = Math.min(ids.length, max);
    for (const id of ids.slice(0, max)) {
      if (known.has("gm:" + id)) continue; // read and judged in an earlier scan
      const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, { headers: H });
      if (!r.ok) continue;
      const m = await r.json();
      const hdr = (n: string) => m.payload?.headers?.find((h: { name: string }) => h.name.toLowerCase() === n)?.value ?? "";
      out.push({ id: "gm:" + id, thread: "gm:" + (m.threadId ?? id), date: new Date(Number(m.internalDate)).toISOString(), from: hdr("from"), subject: hdr("subject"), text: (gmailText(m.payload) || m.snippet || "").slice(0, 6000) });
    }
  } else {
    let url = `https://graph.microsoft.com/v1.0/me/messages?$top=50&$select=id,conversationId,receivedDateTime,from,subject,body&$filter=receivedDateTime ge ${new Date(sinceIso).toISOString()}&$orderby=receivedDateTime desc`;
    while (url && out.length < max * 3) {
      const r = await fetch(url, { headers: { ...H, Prefer: 'outlook.body-content-type="text"' } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message ?? "Outlook error");
      for (const m of j.value ?? []) { listed++; if (known.has("ol:" + m.id)) continue; out.push({ id: "ol:" + m.id, thread: "ol:" + (m.conversationId ?? m.id), date: m.receivedDateTime, from: m.from?.emailAddress?.address ?? "", subject: m.subject ?? "", text: strip(m.body?.content ?? "").slice(0, 6000) }); }
      url = j["@odata.nextLink"] ?? "";
    }
  }
  return { mails: out.slice(0, max), listed: Math.max(listed, out.length) };
}

const MONEY = /(₹|\brs\.?|\binr)\s?[\d,]+(\.\d+)?/i;

/**
 * The part of a mail worth reading. Forwarded alerts arrive with the forwarder's signature and long tracking links on top,
 * which used to push the bank's own words out of view: links are dropped, anything above a "Forwarded message" line is
 * dropped, and if the amount still sits far down, the text around it is kept.
 */
export function digest(raw: string, max = 1400) {
  let t = raw.replace(/<https?:\/\/[^>\s]+>/g, " ").replace(/https?:\/\/\S{40,}/g, " ").replace(/\*+/g, "").replace(/\s+/g, " ").trim();
  const f = t.search(/-{3,}\s*Forwarded message\s*-{3,}|Begin forwarded message:|-{3,}\s*Original Message\s*-{3,}/i);
  if (f > 0) t = t.slice(f);
  if (t.length <= max) return t;
  const at = t.search(MONEY);
  if (at > max - 400) return t.slice(0, 300) + " … " + t.slice(at - 300, at - 300 + (max - 300));
  return t.slice(0, max);
}

/** Does the text look like a money alert? An amount and a debit/credit word, anywhere in the subject or body. */
export function looksLikeMoney(m: Mail) {
  const money = /(₹|\brs\.?|\binr|\$|usd|€|£)\s?[\d,]+(\.\d+)?|\b\d[\d,]*\s?(lakh|lakhs|crore|k)\b/i;
  const verb = /debited|credited|spent|paid|payment|transaction|upi|withdrawn|purchase|received|txn|invoice|due|order|bill|amount|refund|send|transfer/i;
  // money talk without a printed amount still counts: a gift card, a salary mail, an invoice, a request for money or bank details
  const talk = /gift ?card|voucher|redeem|salary|payroll|invoice|refund|reimburse|payment request|send (me )?money|bank details|account number|ifsc|wire transfer|lottery|prize money|you have won|kyc/i;
  const t = m.subject + " " + m.text;
  return (money.test(t) && verb.test(t)) || talk.test(t);
}
