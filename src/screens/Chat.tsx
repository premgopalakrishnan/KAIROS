"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp } from "lucide-react";
import { fmt } from "@/engine/engine";
import { monthOf, timeLabel } from "@/engine/budget";
import { useKairos, type Kairos } from "@/lib/kairos";
import { firstName } from "@/lib/fmt";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { parseAmount } from "@/lib/parse";

type Visual = { kind: "bar" | "table"; dataset: string; title?: string };
interface Msg { role: "user" | "assistant"; content: string; visual?: Visual | null; proposal?: { label: string; patch: Record<string, number> } | null }


/** Everything the assistant may quote. All numbers come from the money engine; the model never computes them. */
const monthLabelS = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric" });

export function facts(k: Kairos, question: string) {
  const thisMonth = k.txns.filter((t) => monthOf(t.txn_date) === k.month && t.direction === "debit" && k.bucketOf(t) !== "transfer");
  const sum = (xs: typeof thisMonth, key: (t: (typeof thisMonth)[number]) => string) => {
    const m = new Map<string, number>();
    for (const t of xs) m.set(key(t), (m.get(key(t)) ?? 0) + t.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value: Math.round(value) }));
  };
  const amt = parseAmount(question);
  const datasets: Record<string, { label: string; value: number; note?: string }[]> = {
    spend_by_category_this_month: sum(thisMonth, (t) => k.categoryName(t)),
    spend_by_store_this_month: sum(thisMonth, (t) => k.merchantName(t)).slice(0, 10),
    online_shopping_this_month: sum(thisMonth.filter((t) => t.online), (t) => k.merchantName(t)),
    budget_vs_spent: k.status.lines.map((l) => ({ label: l.cat.name, value: Math.round(l.spent), note: `target ₹${Math.round(l.target)}, ${Math.round(l.pct * 100)}% used, ${l.state}, bucket ${l.bucket}` })),
    wish_list: k.wishes.map((x) => ({ label: x.wish.name, value: x.wish.amount, note: `${x.state === "ready" ? "ready now" : x.state === "soon" ? `in about ${x.months} months` : "hold for now"}, ${timeLabel(x.days)} of extra work` })),
    income_this_month: k.inc.map((s) => ({ label: s.stream.label ?? s.stream.kind, value: s.received, note: `expected ₹${s.stream.amount_monthly} by day ${s.dueDay}, ${s.state}` })),
  };
  const g = k.goal;
  return {
    goal: g ? { name: g.name, amount: g.input.amount, saved: Math.round(g.input.saved), progress_pct: Math.round(g.pct * 100), saving_pace_per_month: Math.round(g.input.pace), reach_at_pace: g.eta ? monthLabelS(g.eta) : "never at this pace", time_to_reach: timeLabel(g.months * 30), agreed_date: g.date ?? "not agreed", needed_per_month_for_date: g.need ? Math.round(g.need.perMonth) : null, gap_per_month: g.need ? Math.round(g.need.gap) : null, on_track: g.onTrack } : "no goal set yet",
    purchase_delay_on_goal: amt && g && g.input.pace ? timeLabel((amt / g.input.pace) * 30) : null,
    today: k.today,
    expected_income_monthly: k.income.value,
    bucket_targets_monthly: k.totals,
    free_daily_earning: Math.round(k.fde.value),
    time_banked: timeLabel(k.banked.days.value),
    time_banked_this_month: timeLabel(k.banked.thisMonthDays),
    saved_total: Math.round(k.banked.saved),
    safe_to_spend_today: k.safe.value,
    daily_living_left_this_month: Math.round(k.status.buckets.living.left),
    alerts: k.alerts.map((a) => `${a.title}. ${a.body}`),
    what_if: amt ? { amount: amt, extra_days_of_work: timeLabel(k.days(amt)), days_of_safe_spend: k.safe.value ? Math.round(amt / k.safe.value) : null } : null,
    datasets,
  };
}

const SUGGEST_UNCLE = ["How did I do this month?", "Can I buy the top thing on my wish list?", "Where am I wasting money?", "How do I reach freedom sooner?"];

/* Kairos lives here, in Plan: always open, one running thread. "Welcome back" each visit; the earlier thread opens on a tap. */
export function KairosPanel() {
  const k = useKairos();
  const { data, eye } = useStore();
  const persona = (data?.profile as { kairos_persona?: { name?: string } } | undefined)?.kairos_persona;
  const name = persona?.name?.trim() || "Kairos";
  const me = (firstName(data?.hh.name) || data?.profile.name || "?").slice(0, 1).toUpperCase();
  const [past, setPast] = useState<Msg[]>([]);
  const [showPast, setShowPast] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sb().from("chat_messages").select("role,content,payload,created_at").order("created_at", { ascending: false }).limit(60)
      .then(({ data: rows }) => setPast(((rows ?? []) as { role: "user" | "assistant"; content: string; payload: { visual?: Visual; proposal?: Msg["proposal"] } | null }[]).reverse().map((r) => ({ role: r.role, content: r.content, visual: r.payload?.visual ?? null, proposal: r.payload?.proposal ?? null }))));
  }, []);
  useEffect(() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }, [msgs, busy, showPast]);
  const sendRef = useRef<(q: string) => void>(() => {});
  const ready = !!k && !!data;
  useEffect(() => {
    if (!ready) return;
    const take = () => { let q: string | null = null; try { q = sessionStorage.getItem("kairos.ask"); sessionStorage.removeItem("kairos.ask"); } catch {} if (q) setTimeout(() => sendRef.current(q!), 250); };
    take();
    window.addEventListener("kairos:ask", take);
    return () => window.removeEventListener("kairos:ask", take);
  }, [ready]);
  const opening = useMemo(() => {
    if (!k) return "";
    const nm = firstName(data?.hh.name) || data?.profile.name || "";
    return `Welcome back${nm ? ", " + nm : ""}. I've got chai. You've got a money question. Go on.`;
  }, [k, data?.hh.name, data?.profile.name]);
  if (!k || !data) return null;

  const send = async (q: string) => {
    if (!q.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      const history = [...past.slice(-6), ...next.slice(0, -1)].slice(-8).map((m) => ({ role: m.role, content: m.content }));
      const r = await callFn<{ text: string; visual?: Visual | null; proposal?: Msg["proposal"] }>("chat", { message: q, history, facts: facts(k, q), hide_amounts: eye });
      setMsgs([...next, { role: "assistant", content: r.text, visual: r.visual, proposal: r.proposal }]);
      sb().from("chat_messages").insert([{ role: "user", content: q }, { role: "assistant", content: r.text, payload: { visual: r.visual, proposal: r.proposal } }]).then(() => {});
    } catch (e) {
      setMsgs([...next, { role: "assistant", content: `Even I need a moment. (${(e as Error).message})` }]);
    }
    setBusy(false);
  };
  sendRef.current = send;


  return (
    <section className="card kairos-panel flex flex-col overflow-hidden h-full">
      <div className="kairos-head shrink-0">
        <div className={`uncle-art ${busy ? "uncle-think" : ""}`} aria-hidden><span className="uncle-glow" /><img src="/brand/kairos-uncle.webp" alt="" width={236} height={190} /></div>
        <div className="min-w-0 flex-1 self-center py-4">
          <div className="serif text-[26px] md:text-[30px] leading-none">Talk to {name}</div>
          <div className="text-[13px] text-muted mt-1.5">{busy ? <span className="uncle-status">thinking it over…</span> : "Your money uncle · blunt, sarcastic, usually right"}</div>
        </div>
        <div className="flex flex-col items-end justify-end gap-2 py-3 pr-3 shrink-0">
          {past.length > 0 && <button className="chip h-7 text-[12px]" onClick={() => setShowPast((v) => !v)}>{showPast ? "Hide earlier" : `Earlier (${Math.ceil(past.length / 2)})`}</button>}
        </div>
      </div>
      <div ref={scroller} className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[260px]">
        <AnimatePresence initial={false}>
          {showPast && (
            <motion.div key="past" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden space-y-3">
              {past.map((mm, i) => (
                <Bubble key={"p" + i} role={mm.role} initial={me}><div className="whitespace-pre-wrap">{mm.content}</div></Bubble>
              ))}
              <div className="flex items-center gap-2 text-[11px] text-muted font-bold uppercase tracking-wide"><span className="h-px flex-1 bg-[color:var(--glass-edge)]" />today<span className="h-px flex-1 bg-[color:var(--glass-edge)]" /></div>
            </motion.div>
          )}
        </AnimatePresence>
        <Bubble role="assistant"><span>{opening}</span></Bubble>
        {msgs.map((mm, i) => (
          <Bubble key={i} role={mm.role} initial={me}>
            <div className="whitespace-pre-wrap">{mm.content}</div>
            {mm.visual && <VisualView v={mm.visual} k={k} q={msgs[i - 1]?.content ?? ""} />}
            {mm.proposal && <ProposalCard p={mm.proposal} />}
          </Bubble>
        ))}
        {busy && <div className="flex items-center gap-2 pl-1 text-[13.5px] italic text-ink2"><motion.span className="w-2 h-2 rounded-full" style={{ background: "#A5729B" }} animate={{ opacity: [0.35, 1, 0.35], scale: [0.9, 1.1, 0.9] }} transition={{ repeat: Infinity, duration: 1.2 }} />{name} is thinking…</div>}
      </div>
      {msgs.length === 0 && (
        <div className="px-3 pb-1 flex gap-2 overflow-x-auto no-scrollbar shrink-0">
          {SUGGEST_UNCLE.map((s) => <button key={s} className="chip shrink-0" onClick={() => send(s)}>{s}</button>)}
        </div>
      )}
      <form className="p-3 flex gap-2 shrink-0 border-t border-[color:var(--glass-edge)]" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input className="input" placeholder={`Ask ${name}…`} value={text} onChange={(e) => setText(e.target.value)} />
        <button aria-label="Send" className="btn btn-primary w-12 p-0 shrink-0" disabled={!text.trim() || busy}><ArrowUp size={18} /></button>
      </form>
    </section>
  );
}

function Bubble({ role, children, initial }: { role: "user" | "assistant"; children: React.ReactNode; initial?: string }) {
  if (role === "user" && initial) return (
    <div className="flex items-end justify-end gap-2">
      <Bubble role="user">{children}</Bubble>
      <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center text-white text-[13px] font-bold" style={{ background: "#8B456F" }}>{initial}</span>
    </div>
  );
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className={`max-w-[88%] text-[14px] leading-relaxed ${role === "user" ? "ml-auto btn-primary rounded-2xl rounded-br-md px-3.5 py-2.5" : "card-soft rounded-2xl rounded-bl-md px-3.5 py-2.5"}`}>
      {children}
    </motion.div>
  );
}

function VisualView({ v, k, q }: { v: Visual; k: Kairos; q: string }) {
  const { eye } = useStore();
  const rows = (facts(k, q).datasets[v.dataset] ?? []).slice(0, 10);
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const money = (n: number) => (eye ? "₹••••" : `₹${fmt(n)}`);
  const isDays = false;
  return (
    <div className="mt-3 rounded-xl card-soft p-3">
      {v.title && <div className="text-[12px] font-bold text-ink2 mb-2">{v.title}</div>}
      {v.kind === "bar" ? (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.label}>
              <div className="flex justify-between text-[12px]"><span className="truncate pr-2">{r.label}</span><b>{isDays ? `${r.value >= 0 ? "+" : ""}${r.value}d` : money(r.value)}</b></div>
              <div className="h-1.5 rounded-full bg-line mt-1 overflow-hidden"><motion.div className={`h-full rounded-full ${r.value < 0 ? "bg-bad" : "bg-accent"}`} style={{ originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: Math.abs(r.value) / max }} transition={{ duration: 0.5 }} /></div>
            </div>
          ))}
        </div>
      ) : (
        <table className="w-full text-[12px]">
          <tbody>{rows.map((r) => <tr key={r.label} className="border-b border-line last:border-0"><td className="py-1.5 pr-2">{r.label}{r.note && <div className="text-muted">{r.note}</div>}</td><td className="py-1.5 text-right font-bold">{isDays ? `${r.value}d` : money(r.value)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

function ProposalCard({ p }: { p: NonNullable<Msg["proposal"]> }) {
  const { data, refresh } = useStore();
  const [done, setDone] = useState(false);
  const apply = async () => {
    // budget target changes are the one kind of change chat may apply
    for (const [cat, target] of Object.entries(p.patch)) {
      const c = data!.categories.find((x) => x.user_id && x.name.toLowerCase() === cat.toLowerCase());
      if (c) await sb().from("categories").update({ monthly_target: target }).eq("id", c.id);
    }
    setDone(true); refresh(["categories"]);
  };
  return (
    <div className="mt-3 tile tint-gold p-3">
      <div className="text-[13px] font-semibold">{p.label}</div>
      <button className="btn btn-primary h-9 mt-2" disabled={done} onClick={apply}>{done ? "Applied" : "Tap to apply"}</button>
    </div>
  );
}
