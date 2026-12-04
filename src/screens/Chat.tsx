"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { FACES, moodFace, moodSay, waitingScript, type Face } from "@/lib/mood";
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
interface Msg { role: "user" | "assistant"; content: string; failed?: boolean; q?: string; mood?: string | null; visual?: Visual | null; proposal?: { label: string; patch: Record<string, number> } | null }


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
    goal: g ? { name: g.name, amount: g.input.amount, saved: Math.round(g.input.saved), progress_pct: Math.round(g.pct * 100), saving_pace_per_month: Math.round(g.input.pace), reach_at_pace: g.eta ? monthLabelS(g.eta) : "never at this pace", time_to_reach: timeLabel(g.months * 30), agreed_date: k.planDate ?? "not agreed", needed_per_month_for_date: g.need ? Math.round(g.need.perMonth) : null, gap_per_month: g.need ? Math.round(g.need.gap) : null, on_track: g.onTrack } : "no goal set yet",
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


/* Kairos lives here, in Plan: always open, one running thread. "Welcome back" each visit; the earlier thread opens on a tap. */
export type Scenario = { changed: boolean; summary: Record<string, unknown> } | null;
export function KairosPanel({ scenario = null, topWish = null }: { scenario?: Scenario; topWish?: { name: string; amount: number } | null }) {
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [nod, setNod] = useState(0);
  const [wait, setWait] = useState<{ face: Face; lines: string[] } | null>(null);
  const [line, setLine] = useState(0);
  useEffect(() => { if (!wait) return; setLine(0); const t = setInterval(() => setLine((x) => Math.min(x + 1, wait.lines.length - 1)), 1700); return () => clearInterval(t); }, [wait]);

  useEffect(() => {
    sb().from("chat_messages").select("role,content,payload,created_at").order("created_at", { ascending: false }).limit(60)
      .then(({ data: rows }) => setPast(((rows ?? []) as { role: "user" | "assistant"; content: string; payload: { visual?: Visual; proposal?: Msg["proposal"]; mood?: string } | null }[]).reverse().map((r) => ({ role: r.role, content: r.content, visual: r.payload?.visual ?? null, proposal: r.payload?.proposal ?? null, mood: r.payload?.mood ?? null }))));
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

  const send = async (q: string, base?: Msg[]) => {
    if (!q.trim() || busy) return;
    const next: Msg[] = [...(base ?? msgs), { role: "user", content: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      const history = [...past.slice(-6), ...next.slice(0, -1)].filter((m) => !m.failed).slice(-8).map((m) => ({ role: m.role, content: m.content }));
      const base = facts(k, q);
      setWait(waitingScript(q, base, name, eye));
      const f = { ...base, what_if_sliders: scenario?.changed ? scenario.summary : scenario ? { ...scenario.summary, note: "no sliders moved" } : null };
      const r = await callFn<{ text: string; visual?: Visual | null; proposal?: Msg["proposal"]; mood?: string | null }>("chat", { message: q, history, facts: f, hide_amounts: eye });
      setMsgs([...next, { role: "assistant", content: r.text, visual: r.visual, proposal: r.proposal, mood: r.mood ?? null }]);
      setNod((n) => n + 1);
      sb().from("chat_messages").insert([{ role: "user", content: q }, { role: "assistant", content: r.text, payload: { visual: r.visual, proposal: r.proposal, mood: r.mood ?? null } }]).then(() => {});
    } catch (e) {
      const why = (e as Error).message || "";
      const msg = /fetch|network|Failed to send/i.test(why) ? "Couldn't reach Kairos. Check your connection and try again." : `Kairos couldn't answer that one (${why.slice(0, 140)}). Try again.`;
      setMsgs([...next, { role: "assistant", content: msg, failed: true, q }]);
    }
    setWait(null); setBusy(false);
  };
  sendRef.current = send;
  const retry = (i: number) => { const m = msgs[i]; if (m?.q) send(m.q, msgs.slice(0, i - 1)); };
  const chips = [
    scenario?.changed ? "Show me what changed" : null,
    "How did I do this month?",
    topWish && topWish.amount > 0 ? `Can I afford the ${topWish.name}?` : null,
    "Where am I wasting money?",
    "What's safe to spend this week?",
    "How do I reach freedom sooner?",
    "What bills are coming up?",
  ].filter(Boolean) as string[];
  const active = msgs.length > 0 || showPast;
  const lastMood = [...msgs].reverse().find((m) => m.role === "assistant")?.mood ?? null;
  const face: Face = busy && wait ? wait.face : lastMood ? moodFace(lastMood) : "neutral";

  return (
    <section className="card kairos-panel flex flex-col overflow-hidden h-full" aria-label={`Talk to ${name}`}>
      <div className={`kairos-head shrink-0 ${active ? "kh-compact" : "kh-hero"}`}>
        <Portrait face={face} size={active ? "sm" : "lg"} nod={nod} />
        <div className="min-w-0 flex-1 self-center">
          <h2 className={`serif leading-none ${active ? "text-[22px]" : "text-[28px] md:text-[32px]"}`}>Talk to {name}</h2>
          <div className="text-[13px] text-muted mt-1.5 kh-sub" aria-live="polite">{busy && wait ? <span className="kh-line">{FACE_WORD[wait.face]}</span> : lastMood ? <span className="kh-line">{name} {moodSay(lastMood)}</span> : "AI money guide"}</div>
        </div>
        {past.length > 0 && <div className="self-end pb-3 pr-3 shrink-0"><button className="chip h-7 text-[12px]" onClick={() => setShowPast((v) => !v)}>{showPast ? "Hide earlier" : `Earlier (${Math.ceil(past.length / 2)})`}</button></div>}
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
            {mm.role === "assistant" && moodSay(mm.mood) && <div className="mood-cap">{name} {moodSay(mm.mood)}</div>}
            <div className="whitespace-pre-wrap">{mm.content}</div>
            {mm.failed && <button className="chip h-7 mt-2" onClick={() => retry(i)}>Try again</button>}
            {mm.visual && <VisualView v={mm.visual} k={k} q={msgs[i - 1]?.content ?? ""} />}
            {mm.proposal && <ProposalCard p={mm.proposal} />}
          </Bubble>
        ))}
        <div aria-live="polite" className="min-h-0">{busy && <div className="flex items-center gap-2 pl-1 text-[13.5px] italic text-ink2"><span className="w-2 h-2 rounded-full think-dot" style={{ background: "#A5729B" }} /><span key={line} className="kh-line">{wait ? wait.lines[line] : `${name} is thinking…`}</span></div>}</div>
      </div>
      <div className="px-3 pt-2 pb-1 flex gap-2 overflow-x-auto no-scrollbar shrink-0" aria-label="Suggested questions">
        {chips.filter((c) => !msgs.some((m) => m.role === "user" && m.content === c)).slice(0, 5).map((c) => <button key={c} type="button" className="chip h-8 shrink-0" disabled={busy} onClick={() => send(c)}>{c}</button>)}
      </div>
      <form className="p-3 flex gap-2 shrink-0 border-t border-[color:var(--glass-edge)]" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input ref={inputRef} aria-label={`Ask ${name}`} className="input" placeholder={`Ask ${name}…`} value={text} onChange={(e) => setText(e.target.value)} />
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

const FACE_WORD: Record<Face, string> = { neutral: "listening", thinking: "thinking it over", pleased: "trying not to smile", skeptical: "suspicious already", reassuring: "listening carefully" };

/* Kairos himself: five drawn expressions in one fixed frame, cross-faded (instant with reduced motion), all preloaded */
export function Portrait({ face, size, nod }: { face: Face; size: "lg" | "sm"; nod: number }) {
  return (
    <div className={`kp kp-${size}`} key={size} data-motion="greet">
      <div className="kp-frame" key={"n" + nod} data-motion={nod ? "nod" : undefined}>
        {FACES.map((f) => <img key={f} src={`/brand/kairos-${f}.webp`} alt="" width={360} height={360} className={f === face ? "on" : ""} decoding="async" />)}
      </div>
    </div>
  );
}
