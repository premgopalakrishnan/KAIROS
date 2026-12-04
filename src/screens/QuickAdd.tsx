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

export default function QuickAdd({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos();
  const { refresh } = useStore();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (!k) return null;
  const p = parseLine(text, k.today);
  const line = p.direction === "debit" ? lineFor(p.category, k.lines) : null;
  const d = p.amount && p.direction === "debit" ? k.days(p.amount) : null;

  const save = async () => {
    setBusy(true);
    const r = await recordLine(text, k);
    setBusy(false);
    if (r.ok) { toast(r.reply); setText(""); onClose(); refresh(["transactions"]); } else toast(r.reply);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Quick add">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-3 pb-2">
        <input className="input h-14 text-[18px]" autoFocus placeholder='"250 auto cash" or "groceries 1,800"' value={text} onChange={(e) => setText(e.target.value)} />
        <div className="card-soft p-3 min-h-[64px] text-[14px]">
          {p.amount ? (
            <div className="flex flex-wrap gap-x-2 gap-y-1.5 items-center">
              <b className="text-[18px] mr-1"><Money v={p.amount} /></b>
              <span className="pill p-acc">{p.direction === "credit" ? "Money in" : "Spend"}</span>
              <span className="pill p-mute">{line?.name ?? "To clarify"}</span>
              <span className="pill p-mute">{p.channel.toUpperCase()}</span>
              <span className="text-muted text-[12px]">{fmtDate(p.date ?? k.today)}</span>
              {d !== null && <div className="w-full text-ink2 mt-1">That is <b className="t-acc">{timeLabel(d)} of extra work</b>.</div>}
            </div>
          ) : <span className="text-muted">One line is enough. Amount, what, and how you paid.</span>}
        </div>
        <button className="btn btn-primary w-full h-12" disabled={!p.amount || busy}>{busy ? "Saving…" : "Add"}</button>
      </form>
    </Sheet>
  );
}
