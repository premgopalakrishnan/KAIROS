"use client";
import { useState } from "react";
import { timeLabel } from "@/engine/budget";
import { parseLine } from "@/lib/parse";
import { lineFor } from "@/lib/lines";
import { todayIST, useKairos, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Money, Sheet } from "@/ui/kit";
import { fmtDate } from "@/lib/fmt";
import type { Transaction } from "@/engine/types";

/** Records one line as a transaction. Returns the one-line reply Kairos shows. */
export async function recordLine(text: string, k: Kairos) {
  const p = parseLine(text, todayIST());
  if (!p.amount) return { ok: false as const, reply: "How much was it?" };
  const line = p.direction === "debit" ? lineFor(p.category, k.lines) : null;
  const { error } = await sb().from("transactions").insert({
    txn_date: p.date, amount: p.amount, direction: p.direction, merchant_raw: p.merchant, category_id: line?.id ?? null,
    channel: p.channel, online: p.channel !== "cash", source: "manual", confidence: line ? 0.9 : 0.5, needs_sort: !line,
  });
  if (error) return { ok: false as const, reply: error.message };
  const d = p.direction === "debit" ? k.days(p.amount) : null;
  const reply = p.direction === "credit"
    ? `Noted: ₹${p.amount.toLocaleString("en-IN")} in. Tell Kairos what it is in Clarify.`
    : `Noted: ₹${p.amount.toLocaleString("en-IN")}, ${line?.name ?? "to clarify"}${d ? ` · ${timeLabel(d)} of extra work` : ""}.`;
  return { ok: true as const, reply, parsed: p };
}

type Method = "cash" | "upi" | "card";
const METHODS: { v: Method; label: string }[] = [{ v: "upi", label: "UPI" }, { v: "card", label: "Card" }, { v: "cash", label: "Cash" }];
const dayDiff = (a: string, b: string) => Math.abs(new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 864e5;
const nowLocal = () => { const d = new Date(Date.now() + 330 * 60000); return d.toISOString().slice(0, 16); };

/*
  Quick add: amount, how you paid, a few words, when. Before saving, Kairos checks the records:
  - the same spend already came in from the bank or an order mail (same amount, within 2 days): offer to tag that one instead of adding a second
  - cash: which ATM withdrawal it came out of, and how much of that cash is left
  - card or UPI with no bank record yet: saved now, and joined to the bank alert when it arrives (no double count)
*/
export default function QuickAdd({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos();
  const { refresh } = useStore();
  const [amt, setAmt] = useState("");
  const [method, setMethod] = useState<Method>("upi");
  const [what, setWhat] = useState("");
  const [when, setWhen] = useState(nowLocal);
  const [lineId, setLineId] = useState<string>("");
  const [dir, setDir] = useState<"debit" | "credit">("debit");
  const [answer, setAnswer] = useState<"same" | "new" | null>(null);
  const [cashPick, setCashPick] = useState<string | "home" | null>(null);
  const [busy, setBusy] = useState(false);
  // someone owes you part of this spend (a split bill, a loan): kept under Clarify › Still owed to you
  const [owes, setOwes] = useState(false);
  const [owWho, setOwWho] = useState("");
  const [owAmt, setOwAmt] = useState("");
  if (!k) return null;

  const amount = Number(amt.replace(/[^\d.]/g, "")) || 0;
  const date = when.slice(0, 10);
  const guess = parseLine(`${what} ${amount || ""}`, k.today);
  const guessed = dir === "debit" ? lineFor(guess.category, k.lines) : null;
  const known = what.trim() ? (k.txns as Transaction[]).find((t) => t.direction === "debit" && t.category_id && (t.merchant_raw ?? "").toLowerCase().includes(what.trim().toLowerCase()) && what.trim().length >= 3) : null;
  const line = k.lines.find((l) => l.id === lineId) ?? guessed ?? (known ? k.lines.find((l) => l.id === known.category_id) ?? null : null);
  const choices = k.lines.filter((l) => l.bucket === "living" || l.bucket === "planned" || l.bucket === "fixed");

  // the same spend, already in from the bank or a shop mail
  const twin = amount && method !== "cash" ? (k.txns as Transaction[]).find((t) => t.direction === dir && t.source !== "manual" && Math.abs(t.amount - amount) <= Math.max(1, amount * 0.01) && dayDiff(t.txn_date, date) <= 2) : null;
  // cash: withdrawals in the last 45 days and what's left of each after cash spends already linked to it
  const atms = (k.txns as Transaction[]).filter((t) => t.direction === "debit" && t.channel === "atm" && dayDiff(t.txn_date, date) <= 45 && t.txn_date <= date)
    .map((t) => ({ t, left: t.amount - (k.txns as Transaction[]).filter((x) => x.cash_from === t.id).reduce((s, x) => s + x.amount, 0) }))
    .filter((x) => x.left > 0).sort((a, b) => b.t.txn_date.localeCompare(a.t.txn_date));
  const atm = method === "cash" && dir === "debit" && amount ? atms.find((x) => x.left >= amount) ?? atms[0] : null;

  const owAmount = Math.min(Number(owAmt.replace(/[^\d.]/g, "")) || 0, amount || Infinity);
  const owing = owes && dir === "debit" && owWho.trim() && owAmount > 0;
  // your share only: what someone will pay back isn't your cost
  const d = amount && dir === "debit" ? k.days(amount - (owing ? owAmount : 0)) : null;
  const reset = () => { setOwes(false); setOwWho(""); setOwAmt(""); setAmt(""); setWhat(""); setWhen(nowLocal()); setLineId(""); setAnswer(null); setCashPick(null); setMethod("upi"); setDir("debit"); };
  const save = async () => {
    if (!amount) return toast("How much was it?");
    setBusy(true);
    try {
      if (twin && answer !== "new") {
        // tag the record that's already there instead of counting it twice
        await sb().from("transactions").update({ category_id: line?.id ?? twin.category_id, needs_sort: !(line?.id ?? twin.category_id), note: what.trim() || twin.note, edited: true }).eq("id", twin.id);
        toast(`Joined to the ${fmtDate(twin.txn_date)} ${twin.channel.toUpperCase()} record. Counted once.`);
      } else {
        const { error } = await sb().from("transactions").insert({
          txn_date: date, amount, direction: dir, merchant_raw: what.trim() || (method === "cash" ? "Cash spend" : "Payment"), category_id: line?.id ?? null,
          channel: method, online: false, source: "manual", origin: "manual", confidence: line ? 0.9 : 0.5, needs_sort: dir === "debit" ? !line : true,
          note: what.trim() || null, cash_from: method === "cash" && cashPick && cashPick !== "home" ? cashPick : method === "cash" && !cashPick && atm ? atm.t.id : null,
        });
        if (error) throw new Error(error.message);
        // say plainly what happens next: cash is proven by its ATM withdrawal; anything else waits for the bank to show it
        const rs = `₹${amount.toLocaleString("en-IN")}`;
        const fromAtm = method === "cash" && dir === "debit" ? (cashPick && cashPick !== "home" ? atms.find((x) => x.t.id === cashPick)?.t : !cashPick ? atm?.t : null) : null;
        toast(method === "cash" && dir === "debit"
          ? fromAtm ? `Saved: ${rs} cash, out of your ${fmtDate(fromAtm.txn_date)} ATM withdrawal. Counted.` : `Saved: ${rs} cash from home. Counted; cash needs no bank proof.`
          : dir === "credit" ? `Saved: ${rs} in, waiting for evidence. It's confirmed when the bank credit shows up; until then it sits in Clarify › Evidence missing.`
          : `Saved: ${rs}, ${line?.name ?? "to clarify"}, waiting for evidence. It's confirmed when your bank alert or statement shows it; until then it sits in Clarify › Evidence missing.`);
      }
      if (owing) {
        const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
        await sb().from("upcoming").insert({ title: `${what.trim() || "Payment"}: you paid ${rs(amount)}, ${owWho.trim()} owes ${rs(owAmount)}`, amount: owAmount, received: 0, direction: "in", counterparty: owWho.trim(), status: "open", source_ref: `split:${Date.now()}` });
        toast(`Also noted: ${owWho.trim()} owes you ${rs(owAmount)}. It's under Clarify › Still owed to you.`);
      }
      reset(); onClose(); refresh(owing ? ["transactions", "upcoming"] : ["transactions"]);
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Quick add">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-3 pb-2">
        <div className="flex gap-2 items-stretch">
          <div className="relative flex-1 min-w-0">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] font-bold text-muted">₹</span>
            <input className="input h-14 text-[22px] font-extrabold pl-9 num" inputMode="decimal" autoFocus placeholder="0" aria-label="Amount" value={amt ? Number(amt.replace(/[^\d.]/g, "") || 0).toLocaleString("en-IN") : ""} onChange={(e) => { setAmt(e.target.value.replace(/[^\d.]/g, "")); setAnswer(null); }} />
          </div>
          <div className="qa-methods" role="radiogroup" aria-label="How you paid">
            {METHODS.map((m) => <button key={m.v} type="button" role="radio" aria-checked={method === m.v} data-on={method === m.v} onClick={() => { setMethod(m.v); setAnswer(null); setCashPick(null); }}>{m.label}</button>)}
          </div>
        </div>
        <div className="flex gap-2">
          <input className="input input-sm flex-1 min-w-0" placeholder={dir === "credit" ? "From whom? (salary, rent from tenant, refund, gift…)" : "What for? (Swiggy, auto, medicines…)"} value={what} onChange={(e) => setWhat(e.target.value)} />
          <input className="input input-sm w-[210px] shrink-0" type="datetime-local" aria-label="When" value={when} max={nowLocal()} onChange={(e) => { setWhen(e.target.value); setAnswer(null); }} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <button type="button" className="chip h-7" data-on={dir === "debit"} onClick={() => setDir("debit")}>Spend</button>
          <button type="button" className="chip h-7" data-on={dir === "credit"} onClick={() => setDir("credit")}>Money in</button>
          {dir === "debit" && (
            <select className="input input-sm h-8 w-auto py-0 text-[12.5px]" aria-label="Budget line" value={line?.id ?? ""} onChange={(e) => setLineId(e.target.value)}>
              <option value="">{line ? line.name : "Kairos will ask (Clarify)"}</option>
              {choices.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
          {!lineId && line && <span className="text-muted">guessed from {known ? "a past payment" : "your words"}</span>}
        </div>
        {dir === "debit" && (owes ? (
          <div className="qa-note">
            <div className="flex items-center justify-between gap-2"><b>Someone owes you part of this</b><button type="button" className="text-[12px] text-muted underline" onClick={() => { setOwes(false); setOwWho(""); setOwAmt(""); }}>Remove</button></div>
            <div className="flex gap-2 mt-2">
              <input className="input input-sm flex-1 min-w-0" placeholder="Who? (Rohan, tenant…)" aria-label="Who owes you" value={owWho} onChange={(e) => setOwWho(e.target.value)} />
              <input className="input input-sm w-[120px] shrink-0 text-right num" inputMode="numeric" placeholder="₹ owed" aria-label="How much they owe" value={owAmt ? Number(owAmt.replace(/[^\d.]/g, "") || 0).toLocaleString("en-IN") : ""} onChange={(e) => setOwAmt(e.target.value.replace(/[^\d.]/g, ""))} />
              {amount > 0 && <button type="button" className="chip h-9 shrink-0" onClick={() => setOwAmt(String(Math.round(amount / 2)))}>Half</button>}
            </div>
          </div>
        ) : (
          <button type="button" className="text-[12.5px] font-semibold t-acc" onClick={() => setOwes(true)}>+ Someone owes me part of this</button>
        ))}

        {/* what Kairos found in the records */}
        {twin && (
          <div className="qa-note">
            <div><b>Already in your records?</b> {twin.channel.toUpperCase()} {fmtDate(twin.txn_date)}: {twin.merchant_raw} · <Money v={twin.amount} /></div>
            <div className="flex gap-2 mt-2">
              <button type="button" className="chip h-8" data-on={answer !== "new"} onClick={() => setAnswer("same")}>Same spend, tag that one</button>
              <button type="button" className="chip h-8" data-on={answer === "new"} onClick={() => setAnswer("new")}>No, this is new</button>
            </div>
          </div>
        )}
        {method === "cash" && dir === "debit" && amount > 0 && (
          <div className="qa-note">
            {atms.length ? (
              <>
                <div><b>Paid from which cash?</b> Kairos links it to the withdrawal, so cash isn&apos;t counted twice.</div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {atms.slice(0, 3).map((x) => <button key={x.t.id} type="button" className="chip h-8" data-on={(cashPick ?? atm?.t.id) === x.t.id} onClick={() => setCashPick(x.t.id)}>{fmtDate(x.t.txn_date)} ATM · <Money v={x.left} /> left</button>)}
                  <button type="button" className="chip h-8" data-on={cashPick === "home"} onClick={() => setCashPick("home")}>Cash I had already</button>
                </div>
                {atm && amount > atm.left && cashPick !== "home" && <div className="text-[12px] t-warn mt-1.5">That&apos;s more than the <Money v={atm.left} /> left from that withdrawal.</div>}
              </>
            ) : <div>No ATM withdrawal in the last 45 days, so this is cash you already had. Recorded as a cash spend.</div>}
          </div>
        )}
        {!twin && method !== "cash" && amount > 0 && dir === "debit" && (
          <div className="qa-note qa-quiet">No bank record for this yet. When the bank mail arrives, Kairos joins the two and counts it once.</div>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-ink2">{d !== null ? <>That&apos;s <b className="t-acc">{timeLabel(d)} of extra work</b>.</> : ""}</span>
          <button className="btn btn-primary h-12 px-6" disabled={!amount || busy}>{busy ? "Saving…" : twin && answer !== "new" ? "Tag it" : "Add"}</button>
        </div>
      </form>
    </Sheet>
  );
}
