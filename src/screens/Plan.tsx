"use client";
import { useGuideName } from "@/lib/guide";
import { useIsPhone } from "@/lib/phone";
import { sharedAsk } from "@/lib/shared-ask";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, Gift, Plus, Sparkles, Trash2 } from "lucide-react";
import { inr, timeLabel } from "@/engine/budget";
import { timeToReach } from "@/engine/goal";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { freedomClock, timeMeter } from "@/lib/pulse";
import { Money, pf } from "@/ui/kit";
import { facts, KairosPanel } from "./Chat";
import { MonthView, NextView } from "./PlanMonth";
import type { Route } from "./Shell";

const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const span = (days: number) => { const a = Math.abs(days); return a >= 365 ? `${(a / 365.25).toFixed(1)} yrs` : a >= 60 ? `${Math.round(a / 30.44)} months` : `${Math.round(a)} days`; };

export default function Plan({ tab, toast, onGo }: { tab: "upcoming" | "next" | "whatif" | "wish" | "chat"; toast: (m: string) => void; onGo: (r: Route) => void }) {
  void onGo;
  return (
    <div className="space-y-4">
      {tab === "upcoming" && <MonthView />}
      {tab === "next" && <NextView />}
      {tab === "whatif" && <WhatIf toast={toast} />}
      {/* phones: What if, Wish list and Talk to Kairos each get their own tab */}
      {tab === "wish" && <WhatIf toast={toast} only="wish" />}
      {tab === "chat" && <WhatIf toast={toast} only="chat" />}
    </div>
  );
}

/* the one-off purchase, checked against the money there is: savings today, and savings three months from now */
function BuyCheck({ buy, saved, monthly }: { buy: number; saved: number; monthly: number }) {
  const short = buy - saved, short3 = buy - (saved + 3 * monthly);
  const months = short > 0 && monthly > 0 ? Math.ceil(short / monthly) : 0;
  const pct = saved > 0 ? Math.round((buy / saved) * 100) : 0;
  const [tone, text] = short <= 0
    ? pct <= 25 ? ["t-ok", `You can pay for this from savings: it's ${pct}% of everything you've saved.`] as const
      : ["t-warn", `Your savings cover it, but it takes ${pct}% of everything you've saved. The freedom date above is what it costs.`] as const
    : ["t-bad", `You don't have this money. Buy it today and you'd be borrowing ${inr(short)}.${short3 > 0 ? ` Even three months from now you'd be ${inr(short3)} short, so buying it this quarter means a loan.` : ` Wait about ${months} month${months === 1 ? "" : "s"} and your saving covers it, no loan needed.`}${months && short3 > 0 ? ` At ${inr(monthly)} a month, it takes about ${months} month${months === 1 ? "" : "s"} to pay cash.` : monthly <= 0 ? " Nothing is being saved each month, so the gap won't close on its own." : ""}`] as const;
  const c = tone === "t-ok" ? "#2E9A68" : tone === "t-warn" ? "#C9861A" : "#D0543F";
  return (
    <div className="flex justify-center mt-4">
      <p className="text-[12.5px] font-semibold text-center px-4 py-2 rounded-full max-w-[560px] leading-snug" style={{ color: `color-mix(in oklab, ${c} 82%, #000)`, background: `color-mix(in oklab, ${c} 11%, #fff)`, border: `1px solid color-mix(in oklab, ${c} 28%, transparent)`, boxShadow: `inset 0 1px 0 rgba(255,255,255,.7), 0 6px 16px -10px color-mix(in oklab, ${c} 60%, transparent)` }}>{text}</p>
    </div>
  );
}

/* ---------- what-if: the date agreed at setup, the date you're heading for, and the date your changes would give ---------- */
// the sliders survive moving between the phone's What if and Talk to Kairos tabs, so Kairos can still see them
const sliders = { save: 0, income: 0, trim: 0, buy: 0 };
function WhatIf({ toast, only }: { toast: (m: string) => void; only?: "wish" | "chat" }) {
  const k = useKairos()!;
  const { data } = useStore();
  const phone = useIsPhone();
  const [save, setSaveS] = useState(sliders.save), [income, setIncomeS] = useState(sliders.income), [trim, setTrimS] = useState(sliders.trim), [buy, setBuyS] = useState(sliders.buy);
  const setSave = (v: number) => { sliders.save = v; setSaveS(v); }, setIncome = (v: number) => { sliders.income = v; setIncomeS(v); };
  const setTrim = (v: number) => { sliders.trim = v; setTrimS(v); }, setBuy = (v: number) => { sliders.buy = v; setBuyS(v); };
  // on a phone the plain What if tab shows only the board and sliders
  const show = { whatif: !only, wish: only === "wish" || (!only && !phone), chat: only === "chat" || (!only && !phone) };
  const m = timeMeter(k);
  const fc = freedomClock(k, m.days);
  const g = k.goal?.input;
  const today = new Date(k.today + "T00:00:00");
  const base = g ? timeToReach(g.amount, g.saved, Math.max(0, k.pace), k.growth, today) : null;
  const extra = save + income + Math.round((trim / 100) * k.totals.living);
  const changed = g ? timeToReach(g.amount, Math.max(0, g.saved - buy), Math.max(0, k.pace) + extra, k.growth, today) : null;
  const revised = fc?.now && base && changed ? new Date(fc.now.getTime() + (changed.date.getTime() - base.date.getTime())) : changed?.date ?? null;
  const diff = (a: Date | null, b: Date | null) => (a && b ? Math.round((a.getTime() - b.getTime()) / 864e5) : 0);
  const vsNow = diff(revised, fc?.now ?? null), vsPlan = diff(revised, fc?.planned ?? null);
  const touched = save || income || trim || buy;
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  const scenario = g ? { changed: !!touched, summary: {
    sliders: { save_more_per_month: save, extra_income_per_month: income, trim_daily_living_pct: trim, trim_daily_living_amount: Math.round((trim / 100) * k.totals.living), one_off_purchase_today: buy },
    agreed_freedom_date: iso(fc?.planned ?? null), freedom_date_at_todays_pace: iso(fc?.now ?? null), freedom_date_with_these_changes: iso(revised),
    days_vs_todays_pace: vsNow, days_vs_agreed: fc?.planned ? vsPlan : null, assumption: `growth ${Math.round(k.growth * 1000) / 10}% a year; changes kept up every month`,
  } } : null;
  const top = (data?.wishes ?? []).filter((w) => !w.bought_at).sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))[0];

  return (
    <div className={`grid gap-4 grid-cols-1 items-start ${show.chat && show.whatif ? "lg:grid-cols-[1.35fr_1fr]" : ""}`}>
      {(show.whatif || show.wish) && <div className="flex flex-col gap-4 min-w-0">
        {show.whatif && <section className="card p-4 md:p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="text-[16px] font-extrabold">What if</h2>{k.goal && <span className="text-[12px] text-muted hidden sm:inline">{k.goal.name} · {inr(k.goal.input.amount)}</span>}</div>
          {!g ? <p className="text-[13px] text-muted mt-2">Set your freedom number in Configure and the three dates appear here.</p> : (
            <>
              <FreedomBoard revised={revised} planned={fc?.planned ?? null} pace={fc?.now ?? null} today={today} pct={Math.max(0, g.saved - buy) / g.amount} touched={!!touched} />
            </>
          )}
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2 mt-4">
            <Lever label="Save more each month" value={save} max={50000} step={1000} fmt={(v) => `+${inr(v)}`} onChange={setSave} />
            <Lever label="Extra income each month" value={income} max={100000} step={2000} fmt={(v) => `+${inr(v)}`} onChange={setIncome} />
            <Lever label="Trim daily living" value={trim} max={40} step={5} fmt={(v) => `−${v}% · ${inr(Math.round((v / 100) * k.totals.living))}`} onChange={setTrim} />
            <Lever label="A one-off purchase today" value={buy} max={500000} step={5000} fmt={(v) => inr(v)} onChange={setBuy} />
          </div>
          {buy > 0 && g && <BuyCheck buy={buy} saved={g.saved} monthly={Math.max(0, k.pace) + extra} />}
          {touched > 0 && <button className="chip mt-3" onClick={() => { setSave(0); setIncome(0); setTrim(0); setBuy(0); }}>Reset</button>}
        </section>}
        {show.wish && k.on("wishlist") && <WishList toast={toast} />}
      </div>}
      {/* the chat keeps one fixed height and stays in view while the left side scrolls; it never grows with the wish list. Phone: it fills the screen */}
      {show.chat && <div className={`relative min-h-0 min-w-0 ${only === "chat" ? "h-[calc(100dvh-215px)] min-h-[420px]" : "h-[min(640px,calc(100dvh-190px))] min-h-[420px] lg:h-[calc(100dvh-108px)] lg:min-h-[440px] lg:sticky lg:top-[84px] order-first lg:order-none"}`}><div className="h-full"><KairosPanel scenario={scenario} topWish={top ? { name: top.name, amount: top.amount } : null} /></div></div>}
    </div>
  );
}

function Lever({ label, value, max, step, fmt, onChange }: { label: string; value: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-[13px]"><span className="font-semibold">{label}</span><b className="t-acc num">{fmt(value)}</b></div>
      <input type="range" className="slider" style={pf(value, 0, max)} min={0} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/* ---------- wish list: add it, Kairos ranks it; each wish shows its cost in work and in freedom ---------- */
function WishList({ toast }: { toast: (m: string) => void }) {
  const guide = useGuideName();
  const k = useKairos()!;
  const { data, refresh, eye } = useStore();
  const [name, setName] = useState("");
  const [amt, setAmt] = useState("");
  const [ranking, setRanking] = useState(false);
  const g = k.goal?.input;
  const today = new Date(k.today + "T00:00:00");
  const base = g ? timeToReach(g.amount, g.saved, Math.max(0, k.pace), k.growth, today) : null;
  const delay = (cost: number) => { if (!g || !base) return 0; const t = timeToReach(g.amount, Math.max(0, g.saved - cost), Math.max(0, k.pace), k.growth, today); return t ? Math.round((t.date.getTime() - base.date.getTime()) / 864e5) : 0; };
  const open = (data!.wishes ?? []).filter((w) => !w.bought_at).sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999) || a.amount - b.amount);
  const bought = (data!.wishes ?? []).filter((x) => x.bought_at);
  const total = open.reduce((s, w) => s + w.amount, 0);
  const ranked = useRef(false);
  // until Kairos has ranked it: one blunt line from the numbers
  const blunt = (cost: number, d: number) => {
    const work = timeLabel(k.days(cost));
    if (!g || d <= 0) return `That's ${work} of work. Worth it? Think twice.`;
    return d >= 365 ? `Buy this and you work ${span(d)} longer before you're free. ${work} of salary, gone. Don't.`
      : d >= 60 ? `${work} of work, and freedom slips ${span(d)} because that money stops growing. Wait.`
      : `${work} of work; freedom slips ${span(d)}. Fine, if you really want it.`;
  };

  const rank = async (quiet = false) => {
    if (!open.length) return;
    setRanking(true);
    try {
      // one ranking per set of wishes, saved as soon as it arrives even if you've left the page
      await sharedAsk(`wishes:${open.map((w) => w.id).sort().join(",")}`, async () => {
        const r = await callFn<{ items: { id: string; priority: number; note: string }[] }>("chat", { mode: "wishes", facts: facts(k, ""), hide_amounts: eye,
          wishes: open.map((w) => ({ id: w.id, name: w.name, cost: w.amount, days_of_work: Math.round(k.days(w.amount) ?? 0), freedom_delay_days: delay(w.amount), wanted_by: w.added_by ? `uid:${w.added_by}` : null })) });
        await Promise.all(r.items.map((it) => sb().from("wishes").update({ priority: it.priority, ai_note: it.note }).eq("id", it.id)));
        return r;
      }, () => {});
      refresh(["wishes"]);
    } catch (e) { if (!quiet) toast((e as Error).message); }
    setRanking(false);
  };
  // rank once when unranked wishes are on screen
  useEffect(() => { if (!ranked.current && open.some((w) => !w.ai_note)) { ranked.current = true; rank(true); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!name.trim() || !num(amt)) return;
    const { error } = await sb().from("wishes").insert({ name: name.trim(), amount: num(amt) });
    if (error) return toast(error.message);
    setName(""); setAmt(""); ranked.current = false; await refresh(["wishes"]);
  };
  const buyIt = async (id: string, nm: string) => { await sb().from("wishes").update({ bought_at: new Date().toISOString() }).eq("id", id); toast(`${nm} ticked off. Add the spend with Quick add when you pay.`); refresh(["wishes"]); };
  const remove = async (id: string) => { await sb().from("wishes").delete().eq("id", id); refresh(["wishes"]); };

  return (
    <section className="card p-4 md:p-5 flex flex-col">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-extrabold flex items-center gap-2"><Gift size={16} /> Wish list</h2>
        {open.length > 1 && <button className="chip h-8" disabled={ranking} onClick={() => rank()}><Sparkles size={13} /> {ranking ? `${guide} is judging…` : "Re-rank"}</button>}
      </div>
      {(
        <div className="wish-ribbon mt-3">
          <span><b>{open.length}</b> {open.length === 1 ? "wish" : "wishes"}</span><span><b><Money v={total} short /></b> in all</span><span><b>{timeLabel(k.days(total))}</b> of your free earning</span>{g && <span title="Later than the days of earning, because money spent today also loses the growth it would have had">buy {open.length === 1 ? "it" : "them all"} today: freedom <b className={total ? "t-bad" : ""}>{total ? `${span(delay(total))} later` : "on the same day"}</b></span>}
        </div>
      )}
      <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input input-sm flex-1 min-w-0" placeholder="What do you want?" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input input-sm w-[120px] text-right" inputMode="numeric" placeholder="₹ about" value={amt ? "₹" + num(amt).toLocaleString("en-IN") : ""} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, ""))} />
        <button className="btn btn-primary h-[38px] w-[38px] p-0 shrink-0" aria-label="Add wish"><Plus size={16} /></button>
      </form>
      {/* fixed height: more wishes scroll inside the tile instead of stretching the page */}
      <div className="mt-3 space-y-2 h-[340px] overflow-y-auto pr-1 wish-scroll">
        {open.map((w, i) => {
          const d = delay(w.amount);
          return (
            <motion.div key={w.id} layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ layout: { type: "spring", duration: 0.5, bounce: 0.15 }, delay: i * 0.03 }} className="wish-row">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2"><span className="font-bold text-[14px] truncate">{w.name}</span><b className="num text-[14px] shrink-0"><Money v={w.amount} /></b></div>
                <div className="wish-say"><span className="wish-say-who">{guide}</span>{w.ai_note || blunt(w.amount, d)}</div>
                <div className="flex gap-1.5 mt-2">
                  <button className="chip h-7" onClick={() => buyIt(w.id, w.name)}><Check size={13} /> Bought it</button>
                  <button className="chip h-7" onClick={() => remove(w.id)}><Trash2 size={13} /> Remove</button>
                </div>
              </div>
            </motion.div>
          );
        })}
        {!open.length && (
          <div className="wish-empty">
            {[0, 1, 2].map((i) => <div key={i} className="wish-ghost" style={{ opacity: 1 - i * 0.28 }}><span className="ghost-bar" style={{ width: `${62 - i * 14}%` }} /><span className="ghost-bar ml-auto" style={{ width: "14%" }} /></div>)}
            <p className="text-[13px] text-muted text-center pt-2">Your wishes line up here, ranked by {guide}.<br />Add the thing you keep thinking about and see what it really costs.</p>
          </div>
        )}
      </div>
      {bought.length > 0 && <p className="text-[12px] text-muted mt-3">Bought: {bought.map((b) => b.name).join(", ")}</p>}
    </section>
  );
}

/* the freedom day as a departure board: the new date in big split-flap letters that cascade when it moves,
   a status like a flight ("on time", "early by 3 months", "delayed by 8 months"), and the two reference dates below */
function FreedomBoard({ revised, planned, pace, today, pct, touched }: { revised: Date | null; planned: Date | null; pace: Date | null; today: Date; pct: number; touched: boolean }) {
  const ref = planned ?? pace;
  const late = revised && ref ? Math.round((revised.getTime() - ref.getTime()) / 864e5) : 0;
  const onTime = Math.abs(late) <= 15;
  // how strongly the board leans green (ahead) or red (behind): 0 on time, up to 1 at a year either way
  const lean = onTime ? 0 : Math.min(1, 0.5 + Math.abs(late) / 365 * 0.5);
  const status = !revised ? "NOT SET" : onTime ? (planned ? "ON TIME" : "NO DATE AGREED") : late < 0 ? `EARLY BY ${span(-late).toUpperCase()}` : `DELAYED BY ${span(late).toUpperCase()}`;
  const kind = onTime ? "ontime" : late < 0 ? "early" : "late";
  const fmt = (d: Date | null) => (d ? `${String(d.getDate()).padStart(2, "0")} ${d.toLocaleDateString("en-IN", { month: "short" }).toUpperCase()} ${d.getFullYear()}` : "-- --- ----");
  const away = revised ? span((revised.getTime() - today.getTime()) / 864e5) : "";
  return (
    <div className={`fb fb-${kind} mt-3`} style={{ ["--g" as string]: late < 0 ? lean : 0, ["--r" as string]: late > 0 ? lean : 0 }}>
      <div className="fb-top">
        <span className="fb-label">Freedom day{touched ? " · with your changes" : ""}</span>
        <span className="fb-status" aria-live="polite"><i />{status}</span>
      </div>
      <div className="fb-row" aria-label={revised ? `Freedom day ${revised.toDateString()}` : "Freedom day not set"}>
        {fmt(revised).split("").map((ch, i) => ch === " " ? <span key={i} className="fb-gap" /> : <Flap key={i} ch={ch} delay={i * 35} />)}
      </div>
      <div className="fb-foot">
        {away && <span className="fb-away">{away} away</span>}
        <span className="fb-pct">{pct > 0 && pct < 0.01 ? "<1" : Math.round(pct * 100)}% of your freedom fund saved</span>
      </div>
      <div className="fb-refs">
        <div><span>Agreed date</span><b>{planned ? fmtDate(planned) : "not agreed yet"}</b></div>
        <div><span>At today&apos;s pace</span><b>{pace ? fmtDate(pace) : "no saving yet"}</b></div>
      </div>
    </div>
  );
}

function Flap({ ch, delay }: { ch: string; delay: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(ch);
  const [prev, setPrev] = useState(ch);
  const [n, setN] = useState(0);
  // the two moving leaves exist only while a flip plays: left in place they sit exactly on top of the still digit,
  // and two layers on one plane shimmer when the screen is captured (screen share)
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (ch === shown) return;
    const t = setTimeout(() => { setPrev(shown); setShown(ch); setN((x) => x + 1); setLive(true); }, reduce ? 0 : delay);
    return () => clearTimeout(t);
  }, [ch]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="flap">
      <span className="flap-half flap-t"><span>{shown}</span></span>
      <span className="flap-half flap-b"><span>{shown}</span></span>
      {live && n > 0 && !reduce && (
        <>
          <span key={"a" + n} className="flap-half flap-t flap-fold"><span>{prev}</span></span>
          <span key={"b" + n} className="flap-half flap-b flap-drop" onAnimationEnd={() => setLive(false)}><span>{shown}</span></span>
        </>
      )}
    </span>
  );
}
