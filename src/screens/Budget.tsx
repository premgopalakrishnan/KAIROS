"use client";
import { useState } from "react";
import { ArrowLeftRight, Settings2 } from "lucide-react";
import { BUCKET_HINT, BUCKET_LABEL, BUCKETS, inr, monthLabel, plannedPot, timeLabel, type LineStatus } from "@/engine/budget";
import { ordinal, useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Bar, Money, Pills, Sheet, soft } from "@/ui/kit";
import { OnlineView, TrendsView } from "./Trends";
import type { Route } from "./Shell";

export default function Budget({ onGo, toast }: { onGo: (r: Route) => void; toast: (m: string) => void }) {
  const k = useKairos()!;
  const [cover, setCover] = useState<string | null>(null);
  const [realloc, setRealloc] = useState(false);
  const [view, setView] = useState<"budget" | "trends" | "online">("budget");
  const views = [{ value: "budget" as const, label: "Budget" }, ...(k.on("trends") ? [{ value: "trends" as const, label: "Trends" }] : []), ...(k.on("online") ? [{ value: "online" as const, label: "Online shopping" }] : [])];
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
          <button className="btn btn-ghost h-10" onClick={() => onGo("settings")}><Settings2 size={16} /> Edit targets</button>
        </div>
      </header>

      {views.length > 1 && <Pills value={view} onChange={(v) => soft(() => setView(v))} options={views} />}
      {view === "trends" && <TrendsView />}
      {view === "online" && <OnlineView />}
      {view === "budget" && <>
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
            return w > 0 ? <div key={b} className="flex items-center px-2 text-[#2E1533] truncate" style={{ width: `${w}%`, background: `color-mix(in oklab, var(--t-${b}) 82%, transparent)` }}>{w > 9 ? `${BUCKET_LABEL[b].split(" ")[0]} ${Math.round((k.totals[b] / (k.income.value || 1)) * 100)}%` : ""}</div> : null;
          })}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {BUCKETS.map((b) => {
          const x = k.status.buckets[b];
          return (
            <section key={b} className={`card p-4 ${b === "living" ? "lg:row-span-2" : ""}`}>
              <div className="flex items-start justify-between gap-2 mb-1">
                <div>
                  <h2 className="text-[15px] font-extrabold flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: `var(--t-${b})` }} />{BUCKET_LABEL[b]}</h2>
                  <div className="text-[12px] text-muted">{BUCKET_HINT[b]}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-extrabold text-[15px]"><Money v={x.spent} roll /></div>
                  <div className="text-[11.5px] text-muted">of <Money v={x.target} /> · {Math.round(x.pct * 100)}%</div>
                </div>
              </div>
              <div className="mt-2 divide-y divide-[color:var(--glass-edge)]">
                {x.lines.length === 0 && <p className="text-[13px] text-muted py-2">No lines yet. Add them in Settings.</p>}
                {x.lines.map((l) => <LineRow key={l.cat.id} l={l} today={k.today} days={k.days} onCover={k.on("cover") ? () => setCover(l.cat.id) : null} />)}
              </div>
            </section>
          );
        })}
      </div>

      </>}
      <CoverSheet lineId={cover} onClose={() => setCover(null)} toast={toast} />
      <ReallocateSheet open={realloc} onClose={() => setRealloc(false)} toast={toast} />
    </div>
  );
}

function LineRow({ l, today, days, onCover }: { l: LineStatus; today: string; days: (n: number) => number | null; onCover: (() => void) | null }) {
  const over = l.state === "over";
  const pot = l.bucket === "planned" ? plannedPot(l.cat, today) : null;
  return (
    <div className="py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-[13.5px] truncate">{l.cat.name}</div>
          {pot && <div className="text-[11.5px] text-muted">{inr(l.cat.annual_amount ?? 0)} due in {pot.dueLabel} · {inr(pot.share)} parked a month · {inr(pot.parked)} so far</div>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[12.5px] num"><b><Money v={l.spent} /></b> <span className="text-muted">/ <Money v={l.target} /></span></span>
          {l.bucket === "fixed" || l.bucket === "savings"
            ? <span className={`pill ${l.pct >= 0.99 ? "p-ok" : "p-mute"}`}>{l.pct >= 0.99 ? (l.bucket === "savings" ? "Saved" : "Paid") : l.cat.due_day ? `Due ${ordinal(l.cat.due_day)}` : `${Math.round(l.pct * 100)}%`}</span>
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
      {!over && l.bucket === "living" && l.target > 0 && <div className="text-[11.5px] text-muted mt-1">{inr(Math.max(0, l.left))} left</div>}
    </div>
  );
}

/* Overspend with a cover: move budget from lines running under pace. The total stays the same. */
export function CoverSheet({ lineId, onClose, toast }: { lineId: string | null; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos();
  const { refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const l = k?.status.lines.find((x) => x.cat.id === lineId);
  const plan = l && k ? k.cover(l) : null;
  const move = async () => {
    if (!l || !plan) return;
    setBusy(true);
    const moved = plan.take.reduce((s, x) => s + x.amount, 0);
    for (const t of plan.take) {
      const d = k!.lines.find((c) => c.id === t.id)!;
      await sb().from("categories").update({ monthly_target: d.monthly_target - t.amount }).eq("id", t.id);
    }
    await sb().from("categories").update({ monthly_target: l.cat.monthly_target + moved }).eq("id", l.cat.id);
    setBusy(false); onClose();
    toast(`Moved ${inr(moved)} into ${l.cat.name}. Your total budget is unchanged.`);
    refresh(["categories"]);
  };
  return (
    <Sheet open={!!lineId} onClose={onClose} title={l ? `Cover ${l.cat.name}` : "Cover"}>
      {l && plan && (
        <div className="space-y-3 pb-3 text-[14px]">
          <p className="text-ink2"><b className="text-ink">{l.cat.name} is {inr(plan.need)} over target.</b> Kairos looked at what every other Daily living line still needs at its current pace, and suggests:</p>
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

/* Move budget between two categories in the middle of the month. The total stays the same. */
export function ReallocateSheet({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const k = useKairos();
  const { refresh } = useStore();
  const opts = k?.lines.filter((l) => l.bucket === "living" || l.bucket === "planned" || l.bucket === "savings") ?? [];
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const a = Number(amt.replace(/[^\d]/g, "")) || 0;
  const src = opts.find((o) => o.id === from), dst = opts.find((o) => o.id === to);
  const ok = src && dst && src.id !== dst.id && a > 0 && a <= src.monthly_target;
  const save = async () => {
    if (!ok) return;
    await sb().from("categories").update({ monthly_target: src!.monthly_target - a }).eq("id", src!.id);
    await sb().from("categories").update({ monthly_target: dst!.monthly_target + a }).eq("id", dst!.id);
    toast(`Moved ${inr(a)} from ${src!.name} to ${dst!.name}. Total unchanged.`);
    setAmt(""); onClose(); refresh(["categories"]);
  };
  const sel = (v: string, set: (s: string) => void, label: string) => (
    <label className="block"><span className="label">{label}</span>
      <select className="input mt-1" value={v} onChange={(e) => set(e.target.value)}>
        <option value="">Choose…</option>
        {opts.filter((o) => o.monthly_target > 0 || label === "To").map((o) => <option key={o.id} value={o.id}>{o.name} · {inr(o.monthly_target)}</option>)}
      </select>
    </label>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Reallocate budget">
      <div className="space-y-3 pb-3">
        <p className="text-[13px] text-ink2">Move budget from one category to another for the rest of the month. Your total stays the same.</p>
        {sel(from, setFrom, "From")}
        {sel(to, setTo, "To")}
        <label className="block"><span className="label">Amount</span><input className="input mt-1" inputMode="numeric" placeholder="₹2,000" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
        {src && a > src.monthly_target && <p className="text-[12px] t-bad">{src.name} only has {inr(src.monthly_target)}.</p>}
        <button className="btn btn-primary w-full" disabled={!ok} onClick={save}>Move {a ? inr(a) : ""}</button>
      </div>
    </Sheet>
  );
}
