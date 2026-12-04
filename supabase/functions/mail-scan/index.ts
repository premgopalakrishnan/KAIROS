// Scans a connected mailbox for bank / card / UPI alerts and records them as transactions.
// Manual scans are limited to one every 2 minutes per user (enforced in the database).
// A call with {scheduled:true} scans only mailboxes whose schedule is due.
import { admin, asUser, claudeTool, cors, json, MODEL_FAST, userId, member } from "../_shared/util.ts";
import { accessToken, listMoneyMails, looksLikeMoney, type Mail } from "../_shared/mail.ts";

const CATS = ["Salary", "Other income", "Rent", "EMI", "Insurance", "Bills & Utilities", "Groceries", "Transport", "Fuel", "Health", "Household", "Education", "Food & Dining", "Shopping", "Entertainment", "Subscriptions", "Travel", "Personal care", "Gifts", "Savings & SIP", "Transfers"];

const tool = (cats: string[]) => ({
  name: "transactions",
  description: "One entry per mail that records a completed money movement.",
  input_schema: {
    type: "object",
    properties: { items: { type: "array", items: { type: "object", properties: {
      i: { type: "integer", description: "index of the mail" },
      is_transaction: { type: "boolean", description: "true only for a completed debit or credit from a bank, card or UPI alert (forwarded alerts count). False for offers, OTPs, statement-ready notices, failed or declined payments, and personal or work mail" },
      reason: { type: "string", description: "when is_transaction is false: a few words, e.g. 'offer', 'OTP', 'personal email, not a banking alert', 'payment failed'" },
      merchant: { type: "string", description: "short clean payee or payer name, e.g. Swiggy, BESCOM, Ravi Shetty" },
      amount: { type: "number" }, date: { type: "string", description: "transaction date YYYY-MM-DD as written in the alert (Indian alerts are day first). For forwarded mails use the original alert's date." },
      direction: { type: "string", enum: ["debit", "credit"] },
      channel: { type: "string", enum: ["upi", "card", "netbanking", "nach", "atm", "other"] },
      category: { type: "string", enum: cats, description: "the best matching budget category for a debit; for a credit use Income, Refund or Own transfer" },
      confidence: { type: "number", description: "0-1, how sure the category is" },
    }, required: ["i", "is_transaction"] } } },
    required: ["items"],
  },
});

// Every scan runs with this: money that actually moved, nothing else. Personal mail stays private and is never recorded as money.
const SYSTEM = `You read emails for an Indian household money tracker and decide, one by one, whether each is a real money movement.

is_transaction = true ONLY when the email confirms money that has ALREADY moved:
- bank, credit card, debit card, UPI, wallet or NACH alerts that say debited, credited, spent, paid, received, withdrawn, transferred;
- payment receipts or order/invoice confirmations that state an amount actually charged (Amazon, Swiggy, Uber, utility bill paid, etc.);
- salary, interest, refund or reversal credits that have landed.
The sender does not matter: an alert forwarded by a family member counts if the forwarded text is a real alert.

is_transaction = false for everything else, with a 1-3 word reason:
- "personal email": conversation between people, even if it mentions an amount ("can you send 500", "dinner was 2,000");
- "promo": offers, sales, cashback offers, loan or card offers, newsletters;
- "OTP": one-time passwords and login or security codes;
- "reminder": bills due, payment due, EMI upcoming, anything not yet paid;
- "statement": monthly statements and summaries (they repeat transactions already alerted);
- "failed": declined, failed or cancelled payments that did not go through;
- "account notice": KYC, password, address or card-status messages.

Rules: be literal; take the amount and date exactly as printed, never guess or round; if the amount is unclear, mark it not a transaction with reason "unclear amount". Merchant is the shop, person or company on the other side, cleaned up (e.g. "Swiggy", "Ravi Kumar"). Return only the fields asked.`;

type Item = { i: number; is_transaction: boolean; reason?: string; merchant?: string; amount?: number; date?: string; direction?: "debit" | "credit"; channel?: string; category?: string; confidence?: number };

async function parse(mails: Mail[], cats: string[]): Promise<Item[]> {
  const out: Item[] = [];
  for (let s = 0; s < mails.length; s += 12) {
    const batch = mails.slice(s, s + 12);
    const text = batch.map((m, j) => `#${s + j} | ${m.date.slice(0, 10)} | from ${m.from} | ${m.subject}\n${m.text.slice(0, 700)}`).join("\n---\n");
    const r = await claudeTool<{ items: Item[] }>({
      model: MODEL_FAST, max_tokens: 1800,
      system: SYSTEM,
      messages: [{ role: "user", content: text }], tool: tool(cats),
    });
    out.push(...(r.items ?? []));
  }
  return out;
}

async function scanOne(mailboxId: string, trigger: "manual" | "scheduled" | "initial") {
  const db = admin();
  const { data: mb } = await db.from("mailbox_connections").select("*").eq("id", mailboxId).single();
  if (!mb) throw new Error("Mailbox not found");
  const { data: tok } = await db.from("mailbox_tokens").select("*").eq("connection_id", mailboxId).single();
  if (!tok) throw new Error("Mailbox needs to be connected again");
  const { data: scan } = await db.from("scans").insert({ user_id: mb.user_id, mailbox_id: mb.id, trigger: mb.last_scan_at ? trigger : "initial" }).select("id").single();
  try {
    const { token, refreshed } = await accessToken(mb.provider, tok);
    if (refreshed) await db.from("mailbox_tokens").update({ ...refreshed, updated_at: new Date().toISOString() }).eq("connection_id", mb.id);
    const since = mb.last_scan_at
      ? new Date(new Date(mb.last_scan_at).getTime() - 2 * 864e5).toISOString()
      : new Date(Date.now() - mb.scan_window_months * 30.44 * 864e5).toISOString();
    const all = await listMoneyMails(mb.provider, token, since, mb.last_scan_at ? 60 : 150);
    // anything without an amount and a money word is not a banking email: logged, never sent to the model
    const notMoney = all.filter((m) => !looksLikeMoney(m));
    const mails = all.filter(looksLikeMoney);
    const log = (m: Mail, verdict: string, reason: string | null) => ({ user_id: mb.user_id, mailbox_id: mb.id, ref: m.id, received_at: m.date, sender: m.from.slice(0, 200), subject: m.subject.slice(0, 300), verdict, reason });
    if (notMoney.length) await db.from("mail_items").upsert(notMoney.map((m) => log(m, "not_bank", "no amount or bank words: not a banking email")), { onConflict: "user_id,ref", ignoreDuplicates: true });
    // skip mails already recorded
    const refs = mails.map((m) => m.id);
    const { data: seen } = refs.length ? await db.from("transactions").select("source_ref").eq("user_id", mb.user_id).in("source_ref", refs) : { data: [] };
    const seenSet = new Set((seen ?? []).map((s: { source_ref: string }) => s.source_ref));
    const fresh = mails.filter((m) => !seenSet.has(m.id));
    const [{ data: cats }, { data: merchants }, { data: streams }] = await Promise.all([
      db.from("categories").select("id,name,bucket,user_id,monthly_target").or(`user_id.is.null,user_id.eq.${mb.user_id}`),
      db.from("merchants").select("id,clean_name,aliases,default_category_id").eq("user_id", mb.user_id),
      db.from("income_sources").select("id,kind,label,amount_monthly,match_hint").eq("user_id", mb.user_id),
    ]);
    type Cat = { id: string; name: string; bucket: string; user_id: string | null; monthly_target: number };
    const lines = ((cats ?? []) as Cat[]).filter((c) => c.user_id && ["fixed", "savings", "planned", "living"].includes(c.bucket));
    // the user's own budget categories are what the model picks from; old system names only when there is no budget yet
    const names = lines.length ? [...lines.map((c) => c.name), "Income", "Refund", "Own transfer"] : CATS;
    const items = fresh.length ? await parse(fresh, names) : [];
    const sys = (n: string) => (cats as Cat[] | null)?.find((c) => !c.user_id && c.name === n)?.id ?? null;
    const catId = (n?: string) => {
      if (!n) return null;
      if (n === "Own transfer") return sys("Transfers");
      if (n === "Income" || n === "Refund") return null;
      return lines.find((c) => c.name === n)?.id ?? (cats as Cat[] | null)?.find((c) => c.name === n)?.id ?? null;
    };
    type Stream = { id: string; kind: string; label: string | null; amount_monthly: number; match_hint: string | null };
    const matchStream = (name: string, subject: string, amount: number): Stream | null => {
      const hay = `${name} ${subject}`.toLowerCase();
      const list = (streams ?? []) as Stream[];
      const byHint = list.find((s) => (s.match_hint && hay.includes(s.match_hint.toLowerCase())) || (s.kind === "salary" && /salary|payroll/.test(hay)) || (s.kind === "rent" && /\brent\b/.test(hay)));
      if (byHint) return byHint;
      const near = list.filter((s) => s.amount_monthly > 0 && Math.abs(amount - s.amount_monthly) / s.amount_monthly <= 0.1);
      return near.length === 1 ? near[0] : null;
    };
    const rows = [];
    const logs = [];
    for (const it of items) {
      const m = fresh[it.i];
      if (!m) continue;
      if (!it.is_transaction || !it.amount || it.amount <= 0 || !it.direction) {
        const r = (it.reason ?? "").toLowerCase();
        logs.push(log(m, /offer|promo|cashback|sale/.test(r) ? "promo" : /personal|work|not a bank/.test(r) ? "not_bank" : "skipped", it.reason ?? "not a completed transaction"));
        continue;
      }
      logs.push(log(m, "transaction", `${it.direction} ${it.amount}`));
      const name = (it.merchant ?? "").trim();
      // remembered merchants decide the category (the user's answer beats the model's guess)
      const known = merchants?.find((x: { clean_name: string; aliases: string[] }) => x.clean_name.toLowerCase() === name.toLowerCase() || (x.aliases ?? []).some((a) => a && name.toLowerCase().includes(a.toLowerCase())));
      const stream = it.direction === "credit" && it.category !== "Own transfer" && it.category !== "Refund" ? matchStream(name, m.subject, it.amount) : null;
      const category = stream ? sys(stream.kind === "salary" ? "Salary" : "Other income") : known?.default_category_id ?? catId(it.category);
      const conf = stream ? 0.95 : known ? 0.98 : it.confidence ?? 0.5;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(it.date ?? "") && it.date! <= new Date(Date.now() + 864e5).toISOString().slice(0, 10) ? it.date : m.date.slice(0, 10);
      rows.push({
        user_id: mb.user_id, txn_date: date, amount: Math.round(it.amount * 100) / 100, direction: it.direction,
        merchant_raw: name || m.subject.slice(0, 120), merchant_id: known?.id ?? null, category_id: category, income_source_id: stream?.id ?? null,
        channel: it.channel ?? "other", online: it.channel !== "atm", source: "mail", source_ref: m.id, mailbox_id: mb.id,
        confidence: Math.max(0, Math.min(1, conf)), needs_sort: it.direction === "credit" ? !stream && it.category !== "Own transfer" : !category || conf < 0.7,
      });
    }
    if (logs.length) await db.from("mail_items").upsert(logs, { onConflict: "user_id,ref", ignoreDuplicates: true });
    let added = 0;
    if (rows.length) {
      const { data: ins, error } = await db.from("transactions").upsert(rows, { onConflict: "user_id,source_ref", ignoreDuplicates: true }).select("id,income_source_id,amount,txn_date");
      if (error) throw new Error(error.message);
      added = ins?.length ?? 0;
      // income that landed this month: a budget snapshot, asking to keep or change the split
      const month = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7);
      const totals: Record<string, number> = { fixed: 0, savings: 0, planned: 0, living: 0 };
      for (const c of lines) totals[c.bucket] += Number(c.monthly_target) || 0;
      const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
      for (const t of (ins ?? []) as { income_source_id: string | null; amount: number; txn_date: string }[]) {
        if (!t.income_source_id || !t.txn_date.startsWith(month)) continue;
        const st = (streams as Stream[]).find((x) => x.id === t.income_source_id);
        await db.from("nudges").insert({ user_id: mb.user_id, kind: "income_landed", body: `${st?.label ?? "Income"} of ${inr(t.amount)} arrived. This month's budget: Fixed ${inr(totals.fixed)} · Savings ${inr(totals.savings)} · Planned ${inr(totals.planned)} · Daily living ${inr(totals.living)}. Same split, or change it?`, data: { stream_id: t.income_source_id, amount: t.amount } });
      }
    }
    await db.from("mailbox_connections").update({ last_scan_at: new Date().toISOString(), status: "active" }).eq("id", mb.id);
    await db.from("scans").update({ status: "done", finished_at: new Date().toISOString(), found: all.length, added, skipped: all.length - added }).eq("id", scan!.id);
    return { found: all.length, money: mails.length, not_bank: notMoney.length, added, skipped: all.length - added };
  } catch (e) {
    const msg = (e as Error).message;
    if (/invalid_grant|expired|revoked/i.test(msg)) await db.from("mailbox_connections").update({ status: "expired" }).eq("id", mb.id);
    await db.from("scans").update({ status: "error", finished_at: new Date().toISOString(), error: msg.slice(0, 300) }).eq("id", scan!.id);
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.scheduled) {
      // only mailboxes whose schedule is due; safe to call repeatedly
      const db = admin();
      const { data: due } = await db.from("mailbox_connections").select("id,last_scan_at,user_id").eq("status", "active");
      const uids = [...new Set((due ?? []).map((m: { user_id: string }) => m.user_id))];
      const { data: profs } = uids.length ? await db.from("households").select("id,scan_interval_minutes").in("id", uids) : { data: [] };
      const every = new Map((profs ?? []).map((p: { id: string; scan_interval_minutes: number }) => [p.id, p.scan_interval_minutes]));
      const now = Date.now();
      const list = (due ?? []).filter((m: { last_scan_at: string | null; user_id: string }) => !m.last_scan_at || now - new Date(m.last_scan_at).getTime() >= (every.get(m.user_id) ?? 360) * 60000).slice(0, 5);
      const results = [];
      for (const m of list) { try { results.push(await scanOne(m.id, "scheduled")); } catch (e) { results.push({ error: (e as Error).message }); } }
      return json({ scanned: results.length, results });
    }
    const { uid } = await member(req);
    const { mailbox_id, trigger = "manual" } = body;
    const { data: own } = await asUser(req).from("mailbox_connections").select("id,last_scan_at").eq("id", mailbox_id).maybeSingle();
    if (!own) return json({ error: "Mailbox not found" }, 404);
    const initial = !own.last_scan_at;
    if (trigger === "manual" && !initial) {
      const { data: wait, error } = await asUser(req).rpc("claim_manual_scan");
      if (error) throw new Error(error.message);
      if (wait > 0) return json({ wait, found: 0, added: 0, skipped: 0 });
    }
    void uid; void userId;
    return json(await scanOne(mailbox_id, initial ? "initial" : "manual"));
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
