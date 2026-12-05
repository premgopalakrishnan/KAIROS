// Scans a connected mailbox for bank / card / UPI alerts and records them as transactions.
// Manual scans are limited to one every 2 minutes per user (enforced in the database).
// A call with {scheduled:true} scans only mailboxes whose schedule is due.
import { admin, asUser, claudeTool, cors, json, MODEL_FAST, userId, member, useHouseholdKey } from "../_shared/util.ts";
import { accessToken, digest, listMoneyMails, looksLikeMoney, type Mail } from "../_shared/mail.ts";

const CATS = ["Salary", "Other income", "Rent", "EMI", "Insurance", "Bills & Utilities", "Groceries", "Transport", "Fuel", "Health", "Household", "Education", "Food & Dining", "Shopping", "Entertainment", "Subscriptions", "Travel", "Personal care", "Gifts", "Savings & SIP", "Transfers"];

const tool = (cats: string[]) => ({
  name: "mails",
  description: "One entry per mail: what kind of money mail it is and the details. A mail that carries two or more different transactions gets one entry for each, with the same i.",
  input_schema: {
    type: "object",
    properties: { items: { type: "array", items: { type: "object", properties: {
      i: { type: "integer", description: "index of the mail" },
      kind: { type: "string", enum: ["bank_alert", "order_receipt", "invoice_due", "not_money", "unsure"] },
      reason: { type: "string", description: "for not_money: 1-4 words why (e.g. 'promo', 'OTP', 'statement', 'no money')" },
      flag: { type: "string", enum: ["gift_card", "salary", "payment_claim", "money_request", "invoice_sent", "refund", "suspicious", "other"], description: "for unsure: what kind of money mention it is" },
      question: { type: "string", description: "for unsure: one short, plain question to ask the person, e.g. 'It's a ₹2,000 Google Play gift card. Are you using it? Should I record it as income?'" },
      merchant: { type: "string", description: "shop, person or company on the other side, cleaned up" },
      amount: { type: "number", description: "the money that actually moved; for a part payment, only the part paid" },
      total: { type: "number", description: "for a part payment only: the whole sum it is part of (e.g. 200000 for '30,000 of the 2 lakhs'); else leave out" },
      date: { type: "string", description: "YYYY-MM-DD the money moved, as printed in the alert itself (alerts are day-first), never the day it was forwarded. For invoice_due: the due date if printed, else empty" },
      ref: { type: "string", description: "the bank's own reference number for this transaction exactly as printed (UPI transaction reference no., txn id, RRN, cheque no.); empty if none is printed" },
      direction: { type: "string", enum: ["debit", "credit"] },
      channel: { type: "string", enum: ["upi", "card", "netbanking", "nach", "atm", "other"] },
      category: { type: "string", enum: cats, description: "best matching budget category for a debit; for a credit use Income, Refund or Own transfer" },
      confidence: { type: "number", description: "0-1, how sure the category is" },
    }, required: ["i", "kind"] } } },
    required: ["items"],
  },
});

// Every scan runs with this: money that actually moved, nothing else. Personal mail stays private and is never recorded as money.
const SYSTEM = `You read emails for an Indian household money tracker. Sort each mail into one kind and pull out the details. Never drop money silently: when in doubt, ask.

bank_alert: a real alert from a bank, card issuer, UPI app, wallet or NACH saying money was debited, credited, spent, paid, received, withdrawn or transferred. Forwarded alerts count, whoever forwarded them, as long as the forwarded text is the bank's own wording (account/card mask like XX1234, reference numbers, bank sign-off). Salary, interest and refund credits are bank alerts too.

order_receipt: an order, booking or payment confirmation from a shop or service (Amazon, Flipkart, Swiggy, Uber, MakeMyTrip, a utility paid online) that states an amount actually charged. Kairos links it to the matching card/UPI debit so it is never counted twice.

invoice_due: an invoice or bill someone sent that is still to be paid (auditor, school fees, electricity bill due, rent invoice). Give the amount and the due date if printed. It becomes an upcoming cost, not a spend.

unsure: any other mail that talks about this household's money but is not a bank's own alert or a shop's receipt. Kairos never records these by itself; it asks the person, and they stay in Clarify until the person confirms with proof (a bank alert, a statement or a bank reference number). Set flag and write one short, plain question:
- gift_card: a gift card or voucher received ("It's a ₹2,000 Google Play gift card. Are you using it? Should I record it as income?");
- salary: a salary or payroll mail that is not the bank's own credit alert, including a hand-typed one ("This says your December salary of ₹1,50,000 was credited. Should I record it as income?");
- payment_claim: someone saying money was paid, sent, credited or received, in their own words ("Ravi says he sent you ₹5,000. Did it reach your account?");
- money_request: someone asking for money or for bank details ("Asha is asking you to send ₹3,000. Did you pay it?");
- invoice_sent: an invoice or bill this household sent to someone else, money they expect to receive ("You invoiced Acme ₹40,000. Should I expect it as income?");
- refund: a refund promised but not yet shown by the bank;
- suspicious: it looks like a scam or phishing: prizes, lottery, urgent KYC, asks for OTP, PIN or card details, odd links, sender name not matching the address. Say so plainly in the question ("This looks like a scam: it asks for your card details. Did you share anything?");
- other: anything else about money.
Give amount, direction (credit for money coming in, debit for money going out) and merchant (the person or company) when the mail says them.
Part payments: when the mail says only part of a larger sum was paid ("I've sent 30,000 of the 2 lakhs", "first instalment of ₹50,000 towards ₹3,00,000"), amount is the part actually paid, total is the whole sum, and the question says both, plainly: "Piyush says he paid ₹30,000 of the ₹2,00,000. Did ₹30,000 reach your account? ₹1,70,000 would still be due." Never record the whole sum as paid.

not_money, with a 1-4 word reason, only for mails with nothing to ask:
- "promo": offers, cashback offers, loan or card offers, newsletters;
- "OTP": one-time passwords and security codes;
- "statement": monthly statements and summaries (their entries already came as alerts);
- "failed": declined, failed or cancelled payments;
- "account notice": password, address, card status (an urgent KYC demand with a link is suspicious instead);
- "no money": the mail is not about money at all.

A bank's own alert that money was debited to a person by UPI is a bank_alert, not unsure: the money moved, and Kairos asks what it was for separately.

Threads and repeats: a bank sometimes sends a second mail about the same payment, and a reply or forward may carry an earlier alert quoted underneath. Give each distinct transaction once per mail: same reference number, or the same amount, payee and date repeated, is ONE transaction; a different reference number or a different amount is a DIFFERENT transaction and gets its own entry with the same i. Always return the reference number in ref when one is printed: Kairos uses it to tell a repeat from a second payment.

Dates: the date is the day the money moved, as printed in the alert. A forwarded alert keeps the original alert's date (or the date in the forwarded header's "Date:" line if the alert prints none), never the day it was forwarded. Only a mail that is not a forward and prints no date of its own uses the date it was received.

Rules: be literal; take amounts and dates exactly as printed, never guess or round. Merchant cleaned up ("Swiggy", "Ravi Kumar"). Payment-gateway descriptors hide the real shop: read through them when the shop is plain ("RAZPBLINKCOMMERCE" or "RAZP*BLINKIT" is Blinkit, "PAYU*SWIGGY" is Swiggy); if it is not plain, keep the descriptor as printed. Return only the fields asked.`;

type Item = { i: number; kind: "bank_alert" | "order_receipt" | "invoice_due" | "not_money" | "unsure"; flag?: string; question?: string; reason?: string; merchant?: string; amount?: number; total?: number; date?: string; ref?: string; direction?: "debit" | "credit"; channel?: string; category?: string; confidence?: number };

async function parse(mails: Mail[], cats: string[]): Promise<Item[]> {
  const out: Item[] = [];
  for (let s = 0; s < mails.length; s += 12) {
    const batch = mails.slice(s, s + 12);
    const text = batch.map((m, j) => `#${s + j} | ${m.date.slice(0, 10)} | from ${m.from} | ${m.subject}\n${digest(m.text)}`).join("\n---\n");
    const r = await claudeTool<{ items: Item[] }>({ feature: "Mail scan",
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
  await useHouseholdKey();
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
    // mails already judged in an earlier scan are not downloaded or read again: one cheap lookup instead of a fetch per mail
    const { data: done } = await db.from("mail_items").select("ref").eq("user_id", mb.user_id).gte("received_at", since);
    const judgedRefs = new Set((done ?? []).map((d: { ref: string }) => d.ref));
    const { mails: all, listed } = await listMoneyMails(mb.provider, token, since, mb.last_scan_at ? 60 : 150, judgedRefs);
    // anything without an amount and a money word is not a banking email: logged, never sent to the model
    const notMoney = all.filter((m) => !looksLikeMoney(m));
    const mails = all.filter(looksLikeMoney);
    const log = (m: Mail, verdict: string, reason: string | null) => ({ user_id: mb.user_id, mailbox_id: mb.id, ref: m.id, received_at: m.date, sender: m.from.slice(0, 200), subject: m.subject.slice(0, 300), verdict, reason });
    if (notMoney.length) await db.from("mail_items").upsert(notMoney.map((m) => log(m, "not_bank", "no amount or bank words: not a banking email")), { onConflict: "user_id,ref", ignoreDuplicates: true });
    // skip mails already recorded
    const refs = mails.map((m) => m.id);
    const { data: seen } = refs.length ? await db.from("transactions").select("source_ref").eq("user_id", mb.user_id).in("source_ref", refs) : { data: [] };
    const { data: judged } = refs.length ? await db.from("mail_items").select("ref").eq("user_id", mb.user_id).in("ref", refs) : { data: [] };
    const seenSet = new Set([...(seen ?? []).map((s: { source_ref: string }) => s.source_ref), ...(judged ?? []).map((s: { ref: string }) => s.ref)]);
    const fresh = mails.filter((m) => !seenSet.has(m.id));
    if (!fresh.length) {
      // nothing new to read: no model call, no further lookups
      await db.from("mailbox_connections").update({ last_scan_at: new Date().toISOString(), status: "active" }).eq("id", mb.id);
      await db.from("scans").update({ status: "done", finished_at: new Date().toISOString(), found: listed, added: 0, skipped: listed }).eq("id", scan!.id);
      return { found: listed, fresh: all.length, money: mails.length, not_bank: notMoney.length, added: 0, skipped: listed };
    }
    const [{ data: cats }, { data: merchants }, { data: streams }] = await Promise.all([
      db.from("categories").select("id,name,bucket,user_id,monthly_target").or(`user_id.is.null,user_id.eq.${mb.user_id}`),
      db.from("merchants").select("id,clean_name,aliases,default_category_id").eq("user_id", mb.user_id),
      db.from("income_sources").select("id,kind,label,amount_monthly,match_hint").eq("user_id", mb.user_id),
    ]);
    type Cat = { id: string; name: string; bucket: string; user_id: string | null; monthly_target: number };
    const lines = ((cats ?? []) as Cat[]).filter((c) => c.user_id && ["fixed", "savings", "planned", "living"].includes(c.bucket));
    // the user's own budget categories are what the model picks from; old system names only when there is no budget yet
    const names = lines.length ? [...lines.map((c) => c.name), "Income", "Refund", "Own transfer"] : CATS;
    const items = await parse(fresh, names);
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
    const rows: Record<string, unknown>[] = [];
    const logs = [];
    const dues: Record<string, unknown>[] = [];
    // recent debits, to link an order email and its card/UPI alert as one spend
    const { data: recent } = await db.from("transactions").select("id,amount,txn_date,origin,merchant_raw,channel").eq("user_id", mb.user_id).eq("direction", "debit").neq("channel", "cash").gte("txn_date", new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10));
    type Recent = { id: string; amount: number; txn_date: string; origin: string | null; merchant_raw: string; row?: Record<string, unknown> };
    const pool = (recent ?? []) as Recent[];
    const near = (amt: number, d: string, origin: "bank" | "order") => pool.find((t) => Math.abs(Number(t.amount) - amt) <= 1 && Math.abs(new Date(t.txn_date).getTime() - new Date(d).getTime()) <= 3 * 864e5 && (origin === "bank" ? t.origin === "order" || t.origin === "manual" : t.origin !== "order"));
    const cleanDate = (d: string | undefined, m: Mail) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && d! <= new Date(Date.now() + 864e5).toISOString().slice(0, 10) ? d! : m.date.slice(0, 10);
    // has this payment been recorded already? Bank alerts of the last 40 days, plus the rows waiting to be saved in this scan.
    // same reference number, or same thread with the same amount: the same payment (not recorded twice);
    // different reference numbers or a different amount: a different payment (recorded separately);
    // same amount, day and payee but nothing to prove it either way: recorded, and flagged for the person to decide.
    const { data: bankRecent } = await db.from("transactions").select("id,amount,txn_date,direction,bank_ref,thread_ref,merchant_raw,source_ref").eq("user_id", mb.user_id).eq("source", "mail").eq("is_demo", false).gte("txn_date", new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10));
    type Bank = { id: string | null; amount: number; txn_date: string; direction: string; bank_ref: string | null; thread_ref: string | null; merchant_raw: string | null; source_ref: string | null };
    const bankPool = (bankRecent ?? []) as Bank[];
    const norm = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const sameName = (a: string | null | undefined, b: string | null | undefined) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || (x.length > 4 && y.includes(x)) || (y.length > 4 && x.includes(y))); };
    const dayGap = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 864e5;
    const repeatOf = (amt: number, d: string, dir: string, ref: string | null, thread: string, name: string): { kind: "same" | "similar"; row: Bank; why: string } | null => {
      if (ref) { const r = bankPool.find((t) => t.bank_ref === ref && Math.abs(Number(t.amount) - amt) <= 1); if (r) return { kind: "same", row: r, why: "same bank reference number" }; }
      const close = bankPool.filter((t) => t.direction === dir && Math.abs(Number(t.amount) - amt) <= 1 && !(ref && t.bank_ref && t.bank_ref !== ref));
      const inThread = close.find((t) => t.thread_ref === thread && dayGap(t.txn_date, d) <= 3);
      if (inThread) return { kind: "same", row: inThread, why: "same email thread, same amount" };
      const alike = close.find((t) => dayGap(t.txn_date, d) <= 1 && sameName(t.merchant_raw, name));
      return alike ? { kind: "similar", row: alike, why: "same amount, day and payee" } : null;
    };
    const perMail = new Map<number, number>();
    const flagged: { mine: string; other: string }[] = [];
    for (const it of items) {
      const m = fresh[it.i];
      if (!m) continue;
      if (it.kind === "unsure") {
        logs.push({ ...log(m, "ask", it.flag ?? "other"), question: it.question ?? "Is this real money? Should I record it?", amount: it.amount ?? null, total_amount: it.total && it.amount && it.total > it.amount ? it.total : null, direction: it.direction ?? null, merchant: it.merchant ?? null, txn_date: /^\d{4}-\d{2}-\d{2}$/.test(it.date ?? "") ? it.date : m.date.slice(0, 10) });
        continue;
      }
      if (it.kind === "invoice_due") {
        if (it.amount && it.amount > 0) {
          dues.push({ user_id: mb.user_id, title: (it.merchant ?? m.subject).slice(0, 120), amount: it.amount, due_date: /^\d{4}-\d{2}-\d{2}$/.test(it.date ?? "") ? it.date : null, source_ref: m.id });
          logs.push(log(m, "invoice", `upcoming ₹${it.amount}`));
        } else logs.push({ ...log(m, "ask", "invoice without a clear amount"), question: "This looks like an invoice. How much is due, and when?", merchant: it.merchant ?? null });
        continue;
      }
      if (it.kind === "not_money" || !it.amount || it.amount <= 0 || !it.direction) {
        const r = (it.reason ?? "").toLowerCase();
        // a mail that talks about money but carries no amount we can use still goes to the person, never dropped
        if (it.kind === "not_money" && /personal|hand-typed|salary|gift|invoice|refund/.test(r)) { logs.push({ ...log(m, "ask", "other"), question: "This mail talks about money. Is it real, and should I record it?" }); continue; }
        logs.push(log(m, /offer|promo|cashback|sale/.test(r) ? "promo" : /no money|not a bank|account/.test(r) ? "not_bank" : "skipped", it.reason ?? "not a completed transaction"));
        continue;
      }
      const date = cleanDate(it.date, m);
      const name = (it.merchant ?? "").trim();
      // an order email and its bank alert are the same spend: keep one row, richer name from the shop
      if (it.direction === "debit") {
        const twin = near(it.amount, date, it.kind === "bank_alert" ? "bank" : "order");
        if (twin?.row) {
          // both arrived in this same scan: fold into the row waiting to be saved
          if (it.kind === "order_receipt") Object.assign(twin.row, { merchant_raw: name || twin.merchant_raw, online: true });
          else Object.assign(twin.row, { origin: "bank", channel: it.channel ?? "card" });
          logs.push(log(m, "linked", "same spend as another mail in this scan"));
          continue;
        }
        if (twin) {
          if (it.kind === "order_receipt") await db.from("transactions").update({ merchant_raw: name || twin.merchant_raw, online: true }).eq("id", twin.id);
          else await db.from("transactions").update({ origin: "bank", channel: it.channel ?? "card", source_ref: m.id }).eq("id", twin.id);
          logs.push(log(m, "linked", `same spend as an earlier ${it.kind === "bank_alert" ? (twin.origin === "manual" ? "quick add" : "order email") : "bank alert"}`));
          continue;
        }
      }
      // a repeat of a payment already recorded from another alert is linked, not counted again
      const ref = (it.ref ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 40) || null;
      const nth = perMail.get(it.i) ?? 0;
      perMail.set(it.i, nth + 1);
      const sourceRef = nth ? `${m.id}#${nth + 1}` : m.id;
      const rep = it.kind === "bank_alert" ? repeatOf(it.amount, date, it.direction, ref, m.thread, name) : null;
      if (rep?.kind === "same") {
        if (!nth) logs.push(log(m, "linked", `same payment as an earlier alert (${rep.why})`));
        continue;
      }
      if (!nth) logs.push(log(m, "transaction", `${it.direction} ${it.amount}${rep ? " · looks like an earlier one, asked in Clarify" : ""}`));
      // remembered merchants decide the category (the user's answer beats the model's guess)
      const known = merchants?.find((x: { clean_name: string; aliases: string[] }) => x.clean_name.toLowerCase() === name.toLowerCase() || (x.aliases ?? []).some((a) => a && name.toLowerCase().includes(a.toLowerCase())));
      const stream = it.direction === "credit" && it.category !== "Own transfer" && it.category !== "Refund" ? matchStream(name, m.subject, it.amount) : null;
      const category = stream ? sys(stream.kind === "salary" ? "Salary" : "Other income") : known?.default_category_id ?? catId(it.category);
      const conf = stream ? 0.95 : known ? 0.98 : it.confidence ?? 0.5;
      const row = {
        user_id: mb.user_id, txn_date: date, amount: Math.round(it.amount * 100) / 100, direction: it.direction,
        merchant_raw: name || m.subject.slice(0, 120), merchant_id: known?.id ?? null, category_id: category, income_source_id: stream?.id ?? null,
        channel: it.channel ?? "other", online: it.kind === "order_receipt" || it.channel !== "atm", source: "mail", source_ref: sourceRef, mailbox_id: mb.id,
        origin: it.kind === "order_receipt" ? "order" : "bank", bank_ref: ref, thread_ref: m.thread, dup_of: rep?.row.id ?? null,
        confidence: Math.max(0, Math.min(1, conf)), needs_sort: it.direction === "credit" ? !stream && it.category !== "Own transfer" : !category || conf < 0.7,
      };
      if (rep && !rep.row.id && rep.row.source_ref) flagged.push({ mine: sourceRef, other: rep.row.source_ref });
      if (it.kind === "bank_alert") bankPool.push({ id: null, amount: row.amount, txn_date: date, direction: it.direction, bank_ref: ref, thread_ref: m.thread, merchant_raw: row.merchant_raw, source_ref: sourceRef });
      rows.push(row);
      if (it.direction === "debit") pool.push({ id: "", amount: it.amount, txn_date: date, origin: row.origin, merchant_raw: name, row });
      // a bill that was waiting is now paid
      if (it.direction === "debit") await db.from("upcoming").update({ status: "paid" }).eq("user_id", mb.user_id).eq("status", "open").eq("direction", "out").gte("amount", it.amount - 1).lte("amount", it.amount + 1);
    }
    if (dues.length) await db.from("upcoming").upsert(dues, { onConflict: "user_id,source_ref", ignoreDuplicates: true });
    if (logs.length) await db.from("mail_items").upsert(logs, { onConflict: "user_id,ref", ignoreDuplicates: true });
    let added = 0;
    if (rows.length) {
      const { data: ins, error } = await db.from("transactions").upsert(rows, { onConflict: "user_id,source_ref", ignoreDuplicates: true }).select("id,income_source_id,amount,txn_date");
      if (error) throw new Error(error.message);
      added = ins?.length ?? 0;
      // two look-alikes that arrived in this same scan: now that both are saved, point the later one at the earlier one
      for (const f of flagged) {
        const { data: o } = await db.from("transactions").select("id").eq("user_id", mb.user_id).eq("source_ref", f.other).maybeSingle();
        if (o?.id) await db.from("transactions").update({ dup_of: o.id }).eq("user_id", mb.user_id).eq("source_ref", f.mine);
      }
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
    // new bank alerts are proof: re-check every clarification waiting for one
    try { await db.rpc("kairos_match_proofs"); } catch (e) { console.error("proof check failed", (e as Error).message); }
    await db.from("mailbox_connections").update({ last_scan_at: new Date().toISOString(), status: "active" }).eq("id", mb.id);
    await db.from("scans").update({ status: "done", finished_at: new Date().toISOString(), found: listed, added, skipped: listed - added }).eq("id", scan!.id);
    return { found: listed, fresh: all.length, money: mails.length, not_bank: notMoney.length, added, skipped: listed - added };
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
    if (body.test) {
      // a quick check of the connection: can Kairos get a key, and can it read one mail? Nothing is read or stored.
      const { data: own } = await asUser(req).from("mailbox_connections").select("id").eq("id", mailbox_id).maybeSingle();
      if (!own) return json({ error: "Mailbox not found" }, 404);
      const db = admin();
      const { data: mb } = await db.from("mailbox_connections").select("id,provider,status").eq("id", mailbox_id).single();
      const { data: tok } = await db.from("mailbox_tokens").select("*").eq("connection_id", mailbox_id).maybeSingle();
      if (!tok) return json({ ok: false, stage: "connect", error: "Not connected. Connect the mailbox again." });
      let token: string;
      try {
        const t = await accessToken(mb!.provider, tok);
        token = t.token;
        if (t.refreshed) await db.from("mailbox_tokens").update({ ...t.refreshed, updated_at: new Date().toISOString() }).eq("connection_id", mailbox_id);
      } catch (e) {
        const msg = (e as Error).message;
        if (/invalid_grant|expired|revoked/i.test(msg)) await db.from("mailbox_connections").update({ status: "expired" }).eq("id", mailbox_id);
        return json({ ok: false, stage: "connect", error: "Access was withdrawn or expired. Connect the mailbox again." });
      }
      const url = mb!.provider === "gmail" ? "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1&includeSpamTrash=true" : "https://graph.microsoft.com/v1.0/me/messages?$top=1&$select=id";
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return json({ ok: false, stage: "read", error: `Connected, but the mailbox refused to be read (${r.status}).` });
      if (mb!.status !== "active") await db.from("mailbox_connections").update({ status: "active" }).eq("id", mailbox_id);
      return json({ ok: true, stage: "read" });
    }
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
