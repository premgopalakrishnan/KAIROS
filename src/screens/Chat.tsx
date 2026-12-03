"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue } from "motion/react";
import { ArrowUp, X } from "lucide-react";
import { fmt, monthKey, spanLabel, sumBy, isVariableSpend } from "@/engine/engine";
import { useModel, type Model } from "@/lib/model";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { parseAmount } from "@/lib/parse";
import { Mark } from "@/ui/kit";
import { recordLine } from "./QuickAdd";
import { fmtDate } from "./Home";

type Visual = { kind: "bar" | "table"; dataset: string; title?: string };
interface Msg { role: "user" | "assistant"; content: string; visual?: Visual | null; proposal?: { label: string; patch: Record<string, number> } | null }

const SUGGEST = ["Where am I leaking?", "How am I doing on my goals?", "Can I afford an iPhone for 80k?", "Spend by category this month", "What's due before payday?"];

/** Everything the assistant may quote. All numbers come from the money engine — the model never computes them. */
function facts(m: Model, txns: ReturnType<typeof useStore>["data"] extends infer D ? D extends { transactions: infer T } ? T : never : never, question: string) {
  const month = (txns as { txn_date: string; amount: number; direction: string; category_id: string | null; commitment_id: string | null; merchant_id: string | null; merchant_raw: string | null }[]);
  const thisMonth = month.filter((t) => monthKey(t.txn_date) === m.month && t.direction === "debit" && m.bucketOf(t.category_id) !== "transfer");
  const amt = parseAmount(question);
  const datasets: Record<string, { label: string; value: number; note?: string }[]> = {
    spend_by_category_this_month: sumBy(thisMonth as never[], m.categoryName as never, (t: { amount: number }) => t.amount).map((r) => ({ label: r.key, value: r.value })),
    spend_by_store_this_month: sumBy(thisMonth as never[], m.merchantName as never, (t: { amount: number }) => t.amount).slice(0, 10).map((r) => ({ label: r.key, value: r.value })),
    leaks: m.leaks.map((l) => ({ label: `${l.merchant} (${l.kind.replace("_", " ")})`, value: l.monthly, note: `${spanLabel(l.daysPerMonth)} of ${m.focus?.name} a month` })),
    days_won_by_month: m.history.map((h) => ({ label: h.month, value: h.days ?? 0, note: `surplus ₹${fmt(h.surplus.value)}` })),
    goals: m.goalStates.map((g) => ({ label: g.goal.name, value: g.saved, note: `target ₹${fmt(g.goal.target)}, arrives ${g.proj.arrival}, target date ${g.goal.target_date}, ${g.vsPlan !== null ? (g.vsPlan >= 0 ? spanLabel(g.vsPlan) + " ahead of plan" : spanLabel(g.vsPlan) + " behind plan") : ""}, saving ₹${fmt(g.monthly)}/month` })),
    kitties: m.kitties.map((k) => ({ label: k.category?.name ?? "", value: k.spent, note: `limit ₹${fmt(k.kitty.monthly_limit)}, ${Math.round(k.pct * 100)}% used, ${k.state}` })),
    upcoming_30_days: m.upcoming.map((u) => ({ label: `${u.label} on ${u.date}`, value: u.amount, note: u.kind })),
    variable_spend_last_7_days: [{ label: "total", value: month.filter((t) => t.txn_date >= new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10) && isVariableSpend(t as never, m.bucketOf)).reduce((s, t) => s + t.amount, 0) }],
  };
  return {
    today: m.today,
    focus_goal: m.focus?.name,
    focus_goal_monthly_saving: m.focusMonthly,
    safe_to_spend_per_day: m.safe?.value,
    days_to_payday: m.cycle.daysLeft,
    payday: m.cycle.next,
    this_month_days_won_on_focus: m.thisMonth?.days,
    plan_split_monthly: m.split,
    take_home: m.th,
    what_if: amt ? { amount: amt, days_later_on_focus: m.costInDays(amt).value, days_of_safe_spend: m.safe?.value ? Math.round(amt / m.safe.value) : null } : null,
    datasets,
  };
}

/** A message that records a spend ("I spent 10,000 on a new phone") is handled locally — no AI call. */
const LOGLIKE = /\b(spent|paid|bought|gave|got paid|received|credited|salary)\b/i;

export default function Chat() {
  const m = useModel();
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
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);

  const opening = useMemo(() => {
    if (!m) return "";
    const h = new Date(Date.now() + 330 * 60_000).getUTCHours();
    const g = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    const fs = m.goalStates.find((s) => s.goal.id === m.focus?.id);
    const line = fs?.vsPlan != null ? `You're ${spanLabel(fs.vsPlan)} ${fs.vsPlan >= 0 ? "ahead" : "behind"} on ${m.focus?.name}.` : "";
    return `${g}, ${data?.profile.name ?? ""}. ${line}`;
  }, [m, data?.profile.name]);

  if (!m || !data) return null;

  const send = async (q: string) => {
    if (!q.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      if (LOGLIKE.test(q) && parseAmount(q) && !/\?$/.test(q.trim()) && !/afford|should|can i/i.test(q)) {
        const r = await recordLine(q, { categories: data.categories, costInDays: (n) => m.costInDays(n).value, focusName: m.focus?.name });
        setMsgs([...next, { role: "assistant", content: r.reply }]);
        if (r.ok) refresh(["transactions"]);
      } else if (LOGLIKE.test(q) && !parseAmount(q)) {
        setMsgs([...next, { role: "assistant", content: "How much was it?" }]);
      } else {
        const r = await callFn<{ text: string; visual?: Visual | null; proposal?: Msg["proposal"] }>("chat", {
          message: q,
          history: next.slice(-6, -1).map((mm) => ({ role: mm.role, content: mm.content })),
          facts: facts(m, data.transactions as never, q),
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
          className="fixed z-40 right-4 md:right-8 w-14 h-14 rounded-full grad-diag border border-line shadow-2xl grid place-items-center touch-none"
          style={{ x, y, bottom: "calc(92px + var(--safe-b))" }}
          drag dragMomentum={false} dragConstraints={{ left: -(typeof window !== "undefined" ? window.innerWidth - 90 : 300), right: 0, top: -(typeof window !== "undefined" ? window.innerHeight - 200 : 500), bottom: 60 }}
          onDragStart={() => { dragged.current = true; }}
          onDragEnd={() => { try { localStorage.setItem("kairos.bubble", JSON.stringify({ x: x.get(), y: y.get() })); } catch {} setTimeout(() => (dragged.current = false), 50); }}
          onClick={() => { if (!dragged.current) setOpen(true); }}
          whileTap={{ scale: 0.95 }}
          initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
        >
          <Mark size={34} progress={0.72} />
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
            <div className="grad flex items-center justify-between px-4 h-14 shrink-0">
              <div className="flex items-center gap-2"><Mark size={28} progress={0.72} /><b>Kairos</b></div>
              <button aria-label="Close" className="press w-9 h-9 grid place-items-center rounded-full bg-black/20" onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <Bubble role="assistant"><span className="serif text-[20px]">{opening}</span></Bubble>
              {msgs.map((mm, i) => (
                <Bubble key={i} role={mm.role}>
                  <div className="whitespace-pre-wrap">{mm.content}</div>
                  {mm.visual && <VisualView v={mm.visual} m={m} txns={data.transactions as never} q={msgs[i - 1]?.content ?? ""} />}
                  {mm.proposal && <ProposalCard p={mm.proposal} />}
                </Bubble>
              ))}
              {busy && <Bubble role="assistant"><span className="inline-flex gap-1">{[0, 1, 2].map((i) => <motion.span key={i} className="w-1.5 h-1.5 rounded-full bg-ink2" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1, delay: i * 0.15 }} />)}</span></Bubble>}
              <div ref={end} />
            </div>
            <div className="px-3 pt-2 flex gap-2 overflow-x-auto no-scrollbar shrink-0">
              {SUGGEST.map((s) => <button key={s} className="chip shrink-0" onClick={() => send(s)}>{s}</button>)}
            </div>
            <form className="p-3 flex gap-2 shrink-0" style={{ paddingBottom: "calc(12px + var(--safe-b))" }} onSubmit={(e) => { e.preventDefault(); send(text); }}>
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
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className={`max-w-[88%] text-[14px] leading-relaxed ${role === "user" ? "ml-auto bg-accent text-[#2a1230] rounded-2xl rounded-br-md px-3.5 py-2.5" : "card-soft rounded-2xl rounded-bl-md px-3.5 py-2.5"}`}>
      {children}
    </motion.div>
  );
}

function VisualView({ v, m, txns, q }: { v: Visual; m: Model; txns: never; q: string }) {
  const { eye } = useStore();
  const rows = (facts(m, txns, q).datasets[v.dataset] ?? []).slice(0, 10);
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const money = (n: number) => (eye ? "₹••••" : `₹${fmt(n)}`);
  const isDays = v.dataset === "days_won_by_month";
  return (
    <div className="mt-3 rounded-xl bg-black/15 p-3">
      {v.title && <div className="text-[12px] font-bold text-ink2 mb-2">{v.title}</div>}
      {v.kind === "bar" ? (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.label}>
              <div className="flex justify-between text-[12px]"><span className="truncate pr-2">{isDays ? fmtDate(r.label + "-01").replace(/^\d+ /, "") : r.label}</span><b>{isDays ? `${r.value >= 0 ? "+" : ""}${r.value}d` : money(r.value)}</b></div>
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
    // kitty limit changes are the one kind of change chat may apply; plan changes go through Edit plan
    for (const [cat, limit] of Object.entries(p.patch)) {
      const c = data!.categories.find((x) => x.name === cat);
      if (!c) continue;
      await sb().from("kitties").upsert({ category_id: c.id, monthly_limit: limit }, { onConflict: "user_id,category_id" });
    }
    setDone(true); refresh(["kitties"]);
  };
  return (
    <div className="mt-3 rounded-xl border border-gold/50 p-3">
      <div className="text-[13px] font-semibold">{p.label}</div>
      <button className="btn btn-primary h-9 mt-2" disabled={done} onClick={apply}>{done ? "Applied" : "Tap to apply"}</button>
    </div>
  );
}
