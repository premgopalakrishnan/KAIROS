"use client";
import { useState } from "react";
import { spanLabel } from "@/engine/engine";
import { parseLine } from "@/lib/parse";
import { todayIST, useModel } from "@/lib/model";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Money, Sheet } from "@/ui/kit";
import { fmtDate } from "./Home";

/** Records one line as a transaction. Returns the one-line reply Kairos shows. */
export async function recordLine(text: string, ctx: { categories: { id: string; name: string }[]; costInDays: (n: number) => number | null; focusName?: string }) {
  const p = parseLine(text, todayIST());
  if (!p.amount) return { ok: false as const, reply: "How much was it?" };
  const cat = ctx.categories.find((c) => c.name === p.category);
  const { error } = await sb().from("transactions").insert({
    txn_date: p.date, amount: p.amount, direction: p.direction, merchant_raw: p.merchant, category_id: cat?.id ?? null,
    channel: p.channel, online: p.channel !== "cash", source: "manual", confidence: cat ? 0.9 : 0.5, needs_sort: !cat,
  });
  if (error) return { ok: false as const, reply: error.message };
  const cost = p.direction === "debit" ? ctx.costInDays(p.amount) : null;
  const reply = p.direction === "credit"
    ? `Noted: ₹${p.amount.toLocaleString("en-IN")} in, ${p.category ?? "income"}.`
    : `Noted: ₹${p.amount.toLocaleString("en-IN")}, ${p.category ?? "to sort"}${cost ? `, ${spanLabel(cost)} off ${ctx.focusName}` : ""}.`;
  return { ok: true as const, reply, parsed: p };
}

export default function QuickAdd({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const m = useModel();
  const { data, refresh } = useStore();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (!m || !data) return null;
  const p = parseLine(text, m.today);
  const cost = p.amount && p.direction === "debit" ? m.costInDays(p.amount).value : null;

  const save = async () => {
    setBusy(true);
    const r = await recordLine(text, { categories: data.categories, costInDays: (n) => m.costInDays(n).value, focusName: m.focus?.name });
    setBusy(false);
    if (r.ok) { toast(r.reply); setText(""); onClose(); refresh(["transactions"]); } else toast(r.reply);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Quick add">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-3 pb-2">
        <input className="input h-14 text-[18px]" autoFocus placeholder='"250 auto cash" or "salary 1.2L"' value={text} onChange={(e) => setText(e.target.value)} />
        <div className="card-soft p-3 min-h-[64px] text-[14px]">
          {p.amount ? (
            <div className="flex flex-wrap gap-x-3 gap-y-1 items-center">
              <b className="text-[18px]"><Money v={p.amount} /></b>
              <span className="chip h-7">{p.direction === "credit" ? "Money in" : "Spend"}</span>
              <span className="chip h-7">{p.category ?? "Unsorted"}</span>
              <span className="chip h-7">{p.channel.toUpperCase()}</span>
              <span className="text-muted">{fmtDate(p.date)}</span>
              {cost !== null && <div className="w-full text-ink2 mt-1">Costs <b className="t-warn">{spanLabel(cost)}</b> of {m.focus?.name}.</div>}
            </div>
          ) : <span className="text-muted">One line is enough. Amount, what, and how you paid.</span>}
        </div>
        <button className="btn btn-primary w-full h-12" disabled={!p.amount || busy}>{busy ? "Saving…" : "Add"}</button>
      </form>
    </Sheet>
  );
}
