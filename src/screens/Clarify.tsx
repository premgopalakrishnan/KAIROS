"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import { BUCKET_LABEL, inr, timeLabel } from "@/engine/budget";
import type { Transaction } from "@/engine/types";
import { cleanName, useKairos, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { fmtDate } from "@/lib/fmt";
import { Money, soft } from "@/ui/kit";

export default function Clarify({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { refresh, patch } = useStore();
  const queue = k.clarify;
  const sys = (name: string) => k.system.find((c) => c.name === name)?.id ?? null;

  const drop = (t: Transaction, change: Partial<Transaction>) =>
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, ...change, needs_sort: false } : x)) }));

  const asSpend = async (t: Transaction, lineId: string, name: string) => {
    drop(t, { category_id: lineId });
    const payee = cleanName(t.merchant_raw);
    const { data: mm } = await sb().from("merchants").upsert({ clean_name: payee, default_category_id: lineId, aliases: [t.merchant_raw ?? payee] }, { onConflict: "user_id,clean_name" }).select("id").single();
    const same = queue.filter((x) => x.merchant_raw === t.merchant_raw && x.direction === "debit").map((x) => x.id);
    await sb().from("transactions").update({ category_id: lineId, needs_sort: false, merchant_id: mm?.id ?? null }).in("id", same.length ? same : [t.id]);
    toast(`${payee} → ${name}. Remembered.${same.length > 1 ? ` ${same.length - 1} more cleared.` : ""}`);
    refresh(["transactions", "merchants"]);
  };
  const asTransfer = async (t: Transaction) => {
    drop(t, { category_id: sys("Transfers") });
    await sb().from("transactions").update({ category_id: sys("Transfers"), needs_sort: false }).eq("id", t.id);
    toast("Marked as your own transfer. Not counted as spend or income.");
    refresh(["transactions"]);
  };
  const asIncome = async (t: Transaction, streamId: string, label: string) => {
    drop(t, { income_source_id: streamId, category_id: sys("Other income") });
    await sb().from("transactions").update({ income_source_id: streamId, category_id: sys("Other income"), needs_sort: false }).eq("id", t.id);
    toast(`Counted as ${label} income for this month.`);
    refresh(["transactions"]);
  };
  const newStream = async (t: Transaction) => {
    const label = prompt("Name this income stream", "Freelance");
    if (!label) return;
    const { data: s, error } = await sb().from("income_sources").insert({ kind: "other", label, amount_monthly: t.amount, payday: Number(t.txn_date.slice(8, 10)), varies: true, sort: k.streams.length, match_hint: cleanName(t.merchant_raw) }).select("id").single();
    if (error || !s) return toast(error?.message ?? "Couldn't add the stream");
    await asIncome(t, s.id, label);
    refresh(["incomes"]);
  };
  const asRefund = async (t: Transaction) => {
    drop(t, { category_id: sys("Other income") });
    await sb().from("transactions").update({ category_id: sys("Other income"), needs_sort: false, note: "refund" }).eq("id", t.id);
    toast("Marked as a refund. Not counted as income.");
    refresh(["transactions"]);
  };

  const [list, setList] = useState<"questions" | "money" | "mailask" | "bills" | "payees" | "mail">("questions");
  const [q, setQ] = useState("");
  const match = (t: Transaction) => !q || `${t.merchant_raw} ${t.amount} ${t.txn_date} ${fmtDate(t.txn_date)}`.toLowerCase().includes(q.toLowerCase());
  const debits = queue.filter((t) => t.direction === "debit").filter(match);
  const credits = queue.filter((t) => t.direction === "credit").filter(match);
  const { data } = useStore();
  const payees = (data!.merchants ?? []).filter((m) => m.default_category_id && (!q || m.clean_name.toLowerCase().includes(q.toLowerCase())));
  const qm = (m: { subject: string | null; sender: string | null; merchant?: string | null }) => !q || `${m.subject} ${m.sender} ${m.merchant ?? ""}`.toLowerCase().includes(q.toLowerCase());
  const asks = (data!.mailItems ?? []).filter((m) => m.verdict === "ask" && qm(m));
  const bills = (data!.upcoming ?? []).filter((u) => u.status === "open" && (!q || u.title.toLowerCase().includes(q.toLowerCase())));
  const mail = (data!.mailItems ?? []).filter((m) => !["transaction", "ask", "resolved", "linked", "invoice"].includes(m.verdict) && (!q || `${m.subject} ${m.sender}`.toLowerCase().includes(q.toLowerCase())));
  const lists = [
    { v: "questions" as const, t: "Questions for you", sub: "money out, purpose unknown", n: debits.length, hot: true },
    { v: "money" as const, t: "Money to explain", sub: "money in, source unknown", n: credits.length, hot: true },
    { v: "mailask" as const, t: "Emails to check", sub: "Kairos wasn't sure, so it asks", n: asks.length, hot: true },
    { v: "bills" as const, t: "Bills on the way", sub: "invoices found in the mailbox", n: bills.length },
    { v: "payees" as const, t: "Remembered payees", sub: "answered once, applied always", n: payees.length },
    { v: "mail" as const, t: "Not money emails", sub: "seen in the mailbox, not counted", n: mail.length },
  ];
  return (
    <div className="space-y-4">
      <section className="card p-4 md:p-5">
        <h1 className="text-[22px] md:text-[26px] font-extrabold tracking-tight">Clarify</h1>
        <p className="text-[13px] text-muted">Everything Kairos needs from you, and the record of what has been settled. Answer once: the payee is remembered for good.</p>
        <input className="input mt-3 md:max-w-[560px]" placeholder="Search Clarify: a name, amount or date (e.g. Ravi, 1200, 3 Dec)" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grid gap-2.5 grid-cols-2 lg:grid-cols-3 mt-4">
          {lists.map((l) => (
            <button key={l.v} onClick={() => soft(() => setList(l.v))} className={`text-left rounded-2xl p-3.5 border transition-all ${list === l.v ? "shadow-md" : "hover:-translate-y-0.5"}`}
              style={{ background: list === l.v ? "linear-gradient(160deg, #F4E3EE, #fff)" : "var(--glass-2)", borderColor: list === l.v ? "color-mix(in oklab, var(--accent) 35%, transparent)" : "var(--glass-brd)" }}>
              <div className="flex items-start justify-between gap-2"><span className="font-extrabold text-[15px] leading-tight">{l.t}</span><span className={`pill ${l.n && l.hot ? "" : "p-mute"}`} style={l.n && l.hot ? { background: "var(--plum)", color: "#fff" } : undefined}>{l.n}</span></div>
              <div className="text-[12px] text-muted mt-1">{l.sub}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">{lists.find((l) => l.v === list)!.t}</h2>
        <p className="text-[12.5px] text-muted mb-1">{list === "questions" ? "Pick what each payment was. Kairos files it and every future payment to the same payee." : list === "money" ? "Is it income, a refund, or your own money moving between accounts?" : list === "mailask" ? "Kairos read these but could not be sure they were real payments. Record the genuine ones; ignore the rest." : list === "bills" ? "Invoices and bills from the mailbox. They count as costs still to come in Plan, and close themselves when the payment lands." : list === "payees" ? "Change a payee's category and every future payment follows." : "Emails the scan read but did not count: offers, OTPs, statements and anything that is not a bank alert."}</p>
        <div className="divide-y divide-[color:var(--glass-edge)]">
          {list === "questions" && debits.map((t) => <AskRow key={t.id} t={t} k={k} onSpend={asSpend} onTransfer={asTransfer} />)}
          {list === "money" && credits.map((t) => <MoneyRow key={t.id} t={t} k={k} onIncome={asIncome} onNew={newStream} onRefund={asRefund} onTransfer={asTransfer} />)}
          {list === "mailask" && asks.map((m) => <MailAskRow key={m.id} m={m} toast={toast} />)}
          {list === "bills" && bills.map((u) => (
            <div key={u.id} className="py-3 flex items-center gap-3">
              <div className="min-w-0 flex-1"><div className="font-semibold text-[14px] truncate">{u.title}</div><div className="text-[12px] text-muted">{u.due_date ? `due ${fmtDate(u.due_date)}` : "no due date in the mail"} · marked paid when the debit lands</div></div>
              <b className="num"><Money v={u.amount} /></b>
              <button className="chip h-7" onClick={async () => { await sb().from("upcoming").update({ status: "dismissed" }).eq("id", u.id); refresh(["upcoming"]); }}>Not mine</button>
            </div>
          ))}
          {list === "payees" && payees.map((m) => <PayeeRow key={m.id} id={m.id} name={m.clean_name} catId={m.default_category_id!} k={k} toast={toast} />)}
          {list === "mail" && mail.map((m) => (
            <div key={m.id} className="py-3 grid grid-cols-[auto_1fr_auto] gap-3 items-center">
              <span className="pill p-mute">{m.verdict === "not_bank" ? "Not banking" : m.verdict === "promo" ? "Offer" : "Skipped"}</span>
              <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{m.subject || "(no subject)"}</div><div className="text-[12px] text-muted truncate">from {m.sender} · {fmtDate(m.received_at.slice(0, 10))}{m.reason ? ` · ${m.reason}` : ""}</div></div>
              <span className="text-[12px] text-muted">not counted</span>
            </div>
          ))}
        </div>
        {((list === "questions" && !debits.length) || (list === "money" && !credits.length) || (list === "mailask" && !asks.length) || (list === "bills" && !bills.length) || (list === "payees" && !payees.length) || (list === "mail" && !mail.length)) && (
          <div className="py-8 text-center text-ink2"><Check className="mx-auto mb-2 t-ok" size={30} />{q ? "Nothing matches the search." : "Nothing here. All clear."}</div>
        )}
      </section>
    </div>
  );
}

const prio = (a: number) => (a >= 5000 ? ["High", "p-bad"] : a >= 1000 ? ["Medium", "p-warn"] : ["Low", "p-mute"]);

function AskRow({ t, k, onSpend, onTransfer }: { t: Transaction; k: Kairos; onSpend: (t: Transaction, id: string, name: string) => void; onTransfer: (t: Transaction) => void }) {
  const [pick, setPick] = useState("");
  const [p, cls] = prio(t.amount);
  return (
    <div className="py-3.5 grid gap-3 md:grid-cols-[1fr_380px] items-center">
      <div className="min-w-0">
        <div className="flex items-start gap-2"><span className={`pill ${cls} shrink-0 mt-0.5`}>{p}</span>
          <span className="font-bold text-[15px]"><Money v={t.amount} /> to {cleanName(t.merchant_raw)} on {fmtDate(t.txn_date)}: what was it?</span></div>
        <div className="text-[12.5px] text-muted mt-1 ml-1">{t.channel.toUpperCase()} · {t.merchant_raw} · cost {timeLabel(k.days(t.amount))} of work</div>
      </div>
      <div className="flex gap-2">
        <select className="input input-sm flex-1" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose a category…</option>
          {(["living", "planned", "fixed", "savings"] as const).map((b) => (
            <optgroup key={b} label={BUCKET_LABEL[b]}>{k.lines.filter((l) => l.bucket === b).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>
          ))}
          <option value="__transfer">My own transfer (not spend)</option>
        </select>
        <button className="btn btn-primary h-[38px] px-4" disabled={!pick} onClick={() => (pick === "__transfer" ? onTransfer(t) : onSpend(t, pick, k.lines.find((l) => l.id === pick)!.name))}>Save</button>
      </div>
    </div>
  );
}

function MoneyRow({ t, k, onIncome, onNew, onRefund, onTransfer }: { t: Transaction; k: Kairos; onIncome: (t: Transaction, id: string, label: string) => void; onNew: (t: Transaction) => void; onRefund: (t: Transaction) => void; onTransfer: (t: Transaction) => void }) {
  const [pick, setPick] = useState("");
  const go = () => { if (pick === "__new") onNew(t); else if (pick === "__refund") onRefund(t); else if (pick === "__transfer") onTransfer(t); else { const s = k.streams.find((x) => x.id === pick)!; onIncome(t, s.id, s.label ?? s.kind); } };
  return (
    <div className="py-3.5 grid gap-3 md:grid-cols-[1fr_380px] items-center">
      <div className="min-w-0">
        <div className="flex items-start gap-2"><span className="pill p-ok shrink-0 mt-0.5">Money in</span><span className="font-bold text-[15px]"><Money v={t.amount} /> from {cleanName(t.merchant_raw)} on {fmtDate(t.txn_date)}: what is it?</span></div>
        <div className="text-[12.5px] text-muted mt-1 ml-1">If it is income, it adds {inr(t.amount)} to this month and Kairos watches for it next month too.</div>
      </div>
      <div className="flex gap-2">
        <select className="input input-sm flex-1" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose…</option>
          <optgroup label="Income">{k.streams.map((s) => <option key={s.id} value={s.id}>{s.label ?? s.kind}</option>)}<option value="__new">+ New income stream</option></optgroup>
          <option value="__refund">Refund (not income)</option>
          <option value="__transfer">My own transfer</option>
        </select>
        <button className="btn btn-primary h-[38px] px-4" disabled={!pick} onClick={go}>Save</button>
      </div>
    </div>
  );
}

function PayeeRow({ id, name, catId, k, toast }: { id: string; name: string; catId: string; k: Kairos; toast: (m: string) => void }) {
  const { refresh } = useStore();
  const change = async (v: string) => {
    await sb().from("merchants").update({ default_category_id: v }).eq("id", id);
    toast(`${name} → ${k.catById.get(v)?.name}. Future payments follow.`);
    refresh(["merchants"]);
  };
  return (
    <div className="py-3 grid grid-cols-[1fr_260px] gap-3 items-center">
      <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{name}</div><div className="text-[12px] text-muted">always filed as {k.catById.get(catId)?.name ?? "—"}</div></div>
      <select className="input input-sm" value={catId} onChange={(e) => change(e.target.value)}>
        {k.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </div>
  );
}

/* an email Kairos couldn't settle: it shows its question; one tap records it or lets it go */
function MailAskRow({ m, toast }: { m: import("@/lib/store").MailItem; toast: (m: string) => void }) {
  const { refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const settle = async (record: boolean) => {
    setBusy(true);
    if (record && m.amount && m.direction) {
      const { error } = await sb().from("transactions").insert({ txn_date: m.txn_date ?? m.received_at.slice(0, 10), amount: m.amount, direction: m.direction, merchant_raw: m.merchant || m.subject?.slice(0, 120) || "From email", channel: "other", source: "mail", source_ref: m.ref, needs_sort: true, origin: "bank" });
      if (error) { setBusy(false); return toast(error.message); }
    }
    await sb().from("mail_items").update({ verdict: "resolved" }).eq("id", m.id);
    setBusy(false);
    toast(record ? "Recorded. Tell Kairos what it was under Questions for you." : "Ignored. It won't be counted.");
    refresh(["mailItems", "transactions"]);
  };
  return (
    <div className="py-3 space-y-1.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{m.subject || "(no subject)"}</div><div className="text-[12px] text-muted truncate">from {m.sender} · {fmtDate(m.received_at)}</div></div>
        {m.amount ? <b className={`num shrink-0 ${m.direction === "credit" ? "t-ok" : ""}`}>{m.direction === "credit" ? "+" : "−"}<Money v={m.amount} /></b> : null}
      </div>
      <p className="text-[13px] text-ink2">{m.question || "Is this a real payment from your account?"}</p>
      <div className="flex gap-2">
        {m.amount && m.direction ? <button className="chip h-8" data-on="true" disabled={busy} onClick={() => settle(true)}>Yes, record it</button> : null}
        <button className="chip h-8" disabled={busy} onClick={() => settle(false)}>Ignore</button>
      </div>
    </div>
  );
}
