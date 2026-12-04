"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue } from "motion/react";
import { ArrowUp, X } from "lucide-react";
import { fmt } from "@/engine/engine";
import { monthOf, timeLabel } from "@/engine/budget";
import { useKairos, type Kairos } from "@/lib/kairos";
import { firstName, greeting } from "@/lib/fmt";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { parseAmount } from "@/lib/parse";
import { Mark } from "@/ui/kit";
import { recordLine } from "./QuickAdd";

type Visual = { kind: "bar" | "table"; dataset: string; title?: string };
interface Msg { role: "user" | "assistant"; content: string; visual?: Visual | null; proposal?: { label: string; patch: Record<string, number> } | null }

const SUGGEST = ["How am I doing this month?", "What can I buy from my wish list?", "Can I afford a phone for 80k?", "Where is my money going?", "Online shopping this month", "Which category is over?"];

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

/** A message that records a spend ("I spent 10,000 on a new phone") is handled locally — no AI call. */
const LOGLIKE = /\b(spent|paid|bought|gave|got paid|received|credited|salary)\b/i;

export default function Chat() {
  const k = useKairos();
  const { data, refresh, eye } = useStore();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const x = useMotionValue(0), y = useMotionValue(0);
  const dragged = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { const p = JSON.parse(localStorage.getItem("kairos.bubble") || "null"); if (p) { x.set(p.x); y.set(p.y); } } catch {}
  }, [x, y]);
  // "Ask Kairos" buttons elsewhere open the chat with a question
  const form = useRef<HTMLFormElement>(null);
  const [auto, setAuto] = useState(0);
  useEffect(() => { if (auto) { const t = setTimeout(() => form.current?.requestSubmit(), 300); return () => clearTimeout(t); } }, [auto]);
  useEffect(() => {
    const on = (e: Event) => { const q = (e as CustomEvent<string>).detail; setOpen(true); if (q) { setText(q); setAuto(Date.now()); } };
    window.addEventListener("kairos:ask", on);
    return () => window.removeEventListener("kairos:ask", on);
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);

  const opening = useMemo(() => {
    if (!k) return "";
    return `${greeting()}, ${firstName(data?.hh.name) || data?.profile.name || ""}. You have ${timeLabel(k.banked.days.value)} banked, and ${k.safe.value ? "₹" + k.safe.value.toLocaleString("en-IN") : "nothing"} is safe to spend today.`;
  }, [k, data?.profile.name]);

  if (!k || !data) return null;

  const send = async (q: string) => {
    if (!q.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      if (LOGLIKE.test(q) && parseAmount(q) && !/\?$/.test(q.trim()) && !/afford|should|can i/i.test(q)) {
        const r = await recordLine(q, k);
        setMsgs([...next, { role: "assistant", content: r.reply }]);
        if (r.ok) refresh(["transactions"]);
      } else if (LOGLIKE.test(q) && !parseAmount(q)) {
        setMsgs([...next, { role: "assistant", content: "How much was it?" }]);
      } else {
        const r = await callFn<{ text: string; visual?: Visual | null; proposal?: Msg["proposal"] }>("chat", {
          message: q,
          history: next.slice(-6, -1).map((mm) => ({ role: mm.role, content: mm.content })),
          facts: facts(k, q),
          hide_amounts: eye,
        });
        setMsgs([...next, { role: "assistant", content: r.text, visual: r.visual, proposal: r.proposal }]);
        sb().from("chat_messages").insert([{ role: "user", content: q }, { role: "assistant", content: r.text, payload: { visual: r.visual, proposal: r.proposal } }]).then(() => {});
      }
    } catch (e) {
      setMsgs([...next, { role: "assistant", content: `I couldn't answer that just now (${(e as Error).message}).` }]);
    }
    setBusy(false);
  };

  return (
    <>
      {/* floating, draggable bubble */}
      {!open && (
        <motion.button
          aria-label="Ask Kairos"
          className="fixed z-40 right-4 md:right-8 w-14 h-14 rounded-[18px] glass grid place-items-center touch-none"
          style={{ x, y, bottom: "calc(92px + var(--safe-b))" }}
          drag dragMomentum={false} dragConstraints={{ left: -(typeof window !== "undefined" ? window.innerWidth - 90 : 300), right: 0, top: -(typeof window !== "undefined" ? window.innerHeight - 200 : 500), bottom: 60 }}
          onDragStart={() => { dragged.current = true; }}
          onDragEnd={() => { try { localStorage.setItem("kairos.bubble", JSON.stringify({ x: x.get(), y: y.get() })); } catch {} setTimeout(() => (dragged.current = false), 50); }}
          onClick={() => { if (!dragged.current) setOpen(true); }}
          whileTap={{ scale: 0.95 }}
          initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
        >
          <Mark size={40} />
        </motion.button>
      )}

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed z-50 inset-0 md:inset-auto md:right-6 md:bottom-6 md:w-[440px] md:h-[min(720px,calc(100dvh-48px))] card md:rounded-[22px] rounded-none flex flex-col overflow-hidden shadow-2xl"
            initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
            style={{ transformOrigin: "bottom right" }}
          >
            <div className="mast flex items-center justify-between px-4 h-14 shrink-0">
              <div className="flex items-center gap-2"><Mark size={28} /><b>Kairos</b></div>
              <button aria-label="Close" className="press w-9 h-9 grid place-items-center rounded-full bg-black/20" onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <Bubble role="assistant"><span className="font-semibold">{opening}</span></Bubble>
              {msgs.map((mm, i) => (
                <Bubble key={i} role={mm.role}>
                  <div className="whitespace-pre-wrap">{mm.content}</div>
                  {mm.visual && <VisualView v={mm.visual} k={k} q={msgs[i - 1]?.content ?? ""} />}
                  {mm.proposal && <ProposalCard p={mm.proposal} />}
                </Bubble>
              ))}
              {busy && <Bubble role="assistant"><span className="inline-flex gap-1">{[0, 1, 2].map((i) => <motion.span key={i} className="w-1.5 h-1.5 rounded-full bg-ink2" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1, delay: i * 0.15 }} />)}</span></Bubble>}
              <div ref={end} />
            </div>
            <div className="px-3 pt-2 flex gap-2 overflow-x-auto no-scrollbar shrink-0">
              {SUGGEST.map((s) => <button key={s} className="chip shrink-0" onClick={() => send(s)}>{s}</button>)}
            </div>
            <form ref={form} className="p-3 flex gap-2 shrink-0" style={{ paddingBottom: "calc(12px + var(--safe-b))" }} onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <input className="input" placeholder='Ask, or log: "spent 450 on lunch"' value={text} onChange={(e) => setText(e.target.value)} />
              <button aria-label="Send" className="btn btn-primary w-12 p-0 shrink-0" disabled={!text.trim() || busy}><ArrowUp size={18} /></button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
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
