"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { addMonths, BUCKET_LABEL, isBudgetBucket, monthLabel, monthOf, timeLabel } from "@/engine/budget";
import type { Transaction } from "@/engine/types";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { fmtDay } from "@/lib/fmt";
import { Money, Pills, Rolling } from "@/ui/kit";

type Flow = "all" | "out" | "in";
const SRC: Record<string, string> = { mail: "Email", statement: "Statement", manual: "Typed", chat: "Chat", receipt: "Receipt", seed: "Seed" };

export default function Ledger({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { refresh, patch, eye } = useStore();
  const months = useMemo(() => Array.from({ length: 7 }, (_, i) => addMonths(k.today, -i).slice(0, 7)), [k.today]);
  const [month, setMonth] = useState(months[0]);
  const [flow, setFlow] = useState<Flow>("all");
  const [bucket, setBucket] = useState<string>("all");
  const [q, setQ] = useState("");

  const rows = k.txns.filter((t) => {
    if (monthOf(t.txn_date) !== month) return false;
    if (flow === "out" && t.direction !== "debit") return false;
    if (flow === "in" && t.direction !== "credit") return false;
    if (bucket !== "all" && k.bucketOf(t) !== bucket) return false;
    if (q) { const s = q.toLowerCase(); if (!(`${t.merchant_raw} ${k.categoryName(t)}`.toLowerCase().includes(s) || String(t.amount).includes(s))) return false; }
    return true;
  });
  const out = rows.filter((t) => t.direction === "debit" && k.bucketOf(t) !== "transfer").reduce((s, t) => s + t.amount, 0);
  const inn = rows.filter((t) => t.direction === "credit" && t.income_source_id).reduce((s, t) => s + t.amount, 0);

  const recat = async (t: Transaction, id: string) => {
    const name = k.lines.find((l) => l.id === id)?.name;
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, category_id: id, needs_sort: false, edited: true } : x)) }));
    await sb().from("transactions").update({ category_id: id, needs_sort: false, edited: true }).eq("id", t.id);
    toast(`Moved to ${name}`);
    refresh(["transactions"]);
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3 rise">
        <div>
          <div className="kicker">Every transaction</div>
          <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Ledger</h1>
        </div>
        <Pills size="sm" value={month} onChange={setMonth} options={months.map((m) => ({ value: m, label: monthLabel(m + "-01").split(" ")[0] }))} />
      </header>

      <div className="card p-3 flex flex-wrap items-center gap-3">
        <Pills size="sm" value={flow} onChange={setFlow} options={[{ value: "all", label: "All" }, { value: "out", label: "Money out" }, { value: "in", label: "Money in" }]} />
        <Pills size="sm" value={bucket} onChange={setBucket} options={[{ value: "all", label: "Every bucket" }, ...(["fixed", "savings", "planned", "living"] as const).map((b) => ({ value: b, label: BUCKET_LABEL[b].split(" ")[0] }))]} />
        <label className="relative flex-1 min-w-[180px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input input-sm pl-9" placeholder="Search payee, category or amount" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="tile"><div className="kicker">Items</div><div className="text-[20px] font-extrabold"><Rolling value={rows.length} format={(n) => String(Math.round(n))} /></div></div>
        <div className="tile tint-living"><div className="kicker">Money out</div><div className="text-[20px] font-extrabold"><Money v={out} roll /></div></div>
        <div className="tile tint-ok"><div className="kicker">Income in</div><div className="text-[20px] font-extrabold"><Money v={inn} roll /></div></div>
      </div>

      {/* desktop table */}
      <div className="card p-2 hidden md:block overflow-x-auto upd" key={month + flow + bucket}>
        <table className="ledger">
          <thead><tr><th>Date</th><th>Payee</th><th>Category</th><th>Bucket</th><th>Source</th><th className="text-right">Amount</th><th className="text-right">In time</th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const b = k.bucketOf(t);
              return (
                <tr key={t.id}>
                  <td className="whitespace-nowrap text-muted">{fmtDay(t.txn_date)}</td>
                  <td className="font-semibold max-w-[260px] truncate">{k.merchantName(t)}{t.needs_sort && <span className="pill p-warn ml-2">to clarify</span>}</td>
                  <td>
                    {t.direction === "debit" && !t.needs_sort ? (
                      <select className="bg-transparent text-[13px] font-semibold outline-none cursor-pointer" value={t.category_id ?? ""} onChange={(e) => recat(t, e.target.value)}>
                        {!k.lines.some((l) => l.id === t.category_id) && <option value={t.category_id ?? ""}>{k.categoryName(t)}</option>}
                        {k.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                    ) : <span className="text-ink2">{t.income_source_id ? k.streams.find((s) => s.id === t.income_source_id)?.label ?? "Income" : k.categoryName(t)}</span>}
                  </td>
                  <td>{isBudgetBucket(b) ? <span className="pill" style={{ background: `color-mix(in oklab, var(--t-${b}) 14%, transparent)`, color: `var(--t-${b})` }}>{BUCKET_LABEL[b].split(" ")[0]}</span> : <span className="pill p-mute">{b === "income" ? "Income" : b === "transfer" ? "Transfer" : "—"}</span>}</td>
                  <td className="text-muted">{SRC[t.source] ?? t.source} · {t.channel.toUpperCase()}</td>
                  <td className={`text-right font-bold num ${t.direction === "credit" ? "t-ok" : ""}`}><Money v={t.direction === "credit" ? t.amount : -t.amount} sign /></td>
                  <td className="text-right text-muted whitespace-nowrap">{t.direction === "debit" && !eye ? timeLabel(k.days(t.amount), { short: true }) : ""}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={7} className="text-center text-muted py-8">Nothing matches.</td></tr>}
          </tbody>
        </table>
      </div>

      {/* phone list */}
      <div className="card p-3 md:hidden upd" key={"m" + month + flow + bucket}>
        {rows.map((t) => (
          <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 border-b last:border-0" style={{ borderColor: "var(--glass-edge)" }}>
            <div className="min-w-0">
              <div className="font-semibold text-[14px] truncate">{k.merchantName(t)}</div>
              <div className="text-[12px] text-muted">{fmtDay(t.txn_date)} · {t.needs_sort ? "to clarify" : k.categoryName(t)} · {SRC[t.source] ?? t.source}</div>
            </div>
            <div className="text-right shrink-0">
              <div className={`font-bold text-[14px] ${t.direction === "credit" ? "t-ok" : ""}`}><Money v={t.direction === "credit" ? t.amount : -t.amount} sign /></div>
              {t.direction === "debit" && <div className="text-[11px] text-muted">{timeLabel(k.days(t.amount), { short: true })}</div>}
            </div>
          </div>
        ))}
        {!rows.length && <p className="text-center text-muted py-6">Nothing matches.</p>}
      </div>
    </div>
  );
}
