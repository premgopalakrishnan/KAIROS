"use client";
import { useState, useMemo } from "react";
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

  const [list, setList] = useState<"questions" | "money" | "mailask" | "proof" | "dupes" | "owed" | "bills" | "payees" | "mail">("questions");
  const debits = queue.filter((t) => t.direction === "debit");
  const credits = queue.filter((t) => t.direction === "credit");
  const { data } = useStore();
  const payees = (data!.merchants ?? []).filter((m) => m.default_category_id);
  // money mentioned in a mail that isn't a bank's own alert: asked first, then kept here until proof arrives
  const ord = { pick: 0, ask: 1, awaiting: 2 } as Record<string, number>;
  const asks = (data!.mailItems ?? []).filter((m) => m.verdict in ord).sort((a, b) => ord[a.verdict] - ord[b.verdict]);
  // Quick Add entries paid by card, UPI or bank: counted at once, but nothing from the bank has shown them yet
  const unproven = (k.txns as Transaction[]).filter((t) => t.source === "manual" && t.channel !== "cash" && (t.origin ?? "manual") === "manual" && !t.cleared_by_statement && !t.is_demo).sort((a, b) => b.txn_date.localeCompare(a.txn_date));
  const bills = (data!.upcoming ?? []).filter((u) => u.status === "open" && u.direction !== "in");
  const owed = (data!.upcoming ?? []).filter((u) => u.status === "open" && u.direction === "in");
  const mail = (data!.mailItems ?? []).filter((m) => !["transaction", "ask", "awaiting", "pick", "resolved", "linked", "invoice"].includes(m.verdict));
  const lists = [
    { v: "questions" as const, t: "Questions for you", sub: "money out, purpose unknown", n: debits.length, hot: true },
    { v: "money" as const, t: "Money to explain", sub: "money in, source unknown", n: credits.length, hot: true },
    { v: "mailask" as const, t: "Emails to check", sub: "money mentioned, not from a bank", n: asks.length, hot: true },
    { v: "proof" as const, t: "Evidence missing", sub: "added by you, not seen in the bank yet", n: unproven.length, hot: true },
    { v: "dupes" as const, t: "Possible duplicates", sub: "same amount, day and payee, twice", n: k.dupes.length, hot: true },
    { v: "owed" as const, t: "Still owed to you", sub: "the rest of a part payment", n: owed.length },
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
        <p className="text-[12.5px] text-muted mb-1">{list === "questions" ? "Pick what each payment was, or say it in your own words and Kairos works out where it goes. It files this one and every future payment to the same payee." : list === "money" ? "Is it income, a refund, or your own money moving between accounts?" : list === "mailask" ? "Mails from every folder that talk about money but aren't a bank's own alert: gift cards, salary mails, invoices, money asked for or promised, and anything that looks like a scam. Kairos records nothing on a mail alone. Say yes and it waits here until the money shows up in your bank (an alert or a statement) or you give the bank reference number." : list === "proof" ? "Payments you added yourself by card, UPI or bank. They already count in your Ledger and budgets. Each one closes by itself when the bank shows it: a bank alert, or a statement you upload. Kairos checks every morning, and straight after every statement." : list === "dupes" ? "Kairos already merges repeat alerts it can prove: the same bank reference number, or a second mail in the same thread for the same amount. Different amounts or different reference numbers are kept as separate payments. These are the ones it could not prove either way." : list === "owed" ? "When a mail says only part of a sum was paid, the part is recorded once your bank shows it, and the rest waits here. Mark each instalment as it arrives; it closes when the whole sum is in." : list === "bills" ? "Invoices and bills from the mailbox. They count as costs still to come in Plan, and close themselves when the payment lands." : list === "payees" ? "Change a payee's category and every future payment follows." : "Emails the scan read but did not count: offers, OTPs, statements and anything that is not a bank alert."}</p>
        <div className="divide-y divide-[color:var(--glass-edge)]">
          {list === "questions" && debits.map((t) => <AskRow key={t.id} t={t} k={k} onSpend={asSpend} onTransfer={asTransfer} />)}
          {list === "money" && credits.map((t) => <MoneyRow key={t.id} t={t} k={k} onIncome={asIncome} onNew={newStream} onRefund={asRefund} onTransfer={asTransfer} />)}
          {list === "mailask" && asks.map((m) => <MailAskRow key={m.id} m={m} k={k} toast={toast} />)}
          {list === "proof" && unproven.map((t) => <ProofRow key={t.id} t={t} toast={toast} />)}
          {list === "dupes" && k.dupes.map((t) => <DupeRow key={t.id} t={t} k={k} toast={toast} />)}
          {list === "owed" && owed.map((u) => <OwedRow key={u.id} u={u} toast={toast} />)}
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
        {((list === "questions" && !debits.length) || (list === "money" && !credits.length) || (list === "mailask" && !asks.length) || (list === "proof" && !unproven.length) || (list === "dupes" && !k.dupes.length) || (list === "owed" && !owed.length) || (list === "bills" && !bills.length) || (list === "payees" && !payees.length) || (list === "mail" && !mail.length)) && (
          <div className="py-8 text-center text-ink2"><Check className="mx-auto mb-2 t-ok" size={30} />Nothing here. All clear.</div>
        )}
      </section>
    </div>
  );
}

/* when neither the payee's past nor its name settles it: the line that similar amounts usually went to, else where most day-to-day money goes */
function likelyLine(amount: number, k: Kairos, skip?: string): { line: Category; why: string } | null {
  const since = new Date(new Date(k.today).getTime() - 120 * 864e5).toISOString().slice(0, 10);
  const near = new Map<string, number>(), all = new Map<string, number>();
  for (const x of k.txns as Transaction[]) {
    if (x.id === skip || x.direction !== "debit" || !x.category_id || x.needs_sort || x.txn_date < since) continue;
    all.set(x.category_id, (all.get(x.category_id) ?? 0) + x.amount);
    if (amount > 0 && Math.abs(x.amount - amount) <= amount * 0.3) near.set(x.category_id, (near.get(x.category_id) ?? 0) + 1);
  }
  const best = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => k.lines.find((l) => l.id === id && l.bucket !== "savings")).find(Boolean);
  const a = best(near); if (a) return { line: a, why: "what payments of a similar size usually were" };
  const day = new Map([...all].filter(([id]) => k.lines.find((l) => l.id === id)?.bucket === "living"));
  const b = best(day) ?? k.lines.find((l) => l.bucket === "living"); return b ? { line: b, why: "where most of your day-to-day money goes" } : null;
}

const prio = (a: number) => (a >= 5000 ? ["High", "p-bad"] : a >= 1000 ? ["Medium", "p-warn"] : ["Low", "p-mute"]);

function AskRow({ t, k, onSpend, onTransfer }: { t: Transaction; k: Kairos; onSpend: (t: Transaction, id: string, name: string, note?: string) => void; onTransfer: (t: Transaction, note?: string) => void }) {
  // Kairos' own suggestion, from where this payee went before or what the name says; it waits in the text box, ready to save or change
  const rec = useMemo(() => {
    const me = cleanName(t.merchant_raw).toLowerCase();
    const seen = new Map<string, number>();
    for (const x of k.txns) if (x.id !== t.id && x.direction === "debit" && x.category_id && !x.needs_sort && cleanName(x.merchant_raw).toLowerCase() === me) seen.set(x.category_id, (seen.get(x.category_id) ?? 0) + 1);
    const top = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
    const byPast = top && k.lines.find((l) => l.id === top[0]);
    const byName = byPast ? null : guessLine(cleanName(t.merchant_raw), k.lines, k.today);
    const fall = byPast || byName ? null : likelyLine(t.amount, k, t.id);
    const line = byPast || byName || fall?.line;
    return line ? { id: line.id, name: line.name, text: `${line.name}: ${cleanName(t.merchant_raw)}`, why: byPast ? "where this payee went before" : byName ? "the payee's name" : fall!.why } : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, t.merchant_raw, k.txns, k.lines, k.today]);
  const [pick, setPick] = useState("");
  const [words, setWords] = useState(rec?.text ?? "");
  const [p, cls] = prio(t.amount);
  const untouched = !!rec && words === rec.text;
  const guess = !pick ? (untouched ? { id: rec!.id, name: rec!.name } : guessLine(words, k.lines, k.today)) : null;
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
        {untouched && !pick ? <div className="text-[12px] mt-1.5 text-ink2">Kairos suggests <b className="t-acc">{rec!.name}</b>, going by {rec!.why}. Save it, or type over it.</div> : words.trim().length >= 3 && !pick && <div className="text-[12px] mt-1.5">{guess ? <span className="text-ink2">Kairos would file this under <b className="t-acc">{guess.name}</b> and keep your words as the note. Pick a category if that is wrong.</span> : <span className="text-muted">Kairos can&apos;t tell the category from that. Pick one on the left; your words are kept as the note.</span>}</div>}
      </div>
    </div>
  );
}

function MoneyRow({ t, k, onIncome, onNew, onRefund, onTransfer }: { t: Transaction; k: Kairos; onIncome: (t: Transaction, id: string, label: string, note?: string) => void; onNew: (t: Transaction, label: string, note?: string) => void; onRefund: (t: Transaction, note?: string) => void; onTransfer: (t: Transaction, note?: string) => void }) {
  // suggestion for money in: a refund by its wording, else the income stream whose usual amount or name matches
  const recIn = useMemo(() => {
    const raw = (t.merchant_raw ?? "").toLowerCase();
    if (/refund|reversal|cashback/.test(raw)) return "Refund";
    const byName = k.streams.find((x) => (x.label ?? x.kind).toLowerCase().split(/\s+/).some((y) => y.length > 3 && raw.includes(y)));
    const near = k.streams.filter((x) => Number(x.amount_monthly) > 0 && Math.abs(t.amount - Number(x.amount_monthly)) / Number(x.amount_monthly) <= 0.1);
    const st = byName ?? (near.length === 1 ? near[0] : null);
    return st ? (st.label ?? st.kind) : "";
  }, [t.merchant_raw, t.amount, k.streams]);
  const [pick, setPick] = useState("");
  const [words, setWords] = useState(recIn);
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

/* what the mail is about, as a short pill */
const FLAG: Record<string, [string, string]> = {
  gift_card: ["Gift card", "p-ok"], salary: ["Salary mail", "p-ok"], payment_claim: ["Payment mentioned", "p-mute"], money_request: ["Money asked for", "p-warn"],
  invoice_sent: ["Invoice you sent", "p-mute"], refund: ["Refund promised", "p-mute"], suspicious: ["Looks like a scam", "p-bad"], other: ["Money mentioned", "p-mute"],
};

/* a mail that talks about money but isn't the bank's own alert. Step 1: is it real? Step 2: it waits for proof
   (the same amount turning up in the bank, or a bank reference number) before anything is recorded. A gift card has no bank trail, so it can be counted on the person's word. */
function MailAskRow({ m, k, toast }: { m: import("@/lib/store").MailItem; k: Kairos; toast: (m: string) => void }) {
  const { refresh, patch } = useStore();
  const [busy, setBusy] = useState(false);
  const [amt, setAmt] = useState(m.amount ? String(m.amount) : "");
  const [dir, setDir] = useState<"debit" | "credit">(m.direction === "debit" ? "debit" : "credit");
  const [ref, setRef] = useState("");
  // Kairos' suggested category, already chosen in the list; change it if he's wrong
  const sug = useMemo(() => {
    const g = guessLine(`${m.merchant ?? ""} ${m.subject ?? ""}`, k.lines, k.today);
    return g ? { line: g, why: "what the mail says" } : likelyLine(m.amount ?? 0, k);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);
  const [pick, setPick] = useState(sug?.line.id ?? "");
  const amount = Number(amt.replace(/[^\d.]/g, "")) || 0;
  const flag = m.reason && FLAG[m.reason] ? m.reason : "other";
  const [label, cls] = FLAG[flag];
  const waiting = m.verdict === "awaiting";
  const picking = m.verdict === "pick";
  const options = picking ? (m.candidates ?? []).map((id) => (k.txns as Transaction[]).find((t) => t.id === id)).filter(Boolean) as Transaction[] : [];
  const day = m.txn_date ?? m.received_at.slice(0, 10);
  // the proof: the same amount, same way, within a week, already in the books from a bank alert or a statement
  const match = waiting && amount > 0 ? (k.txns as Transaction[]).find((t) => t.direction === dir && Math.abs(t.amount - amount) <= 1 && Math.abs(new Date(t.txn_date).getTime() - new Date(day).getTime()) <= 7 * 864e5 && t.source !== "manual" && t.source_ref !== m.ref) : undefined;
  const setMail = async (change: Record<string, unknown>) => {
    patch((d) => ({ ...d, mailItems: (d.mailItems ?? []).map((x) => (x.id === m.id ? { ...x, ...change } as typeof x : x)) }));
    await sb().from("mail_items").update(change).eq("id", m.id);
  };
  // a part payment: the part waits for proof like any other; the rest is kept as money still owed, so it is never forgotten
  const total = m.total_amount && amount && m.total_amount > amount ? m.total_amount : 0;
  const real = async () => {
    setBusy(true);
    await setMail({ verdict: "awaiting", amount: amount || null, direction: dir });
    if (total && dir === "credit") await sb().from("upcoming").insert({ title: m.subject?.slice(0, 120) || "Part payment", amount: total - amount, direction: "in", counterparty: m.merchant || m.sender || null, status: "open", source_ref: `owed:${m.ref}` });
    setBusy(false);
    toast(total ? `Noted. ${inr(amount)} waits for your bank to show it; ${inr(total - amount)} is kept under Still owed to you.` : "Noted. It stays in Clarify until the money shows up in your bank or you add the reference number.");
    if (total) refresh(["upcoming"]);
  };
  const ignore = async () => { setBusy(true); await setMail({ verdict: "resolved" }); setBusy(false); toast(flag === "suspicious" ? "Ignored. Don't click its links or reply." : "Ignored. It won't be counted."); };
  const linked = async (id?: string) => { setBusy(true); await setMail({ verdict: "resolved", reason: "matched", matched_txn: id ?? match?.id ?? null, candidates: null }); setBusy(false); toast("Matched to the payment already in your bank. Nothing counted twice."); };
  const record = async (giftCard = false) => {
    if (amount <= 0) return toast("Put in the amount first.");
    setBusy(true);
    const lineId = dir === "debit" ? pick || null : null;
    const { error } = await sb().from("transactions").insert({ txn_date: day, amount, direction: dir, merchant_raw: m.merchant || m.subject?.slice(0, 120) || "From email", channel: "other", source: "mail", source_ref: m.ref, origin: "bank", bank_ref: giftCard ? null : ref.trim() || null, category_id: lineId, needs_sort: dir === "credit" || !lineId, note: giftCard ? "gift card, counted on your word" : `confirmed with bank ref ${ref.trim()}` });
    if (error) { setBusy(false); return toast(error.message); }
    await setMail({ verdict: "resolved", reason: giftCard ? "gift card counted" : "recorded with reference" });
    setBusy(false);
    toast(dir === "credit" ? "Recorded. Tell Kairos what it is under Money to explain." : lineId ? "Recorded." : "Recorded. Tell Kairos what it was under Questions for you.");
    refresh(["transactions"]);
  };
  return (
    <div className="py-3.5 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap"><span className={`pill ${cls}`}>{label}</span>{waiting && <span className="pill p-warn">Waiting for proof</span>}{picking && <span className="pill p-bad">Pick the match</span>}</div>
          <div className="font-semibold text-[14px] truncate mt-1">{m.subject || "(no subject)"}</div>
          <div className="text-[12px] text-muted truncate">from {m.sender} · {fmtDate(m.received_at)}</div>
          {total > 0 && <div className="text-[12.5px] mt-1"><span className="pill p-warn">Part payment</span> <b className="num"><Money v={amount} /></b> of <b className="num"><Money v={total} /></b> · <b className="num"><Money v={total - amount} /></b> would still be due</div>}
        </div>
        {amount ? <b className={`num shrink-0 ${dir === "credit" ? "t-ok" : ""}`}>{dir === "credit" ? "+" : "−"}<Money v={amount} /></b> : null}
      </div>
      <p className="text-[13.5px] text-ink font-semibold">{picking ? `I found ${options.length} payments in your bank that could be this one. Which is it?` : waiting ? (match ? "Found it in your bank:" : "Waiting for this to show up in your bank. Upload the statement, or give the bank reference number.") : m.question || "Is this real money? Should I record it?"}</p>
      {flag === "suspicious" && !waiting && <p className="text-[12.5px] t-bad">Don&apos;t click its links, reply, or share an OTP, PIN or card number. If you already did, call your bank now.</p>}
      {picking && (
        <div className="space-y-1.5">
          {options.map((t) => (
            <button key={t.id} disabled={busy} onClick={() => linked(t.id)} className="row-hl w-full flex items-center justify-between gap-3 card-soft px-3 py-2 text-left">
              <span className="min-w-0 truncate text-[13px]"><b>{cleanName(t.merchant_raw)}</b> · {fmtDate(t.txn_date)} · {t.source === "statement" ? "statement" : t.source === "receipt" ? "screenshot" : "bank alert"}</span>
              <b className="num text-[13.5px] shrink-0"><Money v={t.amount} /></b>
            </button>
          ))}
          <button className="chip h-8" disabled={busy} onClick={() => setMail({ verdict: "awaiting", candidates: null })}>None of these</button>
        </div>
      )}
      {!waiting && !picking && (
        <>
          <div className="grid gap-2 grid-cols-[1fr_1fr] sm:grid-cols-[140px_150px] items-center">
            <input className="input input-sm text-right num" inputMode="decimal" placeholder="₹ amount" value={amt ? "₹" + (Number(amt.replace(/[^\d.]/g, "")) || 0).toLocaleString("en-IN") : ""} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Amount" />
            <select className="input input-sm" value={dir} onChange={(e) => setDir(e.target.value as "debit" | "credit")} aria-label="Money in or out"><option value="credit">Money in</option><option value="debit">Money out</option></select>
          </div>
          <div className="flex flex-wrap gap-2">
            {flag === "gift_card" ? <button className="chip h-8" data-on="true" disabled={busy || amount <= 0} onClick={() => record(true)}>Yes, I&apos;m using it: count it as income</button>
              : <button className="chip h-8" data-on="true" disabled={busy} onClick={real}>{flag === "suspicious" ? "It's genuine" : "Yes, it's real"}</button>}
            <button className="chip h-8" disabled={busy} onClick={ignore}>{flag === "suspicious" ? "It's a scam, ignore it" : flag === "gift_card" ? "Not using it" : "Not real, ignore"}</button>
          </div>
        </>
      )}
      {waiting && match && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="card-soft px-3 py-1.5 text-[13px]"><b className="num"><Money v={match.amount} /></b> {match.direction === "credit" ? "from" : "to"} {cleanName(match.merchant_raw)} on {fmtDate(match.txn_date)}</span>
          <button className="chip h-8" data-on="true" disabled={busy} onClick={() => linked()}>That&apos;s the one</button>
        </div>
      )}
      {waiting && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] items-center">
          <div className="grid gap-2 grid-cols-[1fr] sm:grid-cols-[1fr_1fr]">
            <input className="input input-sm" placeholder="Bank reference number (UTR, UPI ref, txn ID)" value={ref} onChange={(e) => setRef(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 40))} aria-label="Bank reference number" />
            {dir === "debit" && <select className="input input-sm" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Category"><option value="">Category (optional)…</option>{(["living", "planned", "fixed", "savings"] as const).map((b) => <optgroup key={b} label={BUCKET_LABEL[b]}>{k.lines.filter((l) => l.bucket === b).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>)}</select>}
          </div>
          {dir === "debit" && sug && pick === sug.line.id && <div className="text-[12px] text-ink2 sm:col-span-3 sm:order-last">Kairos suggests <b className="t-acc">{sug.line.name}</b>, going by {sug.why}. Change it if he&apos;s wrong.</div>}
          <button className="chip h-8" data-on="true" disabled={busy || ref.length < 6 || amount <= 0} onClick={() => record(false)}>Record with this reference</button>
          <button className="chip h-8" disabled={busy} onClick={ignore}>It never came, drop it</button>
        </div>
      )}
    </div>
  );
}

/* a Quick Add entry by card, UPI or bank that no bank record has confirmed yet. It already counts; this only says the proof is missing */
function ProofRow({ t, toast }: { t: Transaction; toast: (m: string) => void }) {
  const { patch } = useStore();
  const [busy, setBusy] = useState(false);
  const cash = async () => {
    setBusy(true);
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, channel: "cash" } : x)) }));
    const { error } = await sb().from("transactions").update({ channel: "cash", online: false }).eq("id", t.id);
    setBusy(false);
    toast(error ? error.message : "Marked as cash. Cash needs no bank proof.");
  };
  return (
    <div className="py-3 grid grid-cols-[1fr_auto] gap-3 items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2"><span className="pill p-warn shrink-0">Evidence missing</span><span className="font-semibold text-[14px] truncate">{cleanName(t.merchant_raw)}</span></div>
        <div className="text-[12px] text-muted mt-0.5">{fmtDate(t.txn_date)} · {t.channel.toUpperCase()} · added by you · counted already, waiting for a bank alert or statement</div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <b className={`num ${t.direction === "credit" ? "t-ok" : ""}`}>{t.direction === "credit" ? "+" : "−"}<Money v={t.amount} /></b>
        <button className="chip h-8" disabled={busy} onClick={cash}>It was cash</button>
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

/* the rest of a part payment: someone still owes it. Each instalment is marked as it arrives; the line closes when it's all in */
function OwedRow({ u, toast }: { u: import("@/lib/store").UpcomingItem; toast: (m: string) => void }) {
  const { refresh } = useStore();
  const [amt, setAmt] = useState("");
  const [busy, setBusy] = useState(false);
  const left = Math.max(0, u.amount - (u.received ?? 0));
  const got = Number(amt.replace(/[^\d.]/g, "")) || 0;
  const mark = async (n: number) => {
    if (n <= 0) return toast("How much came in?");
    setBusy(true);
    const received = (u.received ?? 0) + Math.min(n, left);
    const done = received >= u.amount - 1;
    const { error } = await sb().from("upcoming").update({ received, status: done ? "paid" : "open" }).eq("id", u.id);
    setBusy(false); setAmt("");
    if (error) return toast(error.message);
    toast(done ? "All of it is in. Closed." : `Noted. ${inr(u.amount - received)} still owed. The money itself counts when your bank shows it.`);
    refresh(["upcoming"]);
  };
  return (
    <div className="py-3 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><div className="font-semibold text-[14px] truncate">{u.counterparty || u.title}</div><div className="text-[12px] text-muted truncate">{u.title}{u.received ? ` · ${inr(u.received)} received so far` : ""}</div></div>
        <div className="text-right shrink-0"><b className="num t-ok"><Money v={left} /></b><div className="text-[11px] text-muted">still owed</div></div>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <input className="input input-sm w-[150px] text-right num" inputMode="numeric" placeholder="₹ came in" value={got ? "₹" + got.toLocaleString("en-IN") : ""} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, ""))} aria-label="Amount that came in" />
        <button className="btn btn-primary h-8 px-3 text-[12.5px]" disabled={busy || !got} onClick={() => mark(got)}>Mark received</button>
        <button className="chip h-8" disabled={busy} onClick={() => mark(left)}>All of it came in</button>
        <button className="chip h-8" disabled={busy} onClick={async () => { await sb().from("upcoming").update({ status: "dismissed" }).eq("id", u.id); refresh(["upcoming"]); }}>Written off</button>
      </div>
    </div>
  );
}
