"use client";
/* Ledger: every rupee Kairos knows about, in or out. Pick one month or several, narrow by flow, bucket, category,
   how it was paid and where the record came from; open a row for the full record; download what is on screen. */
import { useMemo, useState } from "react";
import { ChevronDown, Download, Search, SlidersHorizontal } from "lucide-react";
import { addMonths, BUCKET_LABEL, inr, isBudgetBucket, monthLabel, monthOf, timeLabel } from "@/engine/budget";
import type { Transaction } from "@/engine/types";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { fmtDay } from "@/lib/fmt";
import { Field, FilterBar, Money, Pills, Rolling, soft } from "@/ui/kit";

type Flow = "all" | "out" | "in";
type SortKey = "date" | "amount" | "payee";
const SRC: Record<string, string> = { mail: "Email", statement: "Statement", manual: "Typed in", chat: "Chat", receipt: "Receipt", seed: "Sample" };
const CH: Record<string, string> = { upi: "UPI", card: "Card", cash: "Cash", netbanking: "Net banking", nach: "Auto-debit", atm: "ATM", other: "Other" };
const PAGE = 150;

export default function Ledger({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { refresh, patch, eye } = useStore();
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => addMonths(k.today, -i).slice(0, 7)).filter((m) => (k.txns as Transaction[]).some((t) => monthOf(t.txn_date) === m) || m === k.month), [k.today, k.txns, k.month]);
  const [picked, setPicked] = useState<string[]>([months[0]]);
  const [flow, setFlow] = useState<Flow>("all");
  const [bucket, setBucket] = useState<string>("all");
  const [cat, setCat] = useState("");
  const [chan, setChan] = useState("");
  const [src, setSrc] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<[SortKey, 1 | -1]>(["date", -1]);
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [showF, setShowF] = useState(false);   // phones: the filters fold away

  const toggle = (m: string) => soft(() => { setLimit(PAGE); setPicked((p) => (p.includes(m) ? (p.length > 1 ? p.filter((x) => x !== m) : p) : [...p, m])); });
  const quick = (n: number | "all") => soft(() => { setLimit(PAGE); setPicked(n === "all" ? months : months.slice(0, n)); });
  const isSample = (t: Transaction) => t.is_demo || t.source === "seed";
  const sourceOf = (t: Transaction) => (isSample(t) ? "Sample" : SRC[t.source] ?? t.source);

  const all = useMemo(() => (k.txns as Transaction[]).filter((t) => picked.includes(monthOf(t.txn_date))), [k.txns, picked]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = all.filter((t) => {
      if (flow === "out" && t.direction !== "debit") return false;
      if (flow === "in" && t.direction !== "credit") return false;
      if (bucket !== "all" && k.bucketOf(t) !== bucket) return false;
      if (cat && (t.category_id ?? "") !== cat) return false;
      if (chan && t.channel !== chan) return false;
      if (src && sourceOf(t) !== src) return false;
      if (s && !(`${t.merchant_raw} ${k.merchantName(t)} ${k.categoryName(t)} ${t.note ?? ""}`.toLowerCase().includes(s) || String(t.amount).includes(s.replace(/[₹,\s]/g, "")))) return false;
      return true;
    });
    const [key, dir] = sort;
    return out.sort((a, b) => dir * (key === "date" ? a.txn_date.localeCompare(b.txn_date) : key === "amount" ? a.amount - b.amount : k.merchantName(a).localeCompare(k.merchantName(b))) || b.txn_date.localeCompare(a.txn_date));
  }, [all, flow, bucket, cat, chan, src, q, sort, k]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtersOn = [flow !== "all", bucket !== "all", cat, chan, src].filter(Boolean).length;
  const isSpend = (t: Transaction) => t.direction === "debit" && !["transfer", "savings"].includes(k.bucketOf(t));
  const spent = rows.filter(isSpend).reduce((s, t) => s + t.amount, 0);
  const saved = rows.filter((t) => t.direction === "debit" && k.bucketOf(t) === "savings").reduce((s, t) => s + t.amount, 0);
  const inn = rows.filter((t) => t.direction === "credit" && t.income_source_id).reduce((s, t) => s + t.amount, 0);
  const moved = rows.filter((t) => k.bucketOf(t) === "transfer" || (t.direction === "credit" && !t.income_source_id)).reduce((s, t) => s + t.amount, 0);
  const channels = [...new Set(all.map((t) => t.channel))].filter(Boolean);
  const sources = [...new Set(all.map(sourceOf))];
  const cats = [...new Map(all.filter((t) => t.category_id).map((t) => [t.category_id!, k.categoryName(t)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const span = picked.length === 1 ? monthLabel(picked[0] + "-01") : picked.length === months.length ? `All ${months.length} months` : `${picked.length} months`;

  const recat = async (t: Transaction, id: string) => {
    const name = k.lines.find((l) => l.id === id)?.name;
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, category_id: id, needs_sort: false, edited: true } : x)) }));
    const { error } = await sb().from("transactions").update({ category_id: id, needs_sort: false, edited: true }).eq("id", t.id);
    toast(error ? error.message : `Moved to ${name}`);
    if (error) refresh(["transactions"]); // the row was already changed on screen; re-read only if the save failed
  };
  const saveNote = async (t: Transaction, note: string) => {
    if ((t.note ?? "") === note.trim()) return;
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, note: note.trim() || null } : x)) }));
    const { error } = await sb().from("transactions").update({ note: note.trim() || null }).eq("id", t.id);
    toast(error ? error.message : "Note saved");
  };
  const download = () => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Date", "Payee", "Bank text", "Category", "Bucket", "Paid by", "Record from", "Direction", "Amount", "Note"];
    const lines = rows.map((t) => [t.txn_date, k.merchantName(t), t.merchant_raw, t.needs_sort ? "To clarify" : k.categoryName(t), k.bucketOf(t), CH[t.channel] ?? t.channel, sourceOf(t), t.direction === "credit" ? "in" : "out", t.amount, t.note].map(esc).join(","));
    const url = URL.createObjectURL(new Blob([[head.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `Kairos ledger ${picked.length === 1 ? picked[0] : `${picked[picked.length - 1]} to ${picked[0]}`}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const th = (key: SortKey, label: string, right = false) => (
    <th className={right ? "text-right" : ""}><button className={`heat-th ${sort[0] === key ? "on" : ""}`} onClick={() => setSort(([k0, d]) => (k0 === key ? [key, (d * -1) as 1 | -1] : [key, key === "payee" ? 1 : -1]))}>{label}{sort[0] === key ? (sort[1] === -1 ? " ▾" : " ▴") : ""}</button></th>
  );
  const bucketPill = (t: Transaction) => { const b = k.bucketOf(t); return isBudgetBucket(b) ? <span className="pill" style={{ background: `color-mix(in oklab, var(--t-${b}) 14%, transparent)`, color: `var(--t-${b})` }}>{BUCKET_LABEL[b].split(" ")[0]}</span> : <span className="pill p-mute">{b === "income" ? "Income" : b === "transfer" ? "Transfer" : "To clarify"}</span>; };
  const shown = rows.slice(0, limit);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3 rise">
        <div>
          <div className="kicker">Every transaction · {span}</div>
          <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Ledger</h1>
        </div>
        <button className="btn btn-ghost h-10" onClick={download} disabled={!rows.length}><Download size={15} /> Download these {rows.length} as CSV</button>
      </header>

      <section className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="label">Months · tap to add or remove</div>
          {/* search lives up here, beside the months, so the filter bar stays one row */}
          <label className="relative block w-full sm:w-[260px] order-last sm:order-none sm:ml-auto">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input input-sm pl-9" placeholder="Search payee, note, amount" aria-label="Search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
          </label>
          <div className="flex gap-1.5">{([[1, "This month"], [3, "Last 3"], [6, "Last 6"], ["all", "All"]] as [number | "all", string][]).filter(([n]) => n === "all" || n <= months.length).map(([n, l]) => <button key={l} className="chip h-7" data-on={n === "all" ? picked.length === months.length && months.length > 1 : picked.length === n && months.slice(0, n as number).every((m) => picked.includes(m))} onClick={() => quick(n)}>{l}</button>)}</div>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {[...months].reverse().map((m) => <button key={m} className="chip" aria-pressed={picked.includes(m)} data-on={picked.includes(m)} onClick={() => toggle(m)}>{monthLabel(m + "-01").split(" ")[0].slice(0, 3)} {m.slice(2, 4)}</button>)}
        </div>
      </section>

      <button className="md:hidden btn btn-ghost h-10 w-full justify-between" aria-expanded={showF} onClick={() => setShowF((v) => !v)}>
        <span className="flex items-center gap-2"><SlidersHorizontal size={15} /> Filters{filtersOn ? <span className="pill p-warn">{filtersOn} on</span> : null}</span>
        <ChevronDown size={16} className={`transition-transform ${showF ? "rotate-180" : ""}`} />
      </button>
      <FilterBar className={showF ? "" : "fold-m"}>
        <Field label="Flow"><Pills size="sm" value={flow} onChange={(v) => { setFlow(v); setLimit(PAGE); }} options={[{ value: "all", label: "All" }, { value: "out", label: "Money out" }, { value: "in", label: "Money in" }]} /></Field>
        <Field label="Bucket"><Pills size="sm" value={bucket} onChange={(v) => { setBucket(v); setLimit(PAGE); }} options={[{ value: "all", label: "Every bucket" }, ...(["fixed", "savings", "planned", "living"] as const).map((b) => ({ value: b, label: BUCKET_LABEL[b].split(" ")[0] }))]} /></Field>
        <Field label="Category"><select className="input input-sm min-w-[150px]" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">Every category</option>{cats.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
        <Field label="Paid by"><select className="input input-sm min-w-[120px]" value={chan} onChange={(e) => setChan(e.target.value)} aria-label="Paid by"><option value="">Any way</option>{channels.map((c) => <option key={c} value={c}>{CH[c] ?? c}</option>)}</select></Field>
        <Field label="Record from"><select className="input input-sm min-w-[120px]" value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Record from"><option value="">Anywhere</option>{sources.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
      </FilterBar>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="tile"><div className="kicker">Items</div><div className="text-[20px] font-extrabold"><Rolling value={rows.length} format={(n) => String(Math.round(n))} /></div><div className="text-[11.5px] text-muted">of {all.length} in {span.toLowerCase()}</div></div>
        <div className="tile tint-living"><div className="kicker">Spent</div><div className="text-[20px] font-extrabold"><Money v={spent} roll /></div><div className="text-[11.5px] text-muted">{timeLabel(k.days(spent))} of work</div></div>
        <div className="tile tint-savings"><div className="kicker">Moved to savings</div><div className="text-[20px] font-extrabold"><Money v={saved} roll /></div><div className="text-[11.5px] text-muted">not counted as spend</div></div>
        <div className="tile tint-ok"><div className="kicker">Income in</div><div className="text-[20px] font-extrabold"><Money v={inn} roll /></div><div className="text-[11.5px] text-muted">from your income streams</div></div>
        <div className="tile col-span-2 lg:col-span-1"><div className="kicker">Transfers and other credits</div><div className="text-[20px] font-extrabold"><Money v={moved} roll /></div><div className="text-[11.5px] text-muted">own transfers, ATM cash, refunds</div></div>
      </div>

      {/* desktop table */}
      <div className="card p-2 hidden md:block overflow-x-auto">
        <table className="ledger">
          <thead><tr>{th("date", "Date")}{th("payee", "Payee")}<th>Category</th><th>Bucket</th><th>Paid by</th><th>Record from</th>{th("amount", "Amount", true)}<th className="text-right">In time</th><th aria-label="Details" /></tr></thead>
          <tbody>
            {shown.map((t) => (
              <Row key={t.id} t={t} open={open === t.id} onOpen={() => setOpen(open === t.id ? null : t.id)} onRecat={recat} onNote={saveNote} sample={isSample(t)} sourceLabel={sourceOf(t)} bucket={bucketPill(t)} eye={eye} />
            ))}
            {!rows.length && <tr><td colSpan={9} className="text-center text-muted py-8">Nothing matches. Add a month or loosen a filter.</td></tr>}
          </tbody>
        </table>
        {rows.length > limit && <div className="text-center py-3"><button className="chip" onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more · {rows.length - limit} left</button></div>}
      </div>

      {/* phone list */}
      <div className="card p-3 md:hidden">
        {shown.map((t) => (
          <button key={t.id} onClick={() => setOpen(open === t.id ? null : t.id)} className="w-full text-left py-2.5 border-b last:border-0" style={{ borderColor: "var(--glass-edge)" }}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-[14px] truncate">{k.merchantName(t)}</div>
                <div className="text-[12px] text-muted truncate">{fmtDay(t.txn_date)} · {t.needs_sort ? "to clarify" : k.categoryName(t)} · {CH[t.channel] ?? t.channel}</div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-bold text-[14px] ${t.direction === "credit" ? "t-ok" : ""}`}><Money v={t.direction === "credit" ? t.amount : -t.amount} sign /></div>
                {isSpend(t) && <div className="text-[11px] text-muted">{timeLabel(k.days(t.amount), { short: true })}</div>}
              </div>
            </div>
            {open === t.id && <div className="mt-2 text-[12px] text-ink2 space-y-0.5"><div><span className="text-muted">Bank text:</span> {t.merchant_raw || "—"}</div><div><span className="text-muted">Record from:</span> {sourceOf(t)}{isSample(t) ? " (made-up sample)" : ""}</div>{t.note && <div><span className="text-muted">Note:</span> {t.note}</div>}</div>}
          </button>
        ))}
        {!rows.length && <p className="text-center text-muted py-6">Nothing matches. Add a month or loosen a filter.</p>}
        {rows.length > limit && <div className="text-center pt-3"><button className="chip" onClick={() => setLimit((l) => l + PAGE)}>Show more · {rows.length - limit} left</button></div>}
      </div>
    </div>
  );
}

function Row({ t, open, onOpen, onRecat, onNote, sample, sourceLabel, bucket, eye }: { t: Transaction; open: boolean; onOpen: () => void; onRecat: (t: Transaction, id: string) => void; onNote: (t: Transaction, note: string) => void; sample: boolean; sourceLabel: string; bucket: React.ReactNode; eye: boolean }) {
  const k = useKairos()!;
  const [note, setNote] = useState(t.note ?? "");
  const spend = t.direction === "debit" && !["transfer", "savings"].includes(k.bucketOf(t));
  const from = t.cash_from ? (k.txns as Transaction[]).find((x) => x.id === t.cash_from) : null;
  return (
    <>
      <tr className={open ? "led-open" : ""}>
        <td className="whitespace-nowrap text-muted">{fmtDay(t.txn_date)}</td>
        <td className="font-semibold max-w-[280px]"><div className="truncate">{k.merchantName(t)}{t.needs_sort && <span className="pill p-warn ml-2">to clarify</span>}{t.dup_of && <span className="pill p-warn ml-2" title="Looks like an earlier payment. Settle it in Clarify.">possible duplicate</span>}</div></td>
        <td>
          {t.direction === "debit" && !t.needs_sort ? (
            <select className="bg-transparent text-[13px] font-semibold outline-none cursor-pointer max-w-[170px]" value={t.category_id ?? ""} onChange={(e) => onRecat(t, e.target.value)} aria-label="Category">
              {!k.lines.some((l) => l.id === t.category_id) && <option value={t.category_id ?? ""}>{k.categoryName(t)}</option>}
              {k.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          ) : <span className="text-ink2">{t.income_source_id ? k.streams.find((s) => s.id === t.income_source_id)?.label ?? "Income" : k.categoryName(t)}</span>}
        </td>
        <td>{bucket}</td>
        <td className="text-ink2 whitespace-nowrap">{CH[t.channel] ?? t.channel}{t.online ? <span className="text-muted"> · online</span> : null}</td>
        <td className="whitespace-nowrap">{sample ? <span className="pill p-mute" title="Made-up sample data, loaded from Settings">Sample</span> : <span className="text-muted">{sourceLabel}</span>}</td>
        <td className={`text-right font-bold num whitespace-nowrap ${t.direction === "credit" ? "t-ok" : ""}`}><Money v={t.direction === "credit" ? t.amount : -t.amount} sign /></td>
        <td className="text-right text-muted whitespace-nowrap">{spend && !eye ? timeLabel(k.days(t.amount), { short: true }) : ""}</td>
        <td className="text-right"><button className="w-7 h-7 grid place-items-center rounded-full hover:bg-black/5" aria-label={open ? "Hide details" : "Show details"} aria-expanded={open} onClick={onOpen}><ChevronDown size={15} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .2s var(--ease-out)" }} /></button></td>
      </tr>
      {open && (
        <tr className="led-detail"><td colSpan={9}>
          <div className="grid gap-x-8 gap-y-2 md:grid-cols-[1.3fr_1fr_1.2fr] text-[12.5px] py-1">
            <div><div className="label">As the bank or shop wrote it</div><div className="text-ink2 break-words">{t.merchant_raw || "—"}</div></div>
            <div className="space-y-0.5">
              <div><span className="text-muted">Record from:</span> {sourceLabel}{sample ? " (made-up sample)" : ""}{t.origin === "order" ? " · order email" : t.origin === "manual" ? " · quick add" : ""}</div>
              <div><span className="text-muted">Counts as:</span> {t.direction === "credit" ? (t.income_source_id ? "income" : "money in, not income") : k.bucketOf(t) === "transfer" ? "your own transfer, not spend" : k.bucketOf(t) === "savings" ? "saving, not spend" : `spend · ${inr(t.amount)} is ${timeLabel(k.days(t.amount))} of work`}</div>
              {t.bank_ref && <div><span className="text-muted">Bank reference:</span> {t.bank_ref}</div>}
              {from && <div><span className="text-muted">Cash from:</span> {k.merchantName(from)} on {fmtDay(from.txn_date)}</div>}
              {t.edited && <div className="text-muted">Category changed by you</div>}
            </div>
            <label className="block"><span className="label">Your note</span>
              <input className="input input-sm mt-1" placeholder="Add a note, e.g. school fees for term 2" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => onNote(t, note)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            </label>
          </div>
        </td></tr>
      )}
    </>
  );
}
