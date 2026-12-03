"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Lock, Pencil } from "lucide-react";
import { addDays, adviserCheck, d, fmt, isVariableSpend, monthKey, spanLabel, sumBy } from "@/engine/engine";
import type { Transaction } from "@/engine/types";
import { useModel, type Model } from "@/lib/model";
import { useStore } from "@/lib/store";
import { Money, Pills, Section, Sheet } from "@/ui/kit";
import { sb } from "@/lib/sb";
import { fmtDate } from "./Home";

const TABS = [
  { value: "week", label: "This week" }, { value: "upcoming", label: "Upcoming" }, { value: "spend", label: "Spend" },
  { value: "trends", label: "Trends" }, { value: "ledger", label: "Ledger" }, { value: "leaks", label: "Leaks" }, { value: "plan", label: "Plan" },
];

export default function Insights({ tab, setTab }: { tab: string; setTab: (t: string) => void }) {
  const m = useModel()!;
  return (
    <div className="space-y-4">
      <h1 className="text-[24px] font-bold">Insights</h1>
      <Pills options={TABS} value={tab} onChange={setTab} />
      <div key={tab} className="stagger space-y-4">
        {tab === "week" && <Week m={m} />}
        {tab === "upcoming" && <Upcoming m={m} />}
        {tab === "spend" && <Spend m={m} />}
        {tab === "trends" && <Trends m={m} />}
        {tab === "ledger" && <Ledger m={m} />}
        {tab === "leaks" && <Leaks m={m} />}
        {tab === "plan" && <PlanTab m={m} />}
      </div>
    </div>
  );
}

/* ---------- reusable morphing bar list: bars tween to new widths when the filter changes ---------- */
function BarList({ rows, total, onPick }: { rows: { key: string; value: number; sub?: string }[]; total?: number; onPick?: (k: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <motion.button layout="position" key={r.key} onClick={() => onPick?.(r.key)} className="w-full text-left block" transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}>
          <div className="flex justify-between text-[13px] mb-1">
            <span className="font-semibold truncate pr-2">{r.key}</span>
            <span className="text-ink2 shrink-0"><Money v={r.value} />{total ? <span className="text-muted"> · {Math.round((r.value / total) * 100)}%</span> : null}</span>
          </div>
          <div className="h-2 rounded-full bg-line overflow-hidden">
            <motion.div className="h-full rounded-full bg-accent" style={{ originX: 0 }} initial={false} animate={{ scaleX: r.value / max }} transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }} />
          </div>
          {r.sub && <div className="text-[11px] text-muted mt-0.5">{r.sub}</div>}
        </motion.button>
      ))}
    </div>
  );
}

function Week({ m }: { m: Model }) {
  const { data } = useStore();
  const from = addDays(m.today, -6);
  const list = data!.transactions.filter((t) => t.txn_date >= from && t.direction === "debit" && isVariableSpend(t, m.bucketOf));
  const total = list.reduce((s, t) => s + t.amount, 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const per = days.map((dd) => ({ dd, v: list.filter((t) => t.txn_date === dd).reduce((s, t) => s + t.amount, 0) }));
  const max = Math.max(1, ...per.map((p) => p.v), m.safe?.value ?? 0);
  const allow = m.safe?.value ?? 0;
  return (
    <>
      <Section title="Last 7 days">
        <div className="flex items-baseline gap-3"><div className="serif text-[44px] leading-none"><Money v={total} roll /></div><div className="text-ink2 text-[14px]">spent day-to-day · {spanLabel(m.costInDays(total).value)} of {m.focus?.name}</div></div>
        <div className="relative mt-5 h-36 flex items-end gap-2">
          <div className="absolute left-0 right-0 border-t border-dashed border-gold/70" style={{ bottom: `${(allow / max) * 100}%` }}><span className="absolute right-0 -top-5 text-[10px] text-gold">safe/day</span></div>
          {per.map((p) => (
            <div key={p.dd} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
              <motion.div className={`w-full rounded-t-lg ${p.v > allow ? "bg-warn" : "bg-accent"}`} initial={{ height: 0 }} animate={{ height: `${(p.v / max) * 100}%` }} transition={{ duration: 0.6, ease: [0.23, 1, 0.32, 1] }} />
              <div className="text-[10px] text-muted">{new Date(p.dd + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" })}</div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Biggest this week">
        <TxnList m={m} list={[...list].sort((a, b) => b.amount - a.amount).slice(0, 6)} />
      </Section>
    </>
  );
}

function Upcoming({ m }: { m: Model }) {
  // running money left: start from what's left this cycle, subtract bills as they fall due
  let left = Number(m.safe?.inputs.leftForCycle ?? 0);
  const rows = m.upcoming.map((u) => {
    if (u.kind === "income") left += u.amount; else left -= u.amount;
    return { ...u, left };
  });
  const lowest = rows.reduce<(typeof rows)[number] | null>((lo, r) => (!lo || r.left < lo.left ? r : lo), null);
  return (
    <>
      <Section title="Next 30 days">
        {rows.length === 0 && <p className="text-muted text-[14px]">Nothing due.</p>}
        <div className="divide-y divide-line">
          {rows.map((u, i) => (
            <div key={i} className="flex items-center justify-between py-3">
              <div>
                <div className="font-semibold text-[14px]">{u.label}</div>
                <div className="text-[12px] text-muted">{fmtDate(u.date)} · {u.kind === "income" ? "income" : u.counts_as === "saving" ? "goes to savings" : "bill"}</div>
              </div>
              <div className="text-right">
                <div className={`font-bold ${u.kind === "income" ? "t-ok" : ""}`}><Money v={u.kind === "income" ? u.amount : -u.amount} sign /></div>
                {lowest === u && <div className="text-[11px] t-warn font-semibold">lowest day</div>}
              </div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Next month's plan">
        <Split m={m} />
      </Section>
    </>
  );
}

function Split({ m }: { m: Model }) {
  const s = m.split;
  const parts = [
    { k: "Fixed", v: s.fixed, c: "#C9A0DC" }, { k: "Living", v: s.living, c: "#E2B4D3" }, { k: "Lifestyle", v: s.lifestyle, c: "#F2C26B" },
    { k: "Safety cushion", v: s.cushion, c: "#9FB7E8" }, { k: "Goals", v: s.goals, c: "#8FD6A8" },
  ];
  const tot = parts.reduce((a, p) => a + p.v, 0) || 1;
  return (
    <div>
      <div className="flex h-3 rounded-full overflow-hidden gap-0.5">
        {parts.map((p) => <motion.div key={p.k} style={{ background: p.c }} initial={{ flexGrow: 0 }} animate={{ flexGrow: p.v / tot }} transition={{ duration: 0.6 }} />)}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3">
        {parts.map((p) => (
          <div key={p.k} className="card-soft p-2.5"><div className="text-[11px] text-muted flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: p.c }} />{p.k}</div><div className="font-bold text-[14px]"><Money v={p.v} /></div><div className="text-[11px] text-muted">{Math.round((p.v / tot) * 100)}%</div></div>
        ))}
      </div>
    </div>
  );
}

function Spend({ m }: { m: Model }) {
  const { data } = useStore();
  const [range, setRange] = useState<"month" | "3m" | "6m">("month");
  const [by, setBy] = useState<"category" | "merchant" | "channel">("category");
  const from = range === "month" ? m.month + "-01" : addDays(m.today, range === "3m" ? -91 : -182);
  const list = data!.transactions.filter((t) => t.txn_date >= from && t.direction === "debit" && t.category_id && m.bucketOf(t.category_id) !== "transfer");
  const total = list.reduce((s, t) => s + t.amount, 0);
  const rows = by === "category" ? sumBy(list, m.categoryName, (t) => t.amount)
    : by === "merchant" ? sumBy(list, m.merchantName, (t) => t.amount).slice(0, 12)
    : sumBy(list, (t) => (t.online ? "Online" : "In-store") + " · " + t.channel.toUpperCase(), (t) => t.amount);
  return (
    <Section title="Where it went">
      <div className="flex flex-wrap gap-2 mb-4">
        <Pills size="sm" value={range} onChange={setRange} options={[{ value: "month", label: "This month" }, { value: "3m", label: "3 months" }, { value: "6m", label: "6 months" }]} />
        <Pills size="sm" value={by} onChange={setBy} options={[{ value: "category", label: "Category" }, { value: "merchant", label: "Store" }, { value: "channel", label: "Online vs in-store" }]} />
      </div>
      <div className="text-[13px] text-ink2 mb-3">Total <b className="text-ink"><Money v={total} /></b> · includes bills and EMIs</div>
      <BarList rows={rows.map((r) => ({ ...r, sub: `${spanLabel(m.costInDays(r.value).value)} of ${m.focus?.name ?? "your goal"}` }))} total={total} />
    </Section>
  );
}

function Trends({ m }: { m: Model }) {
  const { data } = useStore();
  const [by, setBy] = useState<"category" | "merchant">("category");
  const [hover, setHover] = useState<string | null>(null);
  const from = addDays(m.today, -7 * 26 + 1);
  const debits = data!.transactions.filter((t) => t.txn_date >= from && isVariableSpend(t, m.bucketOf));
  const byDay = new Map<string, Transaction[]>();
  debits.forEach((t) => { if (!byDay.has(t.txn_date)) byDay.set(t.txn_date, []); byDay.get(t.txn_date)!.push(t); });
  // align to Monday
  const start = addDays(from, -((d(from).getUTCDay() + 6) % 7));
  const weeks = Math.ceil((d(m.today).getTime() - d(start).getTime()) / (7 * 86400000)) + 1;
  const vals = [...byDay.values()].map((l) => l.reduce((s, t) => s + t.amount, 0)).sort((a, b) => a - b);
  const p90 = vals[Math.floor(vals.length * 0.9)] || 1;
  const hv = hover ? byDay.get(hover) ?? [] : [];

  const months = useMemo(() => {
    const ks = [...new Set(debits.map((t) => monthKey(t.txn_date)))].sort();
    return ks.map((k) => ({ k, rows: sumBy(debits.filter((t) => monthKey(t.txn_date) === k), by === "category" ? m.categoryName : m.merchantName, (t) => t.amount) }));
  }, [debits, by, m]);
  const top = sumBy(debits, by === "category" ? m.categoryName : m.merchantName, (t) => t.amount).slice(0, 5).map((r) => r.key);
  const colors = ["#E2B4D3", "#F2C26B", "#8FD6A8", "#9FB7E8", "#FF8A80"];
  const maxMonth = Math.max(1, ...months.map((mm) => mm.rows.reduce((s, r) => s + r.value, 0)));

  return (
    <>
      <Section title="Day-to-day spend, last 6 months">
        <div className="overflow-x-auto no-scrollbar">
          <div className="grid grid-flow-col gap-[3px]" style={{ gridTemplateRows: "repeat(7, 14px)", gridAutoColumns: "14px" }}>
            {Array.from({ length: weeks * 7 }, (_, i) => {
              const day = addDays(start, i);
              if (day > m.today || day < from) return <div key={i} />;
              const v = (byDay.get(day) ?? []).reduce((s, t) => s + t.amount, 0);
              const a = v ? Math.min(1, 0.18 + (v / p90) * 0.82) : 0;
              return <button key={i} onPointerEnter={() => setHover(day)} onClick={() => setHover(day)} className="rounded-[3px] transition-transform duration-150 hover:scale-125" style={{ background: v ? `rgba(226,180,211,${a})` : "var(--soft)", outline: hover === day ? "2px solid var(--gold)" : "none" }} aria-label={day} />;
            })}
          </div>
        </div>
        <div className="card-soft p-3 mt-4 min-h-[76px]">
          {hover ? (
            <>
              <div className="flex justify-between text-[13px]"><b>{fmtDate(hover)}</b><b><Money v={hv.reduce((s, t) => s + t.amount, 0)} /></b></div>
              <div className="text-[12px] text-ink2 mt-1">{hv.sort((a, b) => b.amount - a.amount).slice(0, 3).map((t) => `${m.merchantName(t)} ₹${fmt(t.amount)}`).join(" · ") || "No spends"}</div>
            </>
          ) : <div className="text-[13px] text-muted">Hover or tap a day to see the amount and top spends.</div>}
        </div>
      </Section>
      <Section title="Month over month" action={<Pills size="sm" value={by} onChange={setBy} options={[{ value: "category", label: "Category" }, { value: "merchant", label: "Store" }]} />}>
        <div className="flex items-end gap-3 h-48">
          {months.map((mm) => {
            const tot = mm.rows.reduce((s, r) => s + r.value, 0);
            const other = tot - mm.rows.filter((r) => top.includes(r.key)).reduce((s, r) => s + r.value, 0);
            return (
              <div key={mm.k} className="flex-1 flex flex-col items-center h-full justify-end gap-1">
                <div className="text-[10px] text-muted num"><Money v={tot} short /></div>
                <motion.div className="w-full max-w-12 flex flex-col-reverse rounded-lg overflow-hidden" initial={false} animate={{ height: `${(tot / maxMonth) * 80}%` }} transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}>
                  {top.map((k, i) => { const v = mm.rows.find((r) => r.key === k)?.value ?? 0; return <motion.div key={k} initial={false} animate={{ flexGrow: v }} style={{ background: colors[i] }} transition={{ duration: 0.5 }} />; })}
                  <motion.div initial={false} animate={{ flexGrow: other }} style={{ background: "var(--line)" }} transition={{ duration: 0.5 }} />
                </motion.div>
                <div className="text-[10px] text-muted">{new Date(mm.k + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 mt-3 text-[11px] text-ink2">
          {top.map((k, i) => <span key={k} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: colors[i] }} />{k}</span>)}
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-line" />Other</span>
        </div>
      </Section>
    </>
  );
}

export function TxnList({ m, list, onEdit }: { m: Model; list: Transaction[]; onEdit?: (t: Transaction) => void }) {
  return (
    <div className="divide-y divide-line">
      {list.map((t) => (
        <button key={t.id} onClick={() => onEdit?.(t)} className="w-full flex items-center justify-between py-2.5 text-left">
          <div className="min-w-0 pr-3">
            <div className="font-semibold text-[14px] truncate">{m.merchantName(t)} {t.edited && <span className="text-[10px] text-gold align-middle ml-1">edited</span>}</div>
            <div className="text-[12px] text-muted truncate">{fmtDate(t.txn_date)} · {m.categoryName(t)} · {t.source === "mail" ? "from mail" : t.source}{t.channel ? ` · ${t.channel.toUpperCase()}` : ""}</div>
          </div>
          <div className={`font-bold shrink-0 ${t.direction === "credit" ? "t-ok" : ""}`}><Money v={t.direction === "credit" ? t.amount : -t.amount} sign /></div>
        </button>
      ))}
    </div>
  );
}

function Ledger({ m }: { m: Model }) {
  const { data, refresh } = useStore();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Transaction | null>(null);
  const months = [...new Set(data!.transactions.map((t) => monthKey(t.txn_date)))].sort().reverse();
  const [mo, setMo] = useState(months[0] ?? m.month);
  const list = data!.transactions.filter((t) => monthKey(t.txn_date) === mo && (!q || (m.merchantName(t) + " " + m.categoryName(t) + " " + (t.merchant_raw ?? "")).toLowerCase().includes(q.toLowerCase())));
  const frozen = mo < m.month;
  return (
    <Section title="Ledger" action={frozen ? <span className="text-[11px] text-muted flex items-center gap-1"><Lock size={12} /> closed month · edits are logged</span> : null}>
      <div className="flex gap-2 mb-3 overflow-x-auto no-scrollbar">
        {months.map((k) => <button key={k} className="chip shrink-0" data-on={k === mo} onClick={() => setMo(k)}>{new Date(k + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" })}</button>)}
      </div>
      <input className="input mb-2" placeholder="Search store or category" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="text-[12px] text-muted mb-1">{list.length} entries · tap one to recategorise</div>
      <TxnList m={m} list={list} onEdit={setEdit} />
      {edit && <EditTxn m={m} t={edit} onClose={() => { setEdit(null); refresh(["transactions", "merchants"]); }} />}
    </Section>
  );
}

function EditTxn({ m, t, onClose }: { m: Model; t: Transaction; onClose: () => void }) {
  const { data } = useStore();
  const [cat, setCat] = useState(t.category_id);
  const save = async () => {
    await sb().from("transactions").update({ category_id: cat, needs_sort: false }).eq("id", t.id);
    if (t.merchant_id) await sb().from("merchants").update({ default_category_id: cat }).eq("id", t.merchant_id);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={<><Pencil size={15} className="inline mr-1" /> {m.merchantName(t)} · <Money v={t.amount} /></>}>
      <div className="flex flex-wrap gap-2 pb-4">
        {data!.categories.filter((c) => c.bucket !== "income" || t.direction === "credit").map((c) => <button key={c.id} className="chip" data-on={c.id === cat} onClick={() => setCat(c.id)}>{c.name}</button>)}
      </div>
      <button className="btn btn-primary w-full" onClick={save}>Save · remember for {m.merchantName(t)}</button>
    </Sheet>
  );
}

function Leaks({ m }: { m: Model }) {
  const total = m.leaks.filter((l) => l.kind !== "price_rise").reduce((s, l) => s + l.monthly, 0);
  return (
    <>
      <Section title="Small leaks, big time">
        <div className="serif text-[40px] leading-none"><Money v={total} /> <span className="text-[22px] text-ink2">a month</span></div>
        <p className="text-[14px] text-ink2 mt-2">That's <b className="t-warn">{spanLabel(m.costInDays(total).value)}</b> of {m.focus?.name} every month, or <b className="t-warn">{spanLabel(m.costInDays(total * 12).value)}</b> a year.</p>
      </Section>
      <Section title="What we found">
        <div className="divide-y divide-line">
          {m.leaks.map((l, i) => (
            <div key={i} className="py-3 flex items-center justify-between">
              <div>
                <div className="font-semibold text-[14px]">{l.merchant}</div>
                <div className="text-[12px] text-muted">{l.kind === "subscription" ? "Subscription" : l.kind === "price_rise" ? "Price went up" : "Repeat small spends"} · {l.detail}</div>
              </div>
              <div className="text-right"><div className="font-bold"><Money v={l.monthly} />/mo</div><div className="text-[12px] t-warn">{spanLabel(l.daysPerMonth)} a month</div></div>
            </div>
          ))}
          {m.leaks.length === 0 && <p className="text-muted text-[14px]">No leaks found. Nice.</p>}
        </div>
      </Section>
    </>
  );
}

function PlanTab({ m }: { m: Model }) {
  const { data } = useStore();
  const locked = data!.plans.filter((p) => p.locked_at).sort((a, b) => b.version - a.version);
  return (
    <>
      <Section title={<span className="flex items-center gap-1.5"><Lock size={13} /> Plan v{m.plan?.version ?? "—"} · locked</span>} action={<span className="text-[12px] text-muted">from {fmtDate(m.plan?.effective_from ?? null)}</span>}>
        <Split m={m} />
        <p className="text-[13px] text-ink2 mt-3">{String(m.plan?.assumptions?.explanation ?? "")}</p>
      </Section>
      <Section title="Adviser check">
        <div className="space-y-3">
          {m.goalStates.map((g) => {
            const a = adviserCheck({ ...g.goal, already_saved: g.saved }, g.monthly, m.today, m.split.lifestyle);
            return (
              <div key={g.goal.id} className="card-soft p-3">
                <div className="flex justify-between"><b className="text-[14px]">{g.goal.name}</b><span className={`text-[12px] font-bold ${a.kind === "short" ? "t-warn" : "t-ok"}`}>{a.kind === "over" ? "Ahead" : a.kind === "on_track" ? "On track" : "Short"}</span></div>
                <p className="text-[13px] text-ink2 mt-1">{a.message}</p>
                {a.levers.length > 0 && <ul className="mt-2 space-y-1">{a.levers.map((l) => <li key={l.label} className="text-[12px]"><b>{l.label}:</b> <span className="text-ink2">{l.detail}</span></li>)}</ul>}
                <p className="text-[11px] text-muted mt-2">{a.assumptions} Kairos suggests amounts and kinds of saving, never a specific fund or share.</p>
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Versions">
        {locked.map((p) => <div key={p.id} className="flex justify-between py-2 text-[14px] border-b border-line last:border-0"><span>Plan v{p.version}</span><span className="text-muted">from {fmtDate(p.effective_from)}</span></div>)}
        <p className="text-[12px] text-muted mt-2">Edit the plan from Me → Edit plan. Each change previews its effect and saves as a new version from this month; past months keep the plan they were scored on.</p>
      </Section>
    </>
  );
}
