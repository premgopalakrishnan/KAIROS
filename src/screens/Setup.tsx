"use client";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import { freeDailyEarning, inr, monthName, suggestSplit, timeLabel, extraDays } from "@/engine/budget";
import { todayIST } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Mark, Pills } from "@/ui/kit";

type Row = { name: string; amount: string; kind?: string; day?: number; month?: number };
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const LIVING: [string, number][] = [["Groceries", 0.3], ["Eating out", 0.13], ["Fuel and transport", 0.16], ["Shopping", 0.18], ["Health", 0.07], ["Entertainment and other", 0.16]];
const round500 = (n: number) => Math.round(n / 500) * 500;

export default function Setup({ onDone, onSample, onSkip }: { onDone: () => void; onSample?: () => void; onSkip?: () => void }) {
  const { data } = useStore();
  const [step, setStep] = useState(0);
  const [fullName, setFullName] = useState(data!.hh.name && data!.hh.name !== "Kairos" ? data!.hh.name : "");
  const [incomes, setIncomes] = useState<Row[]>([{ name: "Salary", amount: "", kind: "salary", day: 1 }]);
  const [fixed, setFixed] = useState<Row[]>([{ name: "Home loan or rent", amount: "" }, { name: "Car or other EMI", amount: "" }, { name: "Maid and help", amount: "" }, { name: "Insurance and subscriptions", amount: "" }]);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const income = incomes.reduce((s, r) => s + num(r.amount), 0);
  const fixedTotal = fixed.reduce((s, r) => s + num(r.amount), 0);
  const split = suggestSplit(income, fixedTotal);
  const [savings, setSavings] = useState<Row[] | null>(null);
  const [planned, setPlanned] = useState<Row[] | null>(null);
  const [living, setLiving] = useState<Row[] | null>(null);
  const fde = freeDailyEarning(income, fixedTotal).value;

  const toSplit = () => {
    setSavings([{ name: "SIPs", amount: String(round500(split.savings / 2)) }, { name: "Savings", amount: String(split.savings - round500(split.savings / 2)) }]);
    setPlanned([{ name: "Festivals", amount: String(round500(split.planned * 12 * 0.5)), month: 10 }, { name: "Yearly renewals", amount: String(round500(split.planned * 12 * 0.5)), month: 6 }]);
    setLiving(LIVING.map(([n, f]) => ({ name: n, amount: String(round500(split.living * f)) })));
    setStep(2);
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    const uid = data!.hh.id;
    const month1 = todayIST().slice(0, 7) + "-01";
    const cats = [
      ...fixed.filter((r) => r.name.trim() && num(r.amount)).map((r) => ({ name: r.name.trim(), bucket: "fixed", monthly_target: num(r.amount) })),
      ...(savings ?? []).filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), bucket: "savings", monthly_target: num(r.amount) })),
      ...(planned ?? []).filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), bucket: "planned", monthly_target: 0, annual_amount: num(r.amount), due_month: r.month ?? 12 })),
      ...(living ?? []).filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), bucket: "living", monthly_target: num(r.amount) })),
    ]
      // one line per name: the database keeps category names unique
      .filter((c, i, all) => all.findIndex((x) => x.name.toLowerCase() === c.name.toLowerCase()) === i)
      .map((c, i) => ({ ...c, user_id: uid, sort: 100 + i }));
    const streams = incomes.filter((r) => r.name.trim() && num(r.amount)).map((r, i) => ({ kind: r.kind ?? "other", label: r.name.trim(), amount_monthly: num(r.amount), payday: r.day ?? 1, varies: false, sort: i }));
    // start clean, so pressing the button twice or re-running setup never doubles anything
    await sb().from("income_sources").delete().eq("user_id", uid);
    await sb().from("categories").delete().eq("user_id", uid);
    const e1 = (await sb().from("income_sources").insert(streams)).error;
    const e2 = (await sb().from("categories").insert(cats)).error;
    const e3 = (await sb().from("households").update({ name: fullName.trim(), onboarded: true, banked_start: num(saved), tracking_since: month1, budget_month: month1 }).eq("id", uid)).error;
    setBusy(false);
    const err = e1 ?? e2 ?? e3;
    if (err) alert(/duplicate|unique/i.test(err.message) ? "Two lines have the same name. Rename one and try again." : err.message); else onDone();
  };

  const steps = ["Income", "Fixed", "Your split"];
  return (
    <div className="min-h-dvh px-4 py-6 md:py-12">
      <div className="mx-auto max-w-[1120px] space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5"><Mark size={34} /><span className="font-extrabold text-[18px]">Kairos</span></div>
          <div className="flex items-center gap-2">
            <Pills size="sm" value={String(step)} onChange={(v) => Number(v) < step && setStep(Number(v))} options={steps.map((s, i) => ({ value: String(i), label: `${i + 1}. ${s}` }))} />
            {onSkip && <button className="btn btn-ghost h-9 px-3 text-[13px]" onClick={onSkip}>Skip to Settings</button>}
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_340px] items-start">
        <div className="space-y-4 min-w-0">

        {step === 0 && (
          <section className="card p-5 space-y-3 rise">
            <label className="block"><span className="label">Whose money is this? Full name</span>
              <input className="input mt-1" placeholder="e.g. Arjun Mehta" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              <span className="text-[12px] text-muted">Kairos greets you by this name. You can change it any time in Settings.</span></label>
            <h1 className="text-[24px] font-extrabold tracking-tight pt-2">What comes in each month?</h1>
            <p className="text-[14px] text-ink2">Add every income stream and roughly how much you expect. Salary, rent, freelance work, anything. You can add more later.</p>
            <Rows rows={incomes} setRows={setIncomes} amountLabel="₹ a month" withDay addLabel="Add income stream" />
            <div className="flex justify-between text-[14px] pt-2"><span className="text-muted">Expected each month</span><b>{inr(income)}</b></div>
            <button className="btn btn-primary w-full" disabled={!income || !fullName.trim()} onClick={() => setStep(1)}>Next <ArrowRight size={16} /></button>
            {onSample && <button className="btn btn-ghost w-full" onClick={onSample}>Or load sample data (Arjun, six months of history)</button>}
          </section>
        )}

        {step === 1 && (
          <section className="card p-5 space-y-3 rise">
            <h1 className="text-[24px] font-extrabold tracking-tight">What goes out first?</h1>
            <p className="text-[14px] text-ink2">Fixed commitments: the same amount every month. EMIs, rent, maid, insurance, subscriptions.</p>
            <Rows rows={fixed} setRows={setFixed} amountLabel="₹ a month" addLabel="Add commitment" />
            <div className="card-soft p-3 text-[13.5px] space-y-1">
              <div className="flex justify-between"><span className="text-muted">Income</span><b>{inr(income)}</b></div>
              <div className="flex justify-between"><span className="text-muted">Fixed commitments</span><b>− {inr(fixedTotal)}</b></div>
              <div className="flex justify-between pt-1 border-t" style={{ borderColor: "var(--glass-edge)" }}><span>Your free daily earning</span><b className="t-acc">{inr(fde)} a day</b></div>
              <div className="text-[12px] text-muted">So a ₹30,000 purchase would cost you {timeLabel(extraDays(30000, fde).value)} of extra work.</div>
            </div>
            <div className="flex gap-2"><button className="btn btn-ghost" onClick={() => setStep(0)}><ArrowLeft size={16} /></button><button className="btn btn-primary flex-1" onClick={toSplit}>Suggest my split <ArrowRight size={16} /></button></div>
          </section>
        )}

        {step === 2 && savings && planned && living && (
          <section className="card p-5 space-y-4 rise">
            <div>
              <h1 className="text-[24px] font-extrabold tracking-tight">Here&apos;s a split for the rest</h1>
              <p className="text-[14px] text-ink2">{inr(split.left)} is left after fixed commitments. Kairos suggests this; change any number. It stays the same each month, and on the 1st Kairos asks if you want to change it.</p>
            </div>
            <div className="grid gap-3">
            <div className="tile tint-savings"><div className="font-extrabold text-[14px] mb-2">Savings and investments</div><Rows rows={savings} setRows={(r) => setSavings(r)} amountLabel="₹ a month" addLabel="Add" /></div>
            <div className="tile tint-planned"><div className="font-extrabold text-[14px]">Planned extras</div><div className="text-[12px] text-muted mb-2">Costs that don&apos;t come every month. Enter the yearly amount and the month it&apos;s due.</div><Rows rows={planned} setRows={(r) => setPlanned(r)} amountLabel="₹ a year" withMonth addLabel="Add" /></div>
            <div className="tile tint-living"><div className="font-extrabold text-[14px] mb-2">Daily living</div><Rows rows={living} setRows={(r) => setLiving(r)} amountLabel="₹ a month" addLabel="Add" /></div>
            </div>
            <label className="block"><span className="label">Savings you already have (optional)</span><input className="input mt-1" inputMode="numeric" placeholder="₹0" value={saved} onChange={(e) => setSaved(e.target.value)} />
              <span className="text-[12px] text-muted">Counted in your time banked: {timeLabel(fde ? num(saved) / fde : 0)}.</span></label>
            <div className="flex gap-2"><button className="btn btn-ghost" onClick={() => setStep(1)}><ArrowLeft size={16} /></button><button className="btn btn-primary flex-1" disabled={busy} onClick={finish}>{busy ? "Saving…" : "Start tracking"}</button></div>
          </section>
        )}
        </div>
        <aside className="card p-5 space-y-3 hidden lg:block sticky top-6">
          <div className="kicker">Why Kairos asks</div>
          <p className="text-[14px] text-ink2">Kairos turns money into time. Income minus fixed commitments, spread over 30 days, is your <b className="text-ink">free daily earning</b>.</p>
          <div className="card-soft p-3 text-[13px] space-y-1.5">
            <div className="flex justify-between"><span className="text-muted">Expected income</span><b>{inr(income)}</b></div>
            <div className="flex justify-between"><span className="text-muted">Fixed commitments</span><b>{inr(fixedTotal)}</b></div>
            <div className="flex justify-between"><span className="text-muted">Free daily earning</span><b>{inr(fde)}</b></div>
          </div>
          <p className="text-[13px] text-muted">{fde ? `A ₹30,000 phone would be ${timeLabel(extraDays(30000, fde).value)} of extra work.` : "Add income to see what a purchase costs in time."}</p>
          <p className="text-[12px] text-muted">Everything here can be changed later in Settings.</p>
        </aside>
        </div>
      </div>
    </div>
  );
}

function Rows({ rows, setRows, amountLabel, addLabel, withDay, withMonth }: { rows: Row[]; setRows: (r: Row[]) => void; amountLabel: string; addLabel: string; withDay?: boolean; withMonth?: boolean }) {
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input className="input input-sm flex-1 min-w-0" value={r.name} placeholder="Name" onChange={(e) => set(i, { name: e.target.value })} />
          <input className="input input-sm w-[120px] text-right" inputMode="numeric" value={r.amount} placeholder={amountLabel} onChange={(e) => set(i, { amount: e.target.value })} />
          {withDay && <select className="input input-sm w-[88px]" value={r.day ?? 1} onChange={(e) => set(i, { day: Number(e.target.value) })}>{Array.from({ length: 31 }, (_, d) => d + 1).map((d) => <option key={d} value={d}>by {d}</option>)}</select>}
          {withMonth && <select className="input input-sm w-[80px]" value={r.month ?? 12} onChange={(e) => set(i, { month: Number(e.target.value) })}>{Array.from({ length: 12 }, (_, m) => m + 1).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>}
          <button className="btn btn-ghost h-9 w-9 p-0 shrink-0" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
        </div>
      ))}
      <button className="chip" onClick={() => setRows([...rows, { name: "", amount: "", day: 1, month: 12 }])}><Plus size={13} /> {addLabel}</button>
    </div>
  );
}
