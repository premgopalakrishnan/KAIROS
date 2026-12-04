"use client";
import { useState } from "react";
import { ArrowRight, Bell, CalendarClock, Hourglass, Info, Sparkles, Wallet } from "lucide-react";
import { BUCKET_LABEL, BUCKETS, daysInMonth, dayOfMonth, inr, monthLabel, timeLabel } from "@/engine/budget";
import { parseAmount } from "@/lib/parse";
import { useKairos, ordinal, type Alert, type Kairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { firstName, fmtDay, greeting } from "@/lib/fmt";
import { Bar, Money, Rolling, Sheet } from "@/ui/kit";
import { DayBars, Donut, Spark } from "@/ui/charts";
import { CoverSheet } from "./Budget";
import type { Route } from "./Shell";

export default function Home({ onGo, toast }: { onGo: (r: Route) => void; toast: (m: string) => void }) {
  const k = useKairos()!;
  const { data, refresh, eye, patch } = useStore();
  const [explain, setExplain] = useState<null | "banked" | "safe">(null);
  const [cover, setCover] = useState<string | null>(null);
  const day = dayOfMonth(k.today), dim = daysInMonth(k.today);
  const living = k.status.buckets.living;
  const received = k.inc.filter((s) => s.state === "received").length;

  const keepSplit = async () => {
    await sb().from("households").update({ budget_month: k.today.slice(0, 7) + "-01" }).eq("id", data!.hh.id);
    toast("Same split as last month. Kairos will track this month against it.");
    refresh(["profile"]);
  };

  // the answer to "your rent hasn't arrived" is kept, so Kairos doesn't ask again this month
  const ack = async (a: Alert, answer: string) => {
    if (answer === "Amount changed") { onGo("settings"); toast("Update the expected amount here."); return; }
    const row = { kind: "income_ack", body: answer, data: { stream_id: a.streamId, answer }, read_at: new Date().toISOString() };
    patch((d) => ({ ...d, nudges: [{ id: "tmp-" + Date.now(), created_at: new Date().toISOString(), ...row }, ...d.nudges] }));
    await sb().from("nudges").insert(row);
    toast(answer === "Coming late" ? "Noted. Kairos will keep the month's plan as it is." : "Noted. This month's income is lower; Kairos won't ask again.");
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-2 rise">
        <div>
          <div className="kicker">{monthLabel(k.today)} · day {day} of {dim}</div>
          <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight leading-tight">{greeting()}, {firstName(data!.hh.name) || data!.profile.name || "there"}</h1>
        </div>
      </header>

      {/* the three numbers that matter */}
      <div className="grid gap-3 md:grid-cols-[1.25fr_1fr_1fr] stagger">
        <button className="tile tint-savings text-left p-4 md:p-5" onClick={() => setExplain("banked")}>
          <div className="flex items-center justify-between"><span className="kicker flex items-center gap-1.5"><Hourglass size={13} /> Time banked</span><Info size={14} className="text-muted" /></div>
          <div className="text-[32px] md:text-[38px] font-extrabold tracking-tight leading-[1.1] mt-1">
            {eye ? <span className="masked">••••</span> : <Rolling value={k.banked.days.value} format={(n) => timeLabel(n)} />}
          </div>
          <div className="text-[13px] mt-1 font-semibold" style={{ color: "var(--t-savings)" }}>+{timeLabel(k.banked.thisMonthDays)} this month</div>
          <div className="text-[12px] text-muted mt-2">Everything you have saved, shown as time. <Money v={k.banked.saved} short /> saved · free daily earning <Money v={k.fde.value} /></div>
          <div className="mt-2 -mx-1"><Spark values={k.bankedHistory.map((x) => x.days)} /></div>
        </button>

        <button className="tile tint-living text-left p-4 md:p-5" onClick={() => setExplain("safe")}>
          <div className="flex items-center justify-between"><span className="kicker flex items-center gap-1.5"><Wallet size={13} /> Safe to spend today</span><Info size={14} className="text-muted" /></div>
          <div className="text-[32px] md:text-[38px] font-extrabold tracking-tight leading-[1.1] mt-1"><Money v={k.safe.value} roll /></div>
          <div className="text-[12px] text-muted mt-2"><Money v={Math.max(0, living.left)} /> left in Daily living for the {dim - day + 1} days to month end.</div>
          <div className="mt-3"><Bar pct={living.pct} over={living.pct > 1} tint="var(--t-living)" /></div>
        </button>

        <button className="tile tint-fixed text-left p-4 md:p-5" onClick={() => onGo("settings")}>
          <span className="kicker flex items-center gap-1.5"><CalendarClock size={13} /> Income this month</span>
          <div className="text-[26px] font-extrabold tracking-tight mt-1">{received} of {k.inc.length} in</div>
          <div className="mt-2 space-y-1.5">
            {k.inc.map((s) => (
              <div key={s.stream.id} className="flex items-center justify-between gap-2 text-[13px]">
                <span className="truncate">{s.stream.label ?? s.stream.kind} <span className="text-muted">· {ordinal(s.dueDay)}</span></span>
                <span className="flex items-center gap-2"><Money v={s.received || s.stream.amount_monthly} short />
                  <span className={`pill ${s.state === "received" ? "p-ok" : s.state === "late" ? "p-warn" : "p-mute"}`}>{s.state === "received" ? "In" : s.state === "late" ? "Late" : "Due"}</span></span>
              </div>
            ))}
          </div>
        </button>
      </div>

      {/* alerts that need a decision */}
      {k.alerts.length > 0 && (
        <section className="space-y-2">
          <div className="kicker flex items-center gap-1.5 px-1"><Bell size={13} /> Needs you</div>
          <div className="grid gap-2 md:grid-cols-2 stagger">
            {k.alerts.slice(0, 4).map((a) => <AlertCard cover={k.on("cover")} key={a.id} a={a} onKeep={keepSplit} onGo={onGo} onCover={(id) => setCover(id)} onAck={ack} />)}
          </div>
        </section>
      )}

      <div className={`grid gap-3 ${k.on("time_calc") ? "md:grid-cols-[1.6fr_1fr]" : ""}`}>
        {/* the four buckets */}
        <section className="card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-extrabold">This month, by bucket</h2>
            <button className="text-[12px] font-bold t-acc flex items-center gap-1" onClick={() => onGo("budget")}>Open budget <ArrowRight size={13} /></button>
          </div>
          <div className="flex flex-col sm:flex-row gap-4 items-center">
            <Donut size={156} parts={BUCKETS.map((b) => ({ label: BUCKET_LABEL[b].split(" ")[0], value: k.totals[b], color: `var(--t-${b})` }))}
              center={<div><div className="text-[11px] text-muted font-bold">Income</div><div className="text-[16px] font-extrabold"><Money v={k.income.value} short /></div></div>} />
            <div className="grid gap-2.5 sm:grid-cols-2 flex-1 w-full">
            {BUCKETS.map((b) => {
              const x = k.status.buckets[b];
              return (
                <button key={b} onClick={() => onGo("budget")} className={`tile tint-${b} text-left`}>
                  <div className="kicker">{BUCKET_LABEL[b]}</div>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-[18px] font-extrabold"><Money v={x.spent} roll /></span>
                    <span className="text-[12px] text-muted">of <Money v={x.target} short /></span>
                  </div>
                  <div className="mt-2"><Bar pct={x.pct} over={b === "living" && x.pct > 1} tint={`var(--t-${b})`} /></div>
                  <div className="text-[11.5px] text-muted mt-1.5">{Math.round(x.pct * 100)}% used{k.income.value ? ` · ${Math.round((x.target / k.income.value) * 100)}% of income` : ""}</div>
                </button>
              );
            })}
            </div>
          </div>
        </section>

        {k.on("time_calc") && <TimeCalc k={k} />}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
      <section className="card p-4">
        <h2 className="text-[15px] font-extrabold">Daily living, last 14 days</h2>
        <p className="text-[12px] text-muted mb-6">Each bar is a day. Red days went over your even daily share.</p>
        <DayBars days={k.daily.days} pace={k.daily.pace} fmt={(n) => (eye ? "₹••" : inr(n))} />
      </section>
      <section className="card p-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[15px] font-extrabold">Latest</h2>
          <button className="text-[12px] font-bold t-acc flex items-center gap-1" onClick={() => onGo("ledger")}>Full ledger <ArrowRight size={13} /></button>
        </div>
        <div className="divide-y divide-[color:var(--glass-edge)]">
          {k.txns.slice(0, 5).map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="font-semibold text-[14px] truncate">{k.merchantName(t)}</div>
                <div className="text-[12px] text-muted">{fmtDay(t.txn_date)} · {t.needs_sort ? "to clarify" : k.categoryName(t)}</div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-bold text-[14px] ${t.direction === "credit" ? "t-ok" : ""}`}><Money v={t.direction === "credit" ? t.amount : -t.amount} sign /></div>
                {t.direction === "debit" && k.days(t.amount) !== null && <div className="text-[11px] text-muted">{timeLabel(k.days(t.amount))} of work</div>}
              </div>
            </div>
          ))}
        </div>
      </section>

      </div>

      <Sheet open={!!explain} onClose={() => setExplain(null)} title={explain === "banked" ? "How time banked is worked out" : "How safe to spend is worked out"}>
        {explain === "banked" && (
          <div className="space-y-2 text-[14px] text-ink2 pb-3">
            <p><b className="text-ink">Free daily earning</b> = (expected income {inr(k.income.value)} − fixed commitments {inr(k.totals.fixed)}) ÷ 30 = <b className="text-ink">{inr(k.fde.value)}</b> a day.</p>
            <p><b className="text-ink">Time banked</b> = (saved before Kairos {inr(data!.profile.banked_start)} + put into Savings since {inr(k.banked.saved - data!.profile.banked_start)}) ÷ {inr(k.fde.value)} = <b className="text-ink">{timeLabel(k.banked.days.value)}</b>.</p>
            <p>Every spend is shown the same way: amount ÷ free daily earning = days of extra work.</p>
          </div>
        )}
        {explain === "safe" && (
          <div className="space-y-2 text-[14px] text-ink2 pb-3">
            <p>(Daily living target {inr(living.target)} − spent so far {inr(living.spent)}) ÷ {dim - day + 1} days left = <b className="text-ink">{inr(k.safe.value)}</b> a day.</p>
            <p>Fixed commitments, savings and planned extras are already set aside, so this is yours to spend.</p>
          </div>
        )}
      </Sheet>
      <CoverSheet lineId={cover} onClose={() => setCover(null)} toast={toast} />
    </div>
  );
}

function AlertCard({ a, cover, onKeep, onGo, onCover, onAck }: { a: Alert; cover: boolean; onKeep: () => void; onGo: (r: Route) => void; onCover: (id: string) => void; onAck: (a: Alert, answer: string) => void }) {
  const tone = a.tone === "bad" ? "tint-bad" : a.tone === "warn" ? "tint-warn" : "";
  return (
    <div className={`tile ${tone}`}>
      <div className="font-extrabold text-[14px]">{a.title}</div>
      <div className="text-[13px] text-ink2 mt-0.5">{a.body}</div>
      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {a.kind === "new_month" && <><button className="chip" data-on="true" onClick={onKeep}>Same split</button><button className="chip" onClick={() => onGo("settings")}>Change it</button></>}
        {a.kind === "over" && <>{cover && <button className="chip" data-on="true" onClick={() => onCover(a.lineId!)}>Cover it</button>}<button className="chip" onClick={() => onGo("budget")}>See budget</button></>}
        {a.kind === "near" && <button className="chip" onClick={() => onGo("budget")}>See category</button>}
        {a.kind === "late_income" && ["Coming late", "Not this month", "Amount changed"].map((x) => <button key={x} className="chip" onClick={() => onAck(a, x)}>{x}</button>)}
        {a.kind === "bill_due" && <button className="chip" onClick={() => onGo("budget")}>See budget</button>}
        {(a.kind === "unknown_credit" || a.kind === "clarify") && <button className="chip" data-on="true" onClick={() => onGo("clarify")}>Clarify</button>}
      </div>
    </div>
  );
}

/* Money as time, one line: type an amount, see the days of extra work. */
function TimeCalc({ k }: { k: Kairos }) {
  const [v, setV] = useState("30,000");
  const amt = parseAmount(v) ?? 0;
  const d = k.days(amt);
  return (
    <section className="tile tint-gold p-4">
      <div className="kicker flex items-center gap-1.5"><Sparkles size={13} /> What does it cost in time?</div>
      <input className="input mt-2" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="₹30,000" />
      <div className="mt-3 text-[13px] text-ink2">At your free daily earning of <b className="text-ink">{inr(k.fde.value)}</b>, this costs</div>
      <div className="text-[30px] font-extrabold tracking-tight leading-tight upd" key={Math.round(d ?? 0)}>{d ? timeLabel(d) : "—"}</div>
      <div className="text-[12px] text-muted">of extra work. Your time banked goes back by the same.</div>
      <div className="flex flex-wrap gap-1.5 mt-3">
        {[["Dinner out", "3,000"], ["Shoes", "6,500"], ["Weekend trip", "35,000"], ["New phone", "80,000"]].map(([l, a]) => (
          <button key={l} className="chip h-7" data-on={v === a} onClick={() => setV(a)}>{l} · ₹{a}</button>
        ))}
      </div>
    </section>
  );
}
