"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { BUCKET_HINT, BUCKET_LABEL, BUCKETS, inr, monthlyShare, monthName, type BudgetBucket } from "@/engine/budget";
import type { Category, IncomeSource } from "@/engine/types";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Money, pf } from "@/ui/kit";
import { GoalCard, GoalCoach } from "./Goal";
import { futureValue } from "@/engine/goal";
import Me from "./Me";

const KINDS = [["salary", "Salary"], ["rent", "Rent"], ["business", "Business"], ["freelance", "Freelance"], ["interest", "Interest"], ["dividend", "Dividend"], ["other", "Other"]] as const;
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;

export default function Configure({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh } = useStore();
  const [coach, setCoach] = useState(false);
  const allocated = BUCKETS.reduce((s, b) => s + k.totals[b], 0);
  const free = k.income.value - allocated;

  const addStream = async () => {
    const { error } = await sb().from("income_sources").insert({ kind: "other", label: "New income", amount_monthly: 0, payday: 1, varies: false, sort: k.streams.length });
    if (error) toast(error.message); else refresh(["incomes"]);
  };
  const addLine = async (b: BudgetBucket) => {
    const base = b === "planned" ? "New planned extra" : "New category";
    let name = base, i = 2;
    while (k.lines.some((l) => l.name.toLowerCase() === name.toLowerCase())) name = `${base} ${i++}`;
    const { error } = await sb().from("categories").insert({ name, bucket: b, monthly_target: 0, annual_amount: b === "planned" ? 0 : null, due_month: b === "planned" ? 12 : null, sort: 100 + k.lines.length });
    if (error) toast(error.message); else refresh(["categories"]);
  };

  return (
    <div className="space-y-4">

      <ProfileCard toast={toast} />

      <GrowthCard toast={toast} />

      {k.on("goal") && <div><GoalCard onCoach={() => setCoach(true)} /><GoalCoach open={coach} onClose={() => setCoach(false)} toast={toast} /></div>}

      {/* income streams */}
      <section className="card p-4">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <h2 className="text-[15px] font-extrabold">Income streams</h2>
            <p className="text-[12.5px] text-muted">Every stream here is counted as income. Kairos asks about any other money that comes in, and tells you when an expected amount hasn&apos;t arrived.</p>
          </div>
          <button className="btn btn-primary h-9 px-3 shrink-0" onClick={addStream}><Plus size={15} /> Add stream</button>
        </div>
        <div className="space-y-2 mt-3">
          {k.streams.map((s) => <StreamRow key={s.id} s={s} toast={toast} />)}
          {!k.streams.length && <p className="text-[13px] text-muted">No income streams yet. Add your salary, rent or anything else that comes in each month.</p>}
        </div>
        <div className="flex justify-between text-[13px] mt-3 pt-3 border-t" style={{ borderColor: "var(--glass-edge)" }}>
          <span className="text-muted">Expected each month</span><b><Money v={k.income.value} roll /></b>
        </div>
      </section>

      {/* budget */}
      <section className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-extrabold">Budget: four buckets</h2>
            <p className="text-[12.5px] text-muted">Every category has its own monthly target. A planned extra has a yearly amount and a month; Kairos parks a twelfth of it each month.</p>
          </div>
          <span className={`pill ${free < 0 ? "p-bad" : "p-ok"}`}>{free < 0 ? `${inr(-free)} over income` : `${inr(free)} not allocated`}</span>
        </div>
        {/* the money there is to give out: income against what the buckets already take */}
        <div className="grid grid-cols-3 gap-2 mt-3 text-[12.5px]">
          <div className="card-soft px-3 py-2"><div className="text-muted">Income a month</div><b className="num text-[15px]">{inr(k.income.value)}</b></div>
          <div className="card-soft px-3 py-2"><div className="text-muted">Given to buckets</div><b className="num text-[15px]">{inr(allocated)}</b></div>
          <div className="card-soft px-3 py-2" style={free < 0 ? { background: "color-mix(in oklab, var(--bad, #D0543F) 10%, transparent)" } : undefined}><div className="text-muted">{free < 0 ? "Short every month" : "Left to give"}</div><b className={`num text-[15px] ${free < 0 ? "t-bad" : "t-ok"}`}>{inr(Math.abs(free))}</b></div>
        </div>
        <p className="text-[12px] text-muted mt-2">Drag any line. The grey part of each slider is money still free; the pale red part is past your income, and dragging into it means borrowing.</p>
        {free < 0 && <p className="text-[12.5px] t-bad mt-2">Your budget is bigger than your income by {inr(-free)} a month. Kept like this, you&apos;d be borrowing to cover it: bring a line down until this reads zero.</p>}
        <div className="flex h-8 rounded-xl overflow-hidden text-[11px] font-bold mt-3">
          {BUCKETS.map((b) => {
            const w = (k.totals[b] / Math.max(k.income.value, allocated, 1)) * 100;
            return w > 0 ? <div key={b} className="flex items-center px-2 text-white truncate" style={{ width: `${w}%`, background: `color-mix(in oklab, var(--t-${b}) 82%, transparent)` }}>{w > 8 ? `${Math.round((k.totals[b] / (k.income.value || 1)) * 100)}%` : ""}</div> : null;
          })}
        </div>
        <div className="grid grid-cols-1 gap-3 mt-4">
          {BUCKETS.map((b) => (
            <div key={b} className={`tile tint-${b} min-w-0`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-extrabold text-[14px]">{BUCKET_LABEL[b]} <span className="text-muted font-semibold">· {inr(k.totals[b])}{k.income.value ? ` · ${Math.round((k.totals[b] / k.income.value) * 100)}%` : ""}</span></div>
                  <div className="text-[12px] text-muted">{BUCKET_HINT[b]}</div>
                </div>
                <button className="chip h-8 shrink-0" onClick={() => addLine(b)}><Plus size={13} /> Add</button>
              </div>
              <div className="mt-2 space-y-1.5">
                {k.lines.filter((l) => l.bucket === b).map((l) => <LineEdit key={l.id} l={l} toast={toast} free={free} income={k.income.value} />)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="kicker px-1 pt-2">Where the money data comes from</div>
      <Me toast={toast} part="connections" />
    </div>
  );
}

function ProfileCard({ toast }: { toast: (m: string) => void }) {
  const { data, refresh } = useStore();
  const [name, setName] = useState(data!.hh.name === "Kairos" ? "" : data!.hh.name);
  const save = async () => {
    if (!name.trim() || name.trim() === data!.hh.name) return;
    const { error } = await sb().from("households").update({ name: name.trim() }).eq("id", data!.hh.id);
    if (error) toast(error.message); else { toast("Name saved"); refresh(["profile"]); }
  };
  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-extrabold">Profile</h2>
      <p className="text-[12.5px] text-muted">Whose money Kairos is tracking. Kairos greets everyone by this name.</p>
      <div className="flex gap-2 mt-3">
        <input className="input" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
        <button className="btn btn-ghost shrink-0" onClick={save}>Save</button>
      </div>
    </section>
  );
}

function StreamRow({ s, toast }: { s: IncomeSource; toast: (m: string) => void }) {
  const { refresh } = useStore();
  const [label, setLabel] = useState(s.label ?? "");
  const [amt, setAmt] = useState(String(s.amount_monthly || ""));
  const save = async (patch: Record<string, unknown>) => {
    const { error } = await sb().from("income_sources").update(patch).eq("id", s.id);
    if (error) toast(error.message); else refresh(["incomes"]);
  };
  const remove = async () => {
    if (!confirm(`Remove ${s.label ?? "this stream"}? Past income stays in the ledger.`)) return;
    await sb().from("income_sources").delete().eq("id", s.id); refresh(["incomes", "transactions"]);
  };
  return (
    <div className="grid grid-cols-[1fr_1fr_auto] md:grid-cols-[1.4fr_.9fr_1fr_.9fr_auto] gap-2 items-center card-soft p-2">
      <input className="input input-sm col-span-2 md:col-span-1 order-1" value={label} onChange={(e) => setLabel(e.target.value)} onBlur={() => label !== s.label && save({ label })} aria-label="Name" />
      <select className="input input-sm order-3 md:order-2" value={s.kind} onChange={(e) => save({ kind: e.target.value })} aria-label="Type">{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <input className="input input-sm text-right num order-4 md:order-3" inputMode="numeric" value={num(amt) ? "₹" + num(amt).toLocaleString("en-IN") : ""} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, ""))} onBlur={() => num(amt) !== s.amount_monthly && save({ amount_monthly: num(amt) })} placeholder="₹ a month" aria-label="Expected a month" />
      <select className="input input-sm order-5 md:order-4 col-span-2 md:col-span-1" value={s.payday ?? 1} onChange={(e) => save({ payday: Number(e.target.value) })} aria-label="Expected by">
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>by the {d}{d === 1 || d === 21 || d === 31 ? "st" : d === 2 || d === 22 ? "nd" : d === 3 || d === 23 ? "rd" : "th"}</option>)}
      </select>
      <button className="btn btn-ghost h-9 w-9 p-0 order-2 md:order-5" aria-label="Remove" onClick={remove}><Trash2 size={14} /></button>
    </div>
  );
}

/* how fast savings are assumed to grow: drives the goal date and every "what it becomes" figure */
function GrowthCard({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh } = useStore();
  const [v, setV] = useState(Math.round(k.growth * 1000) / 10);
  const save = async () => {
    const { error } = await sb().from("households").update({ growth_rate: v / 100 }).eq("id", data!.hh.id);
    if (error) toast(error.message); else { toast(`Savings growth set to ${v}% a year`); refresh(["profile"]); }
  };
  const five = futureValue(k.banked.saved, k.goalBase.pace, 60, v / 100);
  return (
    <section className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-[15px] font-extrabold">Expected growth on savings</h2>
          <p className="text-[12.5px] text-muted">Used for your goal date and for what your savings become. 11% is a long-run equity average; go lower if most of it sits in FDs or cash.</p></div>
        <span className="text-[22px] font-extrabold num shrink-0">{v}%</span>
      </div>
      <input type="range" className="slider mt-3" style={pf(v, 0, 20)} min={0} max={20} step={0.5} value={v} onChange={(e) => setV(Number(e.target.value))} onPointerUp={save} onKeyUp={save} aria-label="Expected growth a year" />
      <div className="text-[12.5px] text-ink2 mt-2">At {v}%, what you have plus what you save today becomes <b className="text-ink">{inr(Math.round(five))}</b> in 5 years.</div>
    </section>
  );
}

function LineEdit({ l, toast, free, income }: { l: Category; toast: (m: string) => void; free: number; income: number }) {
  const { refresh } = useStore();
  const planned = l.bucket === "planned";
  const [name, setName] = useState(l.name);
  const [amt, setAmt] = useState(String((planned ? l.annual_amount : l.monthly_target) || ""));
  // the slider runs from zero to everything this line could take: what it has now plus the income nobody has claimed.
  // The far end is "all your income is given out"; past it you'd be borrowing, so the slider stops there (typing more is allowed, and flagged)
  const per = planned ? 12 : 1;
  const saved = Number((planned ? l.annual_amount : l.monthly_target) || 0);
  // when the budget is already over income, only a line big enough to fix it on its own is shown as the one borrowing;
  // the others simply have no room left to grow
  const over = Math.max(0, -free) * per;
  const room = free >= 0 ? saved + free * per : saved > over ? saved - over : saved;
  const step = planned ? 1000 : 500;
  // every slider runs on the same scale, zero to your whole income, so the handles show each line's real size
  const cap = Math.max(step * 10, Math.ceil(Math.max(income * per, num(amt)) / step) * step);
  const left = room - num(amt); // after this change, in this line's own unit (a month, or a year for planned)
  const save = async (patch: Record<string, unknown>) => {
    const { error } = await sb().from("categories").update(patch).eq("id", l.id);
    if (error) toast(error.message); else refresh(["categories"]);
  };
  const remove = async () => {
    if (!confirm(`Remove ${l.name}? Its past transactions move to Clarify.`)) return;
    await sb().from("transactions").update({ needs_sort: true }).eq("category_id", l.id);
    await sb().from("categories").delete().eq("id", l.id); refresh(["categories", "transactions"]);
  };
  return (
    <div className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_auto_auto] gap-2 items-center">
      <input className="input input-sm order-1 min-w-0" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== l.name && name.trim() && save({ name: name.trim() })} aria-label="Category name" />
      <div className="flex items-center gap-1.5 order-3 sm:order-2 col-span-2 sm:col-span-1">
        <input className="input input-sm flex-1 min-w-0 sm:flex-none sm:w-[118px] text-right num" inputMode="numeric" value={num(amt) ? "₹" + num(amt).toLocaleString("en-IN") : ""} placeholder="₹" onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, ""))}
          onBlur={() => save(planned ? { annual_amount: num(amt) } : { monthly_target: num(amt) })} aria-label={planned ? "Yearly amount" : "Monthly target"} />
        {planned ? (
          <select className="input input-sm flex-1 sm:flex-none sm:w-[86px]" value={l.due_month ?? 12} onChange={(e) => save({ due_month: Number(e.target.value) })} aria-label="Due month">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
        ) : l.bucket === "fixed" || l.bucket === "savings" ? (
          <select className="input input-sm flex-1 sm:flex-none sm:w-[118px]" value={l.due_day ?? ""} onChange={(e) => save({ due_day: e.target.value ? Number(e.target.value) : null })} aria-label={`Day of the month ${l.name} goes out`} title="The day of the month it goes out. Kairos reminds you three days ahead and lists it by date in Plan.">
            <option value="">No due day</option>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>on the {d}{d === 1 || d === 21 || d === 31 ? "st" : d === 2 || d === 22 ? "nd" : d === 3 || d === 23 ? "rd" : "th"}</option>)}
          </select>
        ) : <span className="text-[11px] text-muted w-[42px] shrink-0">a month</span>}
      </div>
      <button className="btn btn-ghost h-9 w-9 p-0 order-2 sm:order-3" aria-label="Remove" onClick={remove}><Trash2 size={14} /></button>
      <input type="range" className="slider room col-span-full order-4 -mt-0.5" style={{ ...pf(num(amt), 0, cap), ["--r" as string]: `${Math.min(100, (room / cap) * 100)}%` }} title="Past the red mark you'd be spending more than your income" min={0} max={cap} step={planned ? 1000 : 500} value={num(amt)} aria-label={`Drag to set ${l.name}`}
        onChange={(e) => setAmt(Number(e.target.value).toLocaleString("en-IN"))} onPointerUp={() => save(planned ? { annual_amount: num(amt) } : { monthly_target: num(amt) })} onKeyUp={() => save(planned ? { annual_amount: num(amt) } : { monthly_target: num(amt) })}
        />
      {(num(amt) !== saved || left < 0) && <div className={`col-span-full order-5 text-[11.5px] -mt-1 ${left < 0 ? "t-bad font-semibold" : "text-muted"}`}>{left < 0 ? `${inr(-left / per)} a month more than your income: you'd be borrowing to pay for it.` : `${inr(left / per)} a month still left to give after this.`}</div>}
      {planned && <div className="col-span-full order-6 text-[11px] text-muted -mt-1">{inr(monthlyShare(l))} parked a month for {monthName(l.due_month ?? 12)}</div>}
    </div>
  );
}

