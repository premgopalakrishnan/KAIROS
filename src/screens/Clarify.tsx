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
import { parseLine } from "@/lib/parse";
import { lineFor } from "@/lib/lines";
import type { Category } from "@/engine/types";

/** what the person typed, matched to one of their own budget lines: by the line's own words first, then by everyday keywords */
function guessLine(words: string, lines: Category[], today: string): Category | null {
  const t = words.toLowerCase();
  if (t.trim().length < 3) return null;
  const own = lines.find((l) => l.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !["other", "with", "from"].includes(w)).some((w) => t.includes(w)));
  return own ?? lineFor(parseLine(words, today).category, lines);
}

export default function Clarify({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { refresh, patch } = useStore();
  const queue = k.clarify;
  const sys = (name: string) => k.system.find((c) => c.name === name)?.id ?? null;

  const drop = (t: Transaction, change: Partial<Transaction>) =>
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, ...change, needs_sort: false } : x)) }));

  const asSpend = async (t: Transaction, lineId: string, name: string, note?: string) => {
    const payee = cleanName(t.merchant_raw);
    const same = queue.filter((x) => x.merchant_raw === t.merchant_raw && x.direction === "debit").map((x) => x.id);
    const ids = same.length ? same : [t.id];
    // the answer is written to every place that reads it: the transactions themselves (so Home, the bell, Budget, Expenses and Plan all change at once) and the payee memory
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (ids.includes(x.id) ? { ...x, category_id: lineId, needs_sort: false, ...(x.id === t.id && note ? { note } : {}) } : x)) }));
    const { data: mm } = await sb().from("merchants").upsert({ clean_name: payee, default_category_id: lineId, aliases: [t.merchant_raw ?? payee] }, { onConflict: "user_id,clean_name" }).select("id").single();
    const { error } = await sb().from("transactions").update({ category_id: lineId, needs_sort: false, merchant_id: mm?.id ?? null }).in("id", ids);
    if (!error && note) await sb().from("transactions").update({ note }).eq("id", t.id);
    toast(error ? error.message : `${payee} → ${name}. Remembered.${ids.length > 1 ? ` ${ids.length - 1} more cleared.` : ""}`);
    refresh(["merchants"]); // the transactions were already changed on screen; only the payee memory needs re-reading
  };
  const asTransfer = async (t: Transaction, note?: string) => {
    drop(t, { category_id: sys("Transfers"), ...(note ? { note } : {}) });
    await sb().from("transactions").update({ category_id: sys("Transfers"), needs_sort: false, ...(note ? { note } : {}) }).eq("id", t.id);
    toast("Marked as your own transfer. Not counted as spend or income.");
  };
  const asIncome = async (t: Transaction, streamId: string, label: string, note?: string) => {
    drop(t, { income_source_id: streamId, category_id: sys("Other income"), ...(note ? { note } : {}) });
    await sb().from("transactions").update({ income_source_id: streamId, category_id: sys("Other income"), needs_sort: false, ...(note ? { note } : {}) }).eq("id", t.id);
    // the "hasn't arrived" reminder for this stream is now answered: clear it from the bell as well
    const monthStart = k.today.slice(0, 8) + "01";
    await sb().from("nudges").delete().eq("kind", "income_late").gte("created_at", monthStart).eq("data->>stream_id", streamId);
    toast(`Counted as ${label} income for this month.`);
    refresh(["nudges"]);
  };
  const newStream = async (t: Transaction, label: string, note?: string) => {
    if (!label.trim()) return;
    const { data: s, error } = await sb().from("income_sources").insert({ kind: "other", label: label.trim(), amount_monthly: t.amount, payday: Number(t.txn_date.slice(8, 10)), varies: true, sort: k.streams.length, match_hint: cleanName(t.merchant_raw) }).select("id").single();
    if (error || !s) return toast(error?.message ?? "Couldn't add the stream");
    await asIncome(t, s.id, label.trim(), note);
    refresh(["incomes"]);
  };
  const asRefund = async (t: Transaction, note?: string) => {
    drop(t, { category_id: sys("Other income"), note: note || "refund" });
    await sb().from("transactions").update({ category_id: sys("Other income"), needs_sort: false, note: note || "refund" }).eq("id", t.id);
    toast("Marked as a refund. Not counted as income.");
  };

  const [list, setList] = useState<"questions" | "money" | "mailask" | "dupes" | "bills" | "payees" | "mail">("questions");
  const debits = queue.filter((t) => t.direction === "debit");
  const credits = queue.filter((t) => t.direction === "credit");
  const { data } = useStore();
  const payees = (data!.merchants ?? []).filter((m) => m.default_category_id);
  const asks = (data!.mailItems ?? []).filter((m) => m.verdict === "ask");
  const bills = (data!.upcoming ?? []).filter((u) => u.status === "open");
  const mail = (data!.mailItems ?? []).filter((m) => !["transaction", "ask", "resolved", "linked", "invoice"].includes(m.verdict));
  const lists = [
    { v: "questions" as const, t: "Questions for you", sub: "money out, purpose unknown", n: debits.length, hot: true },
    { v: "money" as const, t: "Money to explain", sub: "money in, source unknown", n: credits.length, hot: true },
    { v: "mailask" as const, t: "Emails to check", sub: "Kairos wasn't sure, so it asks", n: asks.length, hot: true },
    { v: "dupes" as const, t: "Possible duplicates", sub: "same amount, day and payee, twice", n: k.dupes.length, hot: true },
    { v: "bills" as const, t: "Bills on the way", sub: "invoices found in the mailbox", n: bills.length },
    { v: "payees" as const, t: "Remembered payees", sub: "answered once, applied always", n: payees.length },
    { v: "mail" as const, t: "Not money emails", sub: "seen in the mailbox, not counted", n: mail.length },
  ];
  return (
    <div className="space-y-4">
      <section className="card p-4 md:p-5">
        <h1 className="text-[22px] md:text-[26px] font-extrabold tracking-tight">Clarify</h1>
        <p className="text-[13px] text-muted">Everything Kairos needs from you, and the record of what has been settled. Answer once, by picking a category or in your own words: the payee is remembered, and the reminder disappears from Home, the bell and every other screen.</p>
        <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1 md:mx-0 md:px-0 md:pb-0 md:grid md:grid-cols-2 lg:grid-cols-4 mt-4">
          {lists.map((l) => (
            <button key={l.v} onClick={() => soft(() => setList(l.v))} className={`text-left rounded-2xl p-3.5 border transition-all shrink-0 w-[172px] md:w-auto ${list === l.v ? "shadow-md" : "hover:-translate-y-0.5"}`}
              style={{ background: list === l.v ? "linear-gradient(160deg, #F4E3EE, #fff)" : "var(--glass-2)", borderColor: list === l.v ? "color-mix(in oklab, var(--accent) 35%, transparent)" : "var(--glass-brd)" }}>
              <div className="flex items-start justify-between gap-2"><span className="font-extrabold text-[15px] leading-tight">{l.t}</span><span className={`pill ${l.n && l.hot ? "" : "p-mute"}`} style={l.n && l.hot ? { background: "var(--plum)", color: "#fff" } : undefined}>{l.n}</span></div>
              <div className="text-[12px] text-muted mt-1">{l.sub}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="text-[16px] font-extrabold">{lists.find((l) => l.v === list)!.t}</h2>
        <p className="text-[12.5px] text-muted mb-1">{list === "questions" ? "Pick what each payment was, or say it in your own words and Kairos works out where it goes. It files this one and every future payment to the same payee." : list === "money" ? "Is it income, a refund, or your own money moving between accounts?" : list === "mailask" ? "Kairos read these but could not be sure they were real payments. Record the genuine ones; ignore the rest." : list === "dupes" ? "Kairos already merges repeat alerts it can prove: the same bank reference number, or a second mail in the same thread for the same amount. Different amounts or different reference numbers are kept as separate payments. These are the ones it could not prove either way." : list === "bills" ? "Invoices and bills from the mailbox. They count as costs still to come in Plan, and close themselves when the payment lands." : list === "payees" ? "Change a payee's category and every future payment follows." : "Emails the scan read but did not count: offers, OTPs, statements and anything that is not a bank alert."}</p>
        <div className="divide-y divide-[color:var(--glass-edge)]">
          {list === "questions" && debits.map((t) => <AskRow key={t.id} t={t} k={k} onSpend={asSpend} onTransfer={asTransfer} />)}
          {list === "money" && credits.map((t) => <MoneyRow key={t.id} t={t} k={k} onIncome={asIncome} onNew={newStream} onRefund={asRefund} onTransfer={asTransfer} />)}
          {list === "mailask" && asks.map((m) => <MailAskRow key={m.id} m={m} k={k} toast={toast} />)}
          {list === "dupes" && k.dupes.map((t) => <DupeRow key={t.id} t={t} k={k} toast={toast} />)}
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
        {((list === "questions" && !debits.length) || (list === "money" && !credits.length) || (list === "mailask" && !asks.length) || (list === "dupes" && !k.dupes.length) || (list === "bills" && !bills.length) || (list === "payees" && !payees.length) || (list === "mail" && !mail.length)) && (
          <div className="py-8 text-center text-ink2"><Check className="mx-auto mb-2 t-ok" size={30} />Nothing here. All clear.</div>
        )}
      </section>
    </div>
  );
}

const prio = (a: number) => (a >= 5000 ? ["High", "p-bad"] : a >= 1000 ? ["Medium", "p-warn"] : ["Low", "p-mute"]);

function AskRow({ t, k, onSpend, onTransfer }: { t: Transaction; k: Kairos; onSpend: (t: Transaction, id: string, name: string, note?: string) => void; onTransfer: (t: Transaction, note?: string) => void }) {
  const [pick, setPick] = useState("");
  const [words, setWords] = useState("");
  const [p, cls] = prio(t.amount);
  const guess = !pick ? guessLine(words, k.lines, k.today) : null;
  const chosen = pick || guess?.id || "";
  const note = words.trim() || undefined;
  const save = () => (chosen === "__transfer" ? onTransfer(t, note) : onSpend(t, chosen, k.lines.find((l) => l.id === chosen)!.name, note));
  return (
    <div className="py-3.5 grid gap-3 lg:grid-cols-[1fr_minmax(420px,1fr)] items-start">
      <div className="min-w-0">
        <div className="flex items-start gap-2"><span className={`pill ${cls} shrink-0 mt-0.5`}>{p}</span>
          <span className="font-bold text-[15px]"><Money v={t.amount} /> to {cleanName(t.merchant_raw)} on {fmtDate(t.txn_date)}: what was it?</span></div>
        <div className="text-[12.5px] text-muted mt-1 ml-1">{t.channel.toUpperCase()} · {t.merchant_raw} · cost {timeLabel(k.days(t.amount))} of work</div>
      </div>
      <div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto] items-center">
          <select className="input input-sm" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Choose a category">
            <option value="">Choose a category…</option>
            {(["living", "planned", "fixed", "savings"] as const).map((b) => (
              <optgroup key={b} label={BUCKET_LABEL[b]}>{k.lines.filter((l) => l.bucket === b).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>
            ))}
            <option value="__transfer">My own transfer (not spend)</option>
          </select>
          <span className="text-[12px] text-muted text-center">or</span>
          <input className="input input-sm" placeholder="say it: e.g. advance to the carpenter" value={words} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => e.key === "Enter" && chosen && save()} aria-label="Or describe it in your own words" maxLength={140} />
          <button className="btn btn-primary h-[38px] px-4" disabled={!chosen} onClick={save}>Save</button>
        </div>
        {words.trim().length >= 3 && !pick && <div className="text-[12px] mt-1.5">{guess ? <span className="text-ink2">Kairos would file this under <b className="t-acc">{guess.name}</b> and keep your words as the note. Pick a category if that is wrong.</span> : <span className="text-muted">Kairos can&apos;t tell the category from that. Pick one on the left; your words are kept as the note.</span>}</div>}
      </div>
    </div>
  );
}

function MoneyRow({ t, k, onIncome, onNew, onRefund, onTransfer }: { t: Transaction; k: Kairos; onIncome: (t: Transaction, id: string, label: string, note?: string) => void; onNew: (t: Transaction, label: string, note?: string) => void; onRefund: (t: Transaction, note?: string) => void; onTransfer: (t: Transaction, note?: string) => void }) {
  const [pick, setPick] = useState("");
  const [words, setWords] = useState("");
  const [name, setName] = useState("");
  const w = words.toLowerCase();
  // their own words can settle it: a refund, their own money moving, or the name of one of their income streams
  const guess = pick ? "" : /refund|return|reversal|cashback/.test(w) ? "__refund" : /my own|own account|transfer|moved|self/.test(w) ? "__transfer" : k.streams.find((s) => (s.label ?? s.kind).toLowerCase().split(/\s+/).some((x) => x.length > 3 && w.includes(x)))?.id ?? "";
  const chosen = pick || guess;
  const note = words.trim() || undefined;
  const label = chosen === "__refund" ? "a refund" : chosen === "__transfer" ? "your own transfer" : chosen === "__new" ? "a new income stream" : k.streams.find((x) => x.id === chosen)?.label ?? "";
  const go = () => { if (chosen === "__new") onNew(t, name, note); else if (chosen === "__refund") onRefund(t, note); else if (chosen === "__transfer") onTransfer(t, note); else { const s = k.streams.find((x) => x.id === chosen)!; onIncome(t, s.id, s.label ?? s.kind, note); } };
  return (
    <div className="py-3.5 grid gap-3 lg:grid-cols-[1fr_minmax(420px,1fr)] items-start">
      <div className="min-w-0">
        <div className="flex items-start gap-2"><span className="pill p-ok shrink-0 mt-0.5">Money in</span><span className="font-bold text-[15px]"><Money v={t.amount} /> from {cleanName(t.merchant_raw)} on {fmtDate(t.txn_date)}: what is it?</span></div>
        <div className="text-[12.5px] text-muted mt-1 ml-1">If it is income, it adds {inr(t.amount)} to this month and Kairos watches for it next month too.</div>
      </div>
      <div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto] items-center">
          <select className="input input-sm" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Choose what it is">
            <option value="">Choose…</option>
            <optgroup label="Income">{k.streams.map((s) => <option key={s.id} value={s.id}>{s.label ?? s.kind}</option>)}<option value="__new">+ New income stream</option></optgroup>
            <option value="__refund">Refund (not income)</option>
            <option value="__transfer">My own transfer</option>
          </select>
          <span className="text-[12px] text-muted text-center">or</span>
          <input className="input input-sm" placeholder="say it: e.g. refund from Myntra" value={words} onChange={(e) => setWords(e.target.value)} aria-label="Or describe it in your own words" maxLength={140} />
          <button className="btn btn-primary h-[38px] px-4" disabled={!chosen || (chosen === "__new" && !name.trim())} onClick={go}>Save</button>
        </div>
        {chosen === "__new" && <input className="input input-sm mt-2" placeholder="Name this income stream, e.g. Freelance" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name of the new income stream" />}
        {words.trim().length >= 3 && !pick && <div className="text-[12px] mt-1.5">{guess ? <span className="text-ink2">Kairos would count this as <b className="t-acc">{label}</b> and keep your words as the note.</span> : <span className="text-muted">Kairos can&apos;t tell from that. Pick one on the left; your words are kept as the note.</span>}</div>}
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

/* an email Kairos couldn't settle: it shows its question; the answer records the payment (filed at once if a category is picked) or lets it go */
function MailAskRow({ m, k, toast }: { m: import("@/lib/store").MailItem; k: Kairos; toast: (m: string) => void }) {
  const { refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [amt, setAmt] = useState(m.amount ? String(m.amount) : "");
  const [dir, setDir] = useState<"debit" | "credit">(m.direction === "credit" ? "credit" : "debit");
  const [pick, setPick] = useState("");
  const [words, setWords] = useState("");
  const amount = Number(amt.replace(/[^\d.]/g, "")) || 0;
  const guess = !pick && dir === "debit" ? guessLine(words, k.lines, k.today) : null;
  const lineId = dir === "debit" ? pick || guess?.id || "" : "";
  const settle = async (record: boolean) => {
    setBusy(true);
    if (record) {
      const payee = m.merchant || m.subject?.slice(0, 120) || "From email";
      const { error } = await sb().from("transactions").insert({ txn_date: m.txn_date ?? m.received_at.slice(0, 10), amount, direction: dir, merchant_raw: payee, channel: "other", source: "mail", source_ref: m.ref, origin: "bank", category_id: lineId || null, needs_sort: !lineId, note: words.trim() || null });
      if (error) { setBusy(false); return toast(error.message); }
      if (lineId && m.merchant) await sb().from("merchants").upsert({ clean_name: cleanName(m.merchant), default_category_id: lineId, aliases: [m.merchant] }, { onConflict: "user_id,clean_name" });
    }
    await sb().from("mail_items").update({ verdict: "resolved" }).eq("id", m.id);
    setBusy(false);
    toast(!record ? "Ignored. It won't be counted." : lineId ? `Recorded under ${k.lines.find((l) => l.id === lineId)?.name}.` : dir === "credit" ? "Recorded. Tell Kairos what it is under Money to explain." : "Recorded. Tell Kairos what it was under Questions for you.");
    refresh(["mailItems", "transactions", "merchants"]);
  };
  return (
    <div className="py-3.5 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{m.subject || "(no subject)"}</div><div className="text-[12px] text-muted truncate">from {m.sender} · {fmtDate(m.received_at)}</div></div>
        {m.amount ? <b className={`num shrink-0 ${m.direction === "credit" ? "t-ok" : ""}`}>{m.direction === "credit" ? "+" : "−"}<Money v={m.amount} /></b> : null}
      </div>
      <p className="text-[13.5px] text-ink font-semibold">{m.question || "Is this a real payment from your account?"}</p>
      <div className="grid gap-2 sm:grid-cols-[120px_130px_1fr_1fr] items-center">
        <input className="input input-sm text-right num" inputMode="decimal" placeholder="₹ amount" value={amt ? "₹" + (Number(amt.replace(/[^\d.]/g, "")) || 0).toLocaleString("en-IN") : ""} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Amount" />
        <select className="input input-sm" value={dir} onChange={(e) => setDir(e.target.value as "debit" | "credit")} aria-label="Money out or in"><option value="debit">Money out</option><option value="credit">Money in</option></select>
        <select className="input input-sm" value={pick} disabled={dir === "credit"} onChange={(e) => setPick(e.target.value)} aria-label="Category">
          <option value="">{dir === "credit" ? "Explain it after recording" : "Category (optional)…"}</option>
          {(["living", "planned", "fixed", "savings"] as const).map((b) => <optgroup key={b} label={BUCKET_LABEL[b]}>{k.lines.filter((l) => l.bucket === b).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>)}
        </select>
        <input className="input input-sm" placeholder="or say what it was" value={words} onChange={(e) => setWords(e.target.value)} aria-label="Describe it in your own words" maxLength={140} />
      </div>
      {guess && <div className="text-[12px] text-ink2">Kairos would file this under <b className="t-acc">{guess.name}</b>.</div>}
      <div className="flex gap-2">
        <button className="chip h-8" data-on="true" disabled={busy || amount <= 0} onClick={() => settle(true)}>Yes, record it</button>
        <button className="chip h-8" disabled={busy} onClick={() => settle(false)}>Not a real payment, ignore</button>
      </div>
    </div>
  );
}

/* two records that look like one payment: shown side by side, with what matches and what differs, for the person to settle */
function DupeRow({ t, k, toast }: { t: Transaction; k: Kairos; toast: (m: string) => void }) {
  const { refresh, patch } = useStore();
  const o = (k.txns as Transaction[]).find((x) => x.id === t.dup_of)!;
  const [busy, setBusy] = useState(false);
  const same = async () => {
    setBusy(true);
    patch((d) => ({ ...d, transactions: d.transactions.filter((x) => x.id !== t.id) }));
    const { error } = await sb().from("transactions").delete().eq("id", t.id);
    setBusy(false);
    toast(error ? error.message : "Counted once. The repeat has been removed.");
    if (error) refresh(["transactions"]);
  };
  const different = async () => {
    setBusy(true);
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, dup_of: null } : x)) }));
    const { error } = await sb().from("transactions").update({ dup_of: null }).eq("id", t.id);
    setBusy(false);
    toast(error ? error.message : "Kept as two separate payments.");
    if (error) refresh(["transactions"]);
  };
  const cell = (x: Transaction, label: string) => (
    <div className="card-soft p-3 min-w-0">
      <div className="kicker">{label}</div>
      <div className="font-bold text-[14px] truncate mt-0.5">{cleanName(x.merchant_raw)}</div>
      <div className="text-[18px] font-extrabold num"><Money v={x.amount} /></div>
      <div className="text-[12px] text-muted">{fmtDate(x.txn_date)} · {x.channel.toUpperCase()}{x.bank_ref ? ` · ref ${x.bank_ref}` : " · no reference number in the mail"}</div>
    </div>
  );
  const facts: [string, boolean][] = [["Amount", Math.abs(o.amount - t.amount) <= 1], ["Date", o.txn_date === t.txn_date], ["Payee", cleanName(o.merchant_raw).toLowerCase() === cleanName(t.merchant_raw).toLowerCase()], ["Reference number", !!o.bank_ref && o.bank_ref === t.bank_ref]];
  return (
    <div className="py-3.5 space-y-2.5">
      <div className="font-bold text-[15px]">Is this one payment or two?</div>
      <div className="grid gap-2 sm:grid-cols-2">{cell(o, "Recorded first")}{cell(t, "Arrived later")}</div>
      <div className="flex flex-wrap gap-1.5">{facts.map(([l, ok]) => <span key={l} className={`pill ${ok ? "p-ok" : "p-warn"}`}>{l}: {ok ? "same" : l === "Reference number" ? "can't compare" : "different"}</span>)}</div>
      <div className="flex flex-wrap gap-2">
        <button className="chip h-8" data-on="true" disabled={busy} onClick={same}>One payment: count it once</button>
        <button className="chip h-8" disabled={busy} onClick={different}>Two payments: keep both</button>
      </div>
    </div>
  );
}
