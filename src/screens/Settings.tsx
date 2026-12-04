"use client";
import { useState } from "react";
import { KeyRound, LogOut, Plus, Trash2 } from "lucide-react";
import { BUCKET_HINT, BUCKET_LABEL, BUCKETS, inr, monthlyShare, monthName, type BudgetBucket } from "@/engine/budget";
import type { Category, IncomeSource } from "@/engine/types";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Money, Sheet } from "@/ui/kit";
import Me, { Toggle } from "./Me";
import Users from "./Users";

const KINDS = [["salary", "Salary"], ["rent", "Rent"], ["business", "Business"], ["freelance", "Freelance"], ["interest", "Interest"], ["dividend", "Dividend"], ["other", "Other"]] as const;
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;

export default function Settings({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh } = useStore();
  const p = data!.profile;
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
    <div className="space-y-4 max-w-[860px]">
      <header className="flex flex-wrap items-end justify-between gap-3 rise">
        <div>
          <div className="kicker">Signed in as {p.name || data!.email} · {data!.email.replace(/@kairos\.app$/, "")}{p.role === "admin" ? " · admin" : ""}</div>
          <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Settings</h1>
        </div>
        <div className="flex gap-2">
          <ChangePassword toast={toast} />
          <button className="btn btn-ghost h-10" onClick={() => sb().auth.signOut()}><LogOut size={16} /> Sign out</button>
        </div>
      </header>

      <ProfileCard toast={toast} />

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
        <div className="flex h-8 rounded-xl overflow-hidden text-[11px] font-bold mt-3">
          {BUCKETS.map((b) => {
            const w = (k.totals[b] / Math.max(k.income.value, allocated, 1)) * 100;
            return w > 0 ? <div key={b} className="flex items-center px-2 text-white truncate" style={{ width: `${w}%`, background: `color-mix(in oklab, var(--t-${b}) 82%, transparent)` }}>{w > 8 ? `${Math.round((k.totals[b] / (k.income.value || 1)) * 100)}%` : ""}</div> : null;
          })}
        </div>
        <div className="grid gap-3 mt-4">
          {BUCKETS.map((b) => (
            <div key={b} className={`tile tint-${b}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-extrabold text-[14px]">{BUCKET_LABEL[b]} <span className="text-muted font-semibold">· {inr(k.totals[b])}{k.income.value ? ` · ${Math.round((k.totals[b] / k.income.value) * 100)}%` : ""}</span></div>
                  <div className="text-[12px] text-muted">{BUCKET_HINT[b]}</div>
                </div>
                <button className="chip h-8 shrink-0" onClick={() => addLine(b)}><Plus size={13} /> Add</button>
              </div>
              <div className="mt-2 space-y-1.5">
                {k.lines.filter((l) => l.bucket === b).map((l) => <LineEdit key={l.id} l={l} toast={toast} />)}
              </div>
            </div>
          ))}
        </div>
      </section>

      {p.role === "admin" && <Users toast={toast} />}
      {p.role === "admin" && <AdminModules toast={toast} />}
      <Me toast={toast} />
    </div>
  );
}

function ChangePassword({ toast }: { toast: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (pw.length < 8) return toast("At least 8 characters");
    if (pw !== again) return toast("The two passwords don't match");
    setBusy(true);
    const { error } = await sb().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) toast(error.message); else { toast("Password changed"); setOpen(false); setPw(""); setAgain(""); }
  };
  return (
    <>
      <button className="btn btn-ghost h-10" onClick={() => setOpen(true)}><KeyRound size={16} /> Password</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Change your password">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input className="input" type="password" autoComplete="new-password" placeholder="Type it again" value={again} onChange={(e) => setAgain(e.target.value)} />
          <button className="btn btn-primary w-full" disabled={busy || !pw || !again}>{busy ? "Saving…" : "Save new password"}</button>
          <p className="text-[12px] text-muted">You stay signed in. Use the new password next time.</p>
        </form>
      </Sheet>
    </>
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
    <div className="grid grid-cols-[1fr_auto] md:grid-cols-[1.4fr_.9fr_1fr_.9fr_auto] gap-2 items-center card-soft p-2">
      <input className="input input-sm col-span-2 md:col-span-1" value={label} onChange={(e) => setLabel(e.target.value)} onBlur={() => label !== s.label && save({ label })} aria-label="Name" />
      <select className="input input-sm" value={s.kind} onChange={(e) => save({ kind: e.target.value })} aria-label="Type">{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <input className="input input-sm" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)} onBlur={() => num(amt) !== s.amount_monthly && save({ amount_monthly: num(amt) })} placeholder="₹ a month" aria-label="Expected a month" />
      <select className="input input-sm" value={s.payday ?? 1} onChange={(e) => save({ payday: Number(e.target.value) })} aria-label="Expected by">
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>by the {d}{d === 1 || d === 21 || d === 31 ? "st" : d === 2 || d === 22 ? "nd" : d === 3 || d === 23 ? "rd" : "th"}</option>)}
      </select>
      <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Remove" onClick={remove}><Trash2 size={14} /></button>
    </div>
  );
}

function LineEdit({ l, toast }: { l: Category; toast: (m: string) => void }) {
  const { refresh } = useStore();
  const planned = l.bucket === "planned";
  const [name, setName] = useState(l.name);
  const [amt, setAmt] = useState(String((planned ? l.annual_amount : l.monthly_target) || ""));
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
    <div className="grid grid-cols-[1fr_auto_auto] gap-2 items-center">
      <input className="input input-sm" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== l.name && name.trim() && save({ name: name.trim() })} aria-label="Category name" />
      <div className="flex items-center gap-1.5">
        <input className="input input-sm w-[110px] text-right" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)}
          onBlur={() => save(planned ? { annual_amount: num(amt) } : { monthly_target: num(amt) })} aria-label={planned ? "Yearly amount" : "Monthly target"} />
        {planned ? (
          <select className="input input-sm w-[86px]" value={l.due_month ?? 12} onChange={(e) => save({ due_month: Number(e.target.value) })} aria-label="Due month">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
        ) : <span className="text-[11px] text-muted w-[42px]">a month</span>}
      </div>
      <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Remove" onClick={remove}><Trash2 size={14} /></button>
      {planned && <div className="col-span-3 text-[11px] text-muted -mt-1">{inr(monthlyShare(l))} parked a month for {monthName(l.due_month ?? 12)}</div>}
    </div>
  );
}

/* Admin only: switch any module off for everyone, e.g. one that isn't finished. */
function AdminModules({ toast }: { toast: (m: string) => void }) {
  const { data, patch } = useStore();
  const flip = async (key: string, enabled: boolean) => {
    patch((d) => ({ ...d, modules: d.modules.map((m) => (m.key === key ? { ...m, enabled } : m)) }));
    const { error } = await sb().from("app_modules").update({ enabled, updated_at: new Date().toISOString() }).eq("key", key);
    if (error) toast(error.message); else toast(`${enabled ? "On" : "Off"} for everyone: ${data!.modules.find((m) => m.key === key)?.label}`);
  };
  return (
    <section className="card p-4 tile tint-gold">
      <h2 className="text-[15px] font-extrabold">Admin: modules</h2>
      <p className="text-[12.5px] text-muted">Turn a module off and it disappears for every login, judges included. Turn it back on any time.</p>
      <div className="grid sm:grid-cols-2 gap-x-6 mt-3 divide-y divide-[color:var(--glass-edge)] sm:divide-y-0">
        {(data!.modules ?? []).map((m) => (
          <div key={m.key} className="flex items-center justify-between gap-3 py-2">
            <span className={`text-[13.5px] ${m.enabled ? "" : "text-muted line-through"}`}>{m.label}</span>
            <Toggle on={m.enabled} onChange={(v) => flip(m.key, v)} />
          </div>
        ))}
      </div>
    </section>
  );
}
