"use client";
import { useGuideName } from "@/lib/guide";
import { useState } from "react";
import { ArrowLeftRight, Pencil } from "lucide-react";
import { BUCKET_HINT, BUCKET_LABEL, BUCKETS, inr, monthLabel, plannedPot, timeLabel, type LineStatus } from "@/engine/budget";
import { ordinal, useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Bar, Money, Pills, Sheet, pf } from "@/ui/kit";
import type { BudgetBucket as Bucket } from "@/engine/budget";
import type { Route } from "./Shell";

export default function Budget({ onGo, toast }: { onGo: (r: Route) => void; toast: (m: string) => void }) {
  const k = useKairos()!;
  const [cover, setCover] = useState<string | null>(null);
  const [realloc, setRealloc] = useState(false);
  const [edit, setEdit] = useState<Bucket | null>(null);
  void onGo;
  const allocated = k.totals.fixed + k.totals.savings + k.totals.planned + k.totals.living;
  const free = k.income.value - allocated;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3 rise">
        <div>
          <div className="kicker">{monthLabel(k.today)}</div>
          <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Budget</h1>
        </div>
        <div className="flex gap-2">
          {k.on("cover") && <button className="btn btn-ghost h-10" onClick={() => setRealloc(true)}><ArrowLeftRight size={16} /> Reallocate</button>}
        </div>
      </header>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 stagger">
        <div className="tile"><div className="kicker">Expected income</div><div className="text-[20px] font-extrabold mt-1"><Money v={k.income.value} roll /></div><div className="text-[11.5px] text-muted">{k.streams.length} stream{k.streams.length === 1 ? "" : "s"}</div></div>
        <div className="tile tint-fixed"><div className="kicker">Fixed commitments</div><div className="text-[20px] font-extrabold mt-1"><Money v={k.totals.fixed} roll /></div><div className="text-[11.5px] text-muted">goes out first</div></div>
        <div className="tile tint-savings"><div className="kicker">Free daily earning</div><div className="text-[20px] font-extrabold mt-1"><Money v={k.fde.value} roll /></div><div className="text-[11.5px] text-muted">(income − fixed) ÷ 30</div></div>
        <div className={`tile ${free < 0 ? "tint-bad" : "tint-ok"}`}><div className="kicker">{free < 0 ? "Over-allocated" : "Not yet allocated"}</div><div className="text-[20px] font-extrabold mt-1"><Money v={Math.abs(free)} roll /></div><div className="text-[11.5px] text-muted">of expected income</div></div>
      </div>

      {/* split bar */}
      <div className="card p-3">
        <div className="flex h-9 rounded-xl overflow-hidden text-[11.5px] font-bold">
          {BUCKETS.map((b) => {
            const w = k.income.value ? (k.totals[b] / Math.max(k.income.value, allocated)) * 100 : 25;
            return w > 0 ? <div key={b} className="flex items-center px-2 text-white truncate" style={{ width: `${w}%`, background: `color-mix(in oklab, var(--t-${b}) 82%, transparent)` }}>{w > 9 ? `${BUCKET_LABEL[b].split(" ")[0]} ${Math.round((k.totals[b] / (k.income.value || 1)) * 100)}%` : ""}</div> : null;
          })}
        </div>
      </div>

      <div className="space-y-4">
        {BUCKETS.map((b) => {
          const x = k.status.buckets[b];
          // a bucket with nothing in it (no planned extras yet) stays out of the way
          if (b === "planned" && x.lines.length === 0) return null;
          return (
            <section key={b} className={`tile tint-${b} p-4 md:p-5`}>
              <div className="flex items-start justify-between gap-2 mb-1">
                <div>
                  <h2 className="text-[15px] font-extrabold flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: `var(--t-${b})` }} />{BUCKET_LABEL[b]}</h2>
                  <div className="text-[12px] text-muted">{BUCKET_HINT[b]}</div>
                </div>
                <div className="flex items-start gap-2 shrink-0">
                  <div className="text-right">
                    <div className="font-extrabold text-[15px]"><Money v={x.spent} roll /></div>
                    <div className="text-[11.5px] text-muted">of <Money v={x.target} /> · {Math.round(x.pct * 100)}%</div>
                  </div>
                  {x.lines.length > 0 && <button className="edit-pen" aria-label={`Edit ${BUCKET_LABEL[b]} targets`} onClick={() => setEdit(b)}><Pencil size={14} /></button>}
                </div>
              </div>
              <div className="mt-2"><Bar pct={x.pct} over={b === "living" && x.pct > 1} tint={`var(--t-${b})`} /></div>
              <div className="mt-3 grid gap-x-8 md:grid-cols-2">
                {x.lines.length === 0 && <p className="text-[13px] text-muted py-2">No lines yet. Add them in Configure.</p>}
                {x.lines.map((l) => <LineRow key={l.cat.id} l={l} today={k.today} days={k.days} onCover={k.on("cover") ? () => setCover(l.cat.id) : null} />)}
              </div>
            </section>
          );
        })}
      </div>

      <CoverSheet lineId={cover} onClose={() => setCover(null)} toast={toast} />
      <ReallocateSheet open={realloc} onClose={() => setRealloc(false)} toast={toast} />
      <EditBucketSheet bucket={edit} onClose={() => setEdit(null)} toast={toast} />
    </div>
  );
}

function LineRow({ l, today, days, onCover }: { l: LineStatus; today: string; days: (n: number) => number | null; onCover: (() => void) | null }) {
  const over = l.state === "over";
  const pot = l.bucket === "planned" ? plannedPot(l.cat, today) : null;
  return (
    <div className="py-3 border-t border-[color:var(--glass-edge)] flex flex-col">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-[13.5px] truncate">{l.cat.name}</div>
          {pot && <div className="text-[11.5px] text-muted">{inr(l.cat.annual_amount ?? 0)} due in {pot.dueLabel} · {inr(pot.share)} parked a month · {inr(pot.parked)} so far</div>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[12.5px] num"><b><Money v={l.spent} /></b> <span className="text-muted">/ <Money v={l.target} /></span></span>
          {l.bucket === "fixed" || l.bucket === "savings"
            ? <span className={`pill ${l.pct >= 0.99 ? "p-ok" : "p-mute"}`}>{l.pct >= 0.99 ? (l.bucket === "savings" ? "Saved" : "Paid") : l.cat.due_day ? `Due ${ordinal(l.cat.due_day)}` : l.spent > 0 ? `${Math.round(l.pct * 100)}%` : "Not yet"}</span>
            : <span className={`pill ${over ? "p-bad" : l.state === "near" ? "p-warn" : "p-mute"}`}>{Math.round(l.pct * 100)}%</span>}
        </div>
      </div>
      <div className="mt-1.5"><Bar pct={l.pct} over={over} tint={`var(--t-${l.bucket})`} /></div>
      {over && l.bucket === "living" && (
        <div className="flex items-center justify-between gap-2 mt-1.5">
          <span className="text-[12px] t-bad font-semibold">{inr(l.spent - l.target)} over · {timeLabel(days(l.spent - l.target))} of extra work</span>
          {onCover && <button className="chip h-7" data-on="true" onClick={onCover}>Cover it</button>}
        </div>
      )}
      {!over && l.bucket === "living" && l.target > 0 && <div className="text-[11.5px] text-muted mt-1">{inr(Math.max(0, l.left))} left · {timeLabel(days(Math.max(0, l.left)))} of freedom</div>}
    </div>
  );
}

/* Overspend with a cover: move budget from lines running under pace. The total stays the same. */
export function CoverSheet({ lineId, onClose, toast }: { lineId: string | null; onClose: () => void; toast: (m: string) => void }) {
  const guide = useGuideName();
  const k = useKairos();
  const { refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const l = k?.status.lines.find((x) => x.cat.id === lineId);
  const plan = l && k ? k.cover(l) : null;
  const move = async () => {
    if (!l || !plan) return;
    setBusy(true);
    const moved = plan.take.reduce((s, x) => s + x.amount, 0);
    const ym = k!.today.slice(0, 7);
    for (const t of plan.take) await shift(k!.lines.find((c) => c.id === t.id)!, -t.amount, "month", ym);
    await shift(k!.lines.find((c) => c.id === l.cat.id)!, moved, "month", ym);
    setBusy(false); onClose();
    toast(`Moved ${inr(moved)} into ${l.cat.name} for this month. Your total budget is unchanged.`);
    refresh(["categories"]);
  };
  return (
    <Sheet open={!!lineId} onClose={onClose} title={l ? `Cover ${l.cat.name}` : "Cover"}>
      {l && plan && (
        <div className="space-y-3 pb-3 text-[14px]">
          <p className="text-ink2"><b className="text-ink">{l.cat.name} is {inr(plan.need)} over target.</b> {guide} looked at what every other Daily living line still needs at its current pace, and suggests:</p>
          {plan.take.length ? (
            <div className="card-soft p-3 space-y-1.5">
              {plan.take.map((t) => <div key={t.id} className="flex justify-between"><span>From {t.name}</span><b>{inr(t.amount)}</b></div>)}
            </div>
          ) : <p className="text-muted">No other line has room this month.</p>}
          {plan.uncovered > 0 && <p className="text-[13px] t-warn">{inr(plan.uncovered)} can&apos;t be covered. It will come out of savings: about {timeLabel(k!.days(plan.uncovered))} less time banked.</p>}
          <div className="flex gap-2">
            {plan.take.length > 0 && <button className="btn btn-primary flex-1" disabled={busy} onClick={move}>Move {inr(plan.take.reduce((s, x) => s + x.amount, 0))}</button>}
            <button className="btn btn-ghost flex-1" onClick={onClose}>Leave it</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

type Cat = { id: string; name: string; bucket: string; monthly_target: number; monthly_base?: number; adj_month?: string | null; adj_amount?: number };
/* move a line's target: for this month only (rides on top) or for every month (changes the standing target) */
async function shift(c: Cat, delta: number, scope: "month" | "always", ym: string) {
  if (scope === "month") {
    const cur = c.adj_month === ym ? c.adj_amount ?? 0 : 0;
    return sb().from("categories").update({ adj_month: ym, adj_amount: cur + delta }).eq("id", c.id);
  }
  return sb().from("categories").update({ monthly_target: Math.max(0, (c.monthly_base ?? c.monthly_target) + delta) }).eq("id", c.id);
}

/* Move budget between two lines. The total stays the same. */
export function ReallocateSheet({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos();
  const { refresh } = useStore();
  const opts = k?.lines.filter((l) => l.bucket === "living" || l.bucket === "planned" || l.bucket === "savings") ?? [];
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [a, setA] = useState(0);
  const [scope, setScope] = useState<"month" | "always">("month");
  const src = opts.find((o) => o.id === from), dst = opts.find((o) => o.id === to);
  const max = src ? Math.floor(src.monthly_target / 500) * 500 : 0;
  const ok = src && dst && src.id !== dst.id && a > 0 && a <= src.monthly_target;
  const save = async () => {
    if (!ok || !k) return;
    const ym = k.today.slice(0, 7);
    await shift(src!, -a, scope, ym);
    await shift(dst!, a, scope, ym);
    toast(`Moved ${inr(a)} from ${src!.name} to ${dst!.name} ${scope === "month" ? "for this month" : "for every month"}. Total unchanged.`);
    setA(0); onClose(); refresh(["categories"]);
  };
  const sel = (v: string, set: (s: string) => void, label: string) => (
    <label className="block"><span className="label">{label}</span>
      <select className="input mt-1" value={v} onChange={(e) => { set(e.target.value); setA(0); }}>
        <option value="">Choose…</option>
        {opts.filter((o) => o.monthly_target > 0 || label === "To").map((o) => <option key={o.id} value={o.id}>{o.name} · {inr(o.monthly_target)}</option>)}
      </select>
    </label>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Reallocate budget">
      <div className="space-y-3 pb-3">
        <Pills size="sm" stretch value={scope} onChange={(v) => setScope(v as "month" | "always")} options={[{ value: "month", label: "This month only" }, { value: "always", label: "Every month" }]} />
        <p className="text-[12.5px] text-muted">{scope === "month" ? `Only ${monthLabel(k?.today ?? "")} changes. Next month goes back to your usual targets.` : "Your standing targets change from this month on."}</p>
        <div className="grid grid-cols-2 gap-2">{sel(from, setFrom, "From")}{sel(to, setTo, "To")}</div>
        <div className="rounded-2xl p-3" style={{ background: "color-mix(in oklab, var(--accent) 7%, var(--glass))", border: "1px solid color-mix(in oklab, var(--accent) 22%, transparent)" }}>
          <div className="flex items-baseline justify-between"><span className="text-[13.5px] font-extrabold text-ink">Amount to move</span><b className="t-acc num text-[22px] font-extrabold leading-none">{inr(a)}</b></div>
          <input type="range" aria-label="Amount to move" className="slider mt-1" style={pf(a, 0, Math.max(500, max))} min={0} max={Math.max(500, max)} step={500} value={a} disabled={!src} onChange={(e) => setA(Number(e.target.value))} />
          {src ? <div className="flex justify-between text-[12px] text-ink2 font-semibold"><span>₹0</span><span>{inr(max)} (all of {src.name})</span></div> : <div className="text-[12px] text-ink2 font-semibold">Choose where it comes from first.</div>}
          {src && max > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{[1000, 2000, 5000, 10000].filter((x) => x < max).map((x) => <button key={x} type="button" className="chip h-7" data-on={a === x} onClick={() => setA(x)}>{inr(x)}</button>)}<button type="button" className="chip h-7" data-on={a === max} onClick={() => setA(max)}>All</button></div>}
        </div>
        <button className="btn btn-primary w-full" disabled={!ok} onClick={save}>Move {a ? inr(a) : ""}</button>
      </div>
    </Sheet>
  );
}

/* the pencil: one slider per line in a bucket, each line saved on its own */
function EditBucketSheet({ bucket, onClose, toast }: { bucket: Bucket | null; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos();
  const lines = (k?.lines ?? []).filter((l) => l.bucket === bucket);
  return (
    <Sheet open={!!bucket} onClose={onClose} title={bucket ? `${BUCKET_LABEL[bucket]} targets` : ""}>
      <div className="space-y-1 pb-3">
        <p className="text-[12.5px] text-muted pb-1">Slide a line and tap Save on it. This changes the standing target for every month.</p>
        {lines.map((l) => <LineSlider key={l.id + (l.monthly_base ?? l.monthly_target)} c={l} toast={toast} />)}
      </div>
    </Sheet>
  );
}

function LineSlider({ c, toast }: { c: Cat; toast: (m: string) => void }) {
  const k = useKairos()!;
  const { refresh } = useStore();
  const base = c.monthly_base ?? c.monthly_target;
  const [v, setV] = useState(base);
  const [busy, setBusy] = useState(false);
  const max = Math.max(10000, Math.ceil((base * 2) / 1000) * 1000);
  const step = max > 100000 ? 1000 : 500;
  const diff = v - base;
  const save = async () => {
    setBusy(true);
    const { error } = await sb().from("categories").update({ monthly_target: v }).eq("id", c.id);
    setBusy(false);
    if (error) return toast(error.message);
    toast(`${c.name} is now ${inr(v)} a month.`);
    refresh(["categories"]);
  };
  return (
    <div className="py-2.5 border-t border-[color:var(--glass-edge)] first:border-t-0">
      <div className="flex items-center justify-between gap-2 text-[13.5px]">
        <span className="font-bold truncate">{c.name}</span>
        <span className="flex items-center gap-2 shrink-0"><b className="num">{inr(v)}</b>
          {diff !== 0 && <button className="chip h-7" data-on="true" disabled={busy} onClick={save}>Save</button>}
        </span>
      </div>
      <input type="range" className="slider" style={pf(v, 0, max)} min={0} max={max} step={step} value={v} onChange={(e) => setV(Number(e.target.value))} />
      {diff !== 0 && <div className={`text-[11.5px] ${c.bucket === "savings" ? (diff > 0 ? "t-ok" : "t-bad") : diff > 0 ? "t-bad" : "t-ok"}`}>{diff > 0 ? "+" : "−"}{inr(Math.abs(diff))} a month · {timeLabel(k.days(Math.abs(diff)))} {(c.bucket === "savings") === diff > 0 ? "more freedom" : "less freedom"} each month</div>}
    </div>
  );
}
