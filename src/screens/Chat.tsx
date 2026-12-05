"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FACES, moodFace, moodSay, waitingScript, type Face } from "@/lib/mood";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp } from "lucide-react";
import { fmt } from "@/engine/engine";
import { inr, monthOf, timeLabel } from "@/engine/budget";
import { useKairos, type Kairos } from "@/lib/kairos";
import { firstName } from "@/lib/fmt";
import { useStore } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { parseAmount } from "@/lib/parse";
import { timeToReach } from "@/engine/goal";
import { monthRead } from "@/lib/insight";

type Visual = { kind: "donut" | "bar" | "table"; dataset: string; title?: string };
interface Msg { role: "user" | "assistant"; content: string; failed?: boolean; q?: string; mood?: string | null; visual?: Visual | null; proposal?: { label: string; patch: Record<string, number> } | null }


/** Everything the assistant may quote. All numbers come from the money engine; the model never computes them. */
const monthLabelS = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric" });

const BUCKET_WORD: Record<string, string> = { fixed: "Fixed", living: "Daily living", planned: "Planned extras", savings: "Savings", other: "To be clarified" };
/** The last six full-or-current months, for month-on-month questions. Computed here, never by the model. */
function byMonth(k: Kairos) {
  const months = [...new Set(k.txns.map((t) => monthOf(t.txn_date)))].sort().slice(-6);
  const tot = (m: string, f: (t: Kairos["txns"][number]) => boolean) => Math.round(k.txns.filter((t) => monthOf(t.txn_date) === m && f(t)).reduce((s, t) => s + t.amount, 0));
  const spend = (t: Kairos["txns"][number]) => t.direction === "debit" && !["transfer", "savings"].includes(k.bucketOf(t));
  return {
    spend_by_month_last_6: months.map((m) => ({ label: monthLabelS(m + "-01"), value: tot(m, spend) })),
    living_by_month_last_6: months.map((m) => ({ label: monthLabelS(m + "-01"), value: tot(m, (t) => t.direction === "debit" && k.bucketOf(t) === "living") })),
    saved_by_month_last_6: months.map((m) => ({ label: monthLabelS(m + "-01"), value: tot(m, (t) => t.direction === "debit" && k.bucketOf(t) === "savings") })),
    income_by_month_last_6: months.map((m) => ({ label: monthLabelS(m + "-01"), value: tot(m, (t) => t.direction === "credit" && !["transfer", "savings"].includes(k.bucketOf(t))) })),
    income_vs_spend_by_month: months.map((m) => { const inc = tot(m, (t) => t.direction === "credit" && k.bucketOf(t) !== "transfer"), out = tot(m, spend); return { label: monthLabelS(m + "-01"), value: inc - out, note: `in ₹${inc.toLocaleString("en-IN")}, spent ₹${out.toLocaleString("en-IN")}` }; }),
  };
}

/** The read he gave on a Plan page today (saved when it arrived), trimmed to what he said. */
function lastRead(k: Kairos, view: "month" | "next") {
  try {
    for (const eye of [0, 1]) {
      const v = localStorage.getItem(`kairos.review.${view}.${k.today}.${eye}`);
      if (v) { const r = JSON.parse(v) as { verdict: string; points?: { title: string; text: string }[] }; return { verdict: r.verdict, points: (r.points ?? []).map((p) => `${p.title}: ${p.text}`) }; }
    }
  } catch {}
  return null;
}

/** One amount in the question (a purchase, usually): the only two time figures Kairos may quote for it, both from the engine. */
function purchaseFacts(k: Kairos, amt: number) {
  const g = k.goal?.input;
  const today = new Date(k.today + "T00:00:00");
  const pace = Math.max(0, k.pace);
  const before = g ? timeToReach(g.amount, g.saved, pace, k.growth, today) : null;
  const after = g ? timeToReach(g.amount, Math.max(0, g.saved - amt), pace, k.growth, today) : null;
  const later = before && after ? Math.round((after.date.getTime() - before.date.getTime()) / 864e5) : null;
  return {
    price: amt,
    work_it_costs: timeLabel(k.days(amt)),
    work_it_costs_means: `every rupee you earn after fixed bills (${inr(Math.round(k.fde.value))} a day) going to this, with nothing spent on living. A measure of size, not a plan`,
    saving_time_it_equals: pace > 0 ? `${timeLabel(Math.round((amt / pace) * 30.44))} at your real saving pace of ${inr(Math.round(pace))} a month` : null,
    freedom_day_moves_later_by: later === null ? "unknown (no goal or no saving pace)" : later <= 0 ? "no change" : timeLabel(later),
    freedom_day_if_bought: after ? after.date.toISOString().slice(0, 10) : null,
    freedom_day_if_not: before ? before.date.toISOString().slice(0, 10) : null,
    share_of_everything_saved_pct: g && g.saved > 0 ? Math.round((amt / g.saved) * 100) : null,
    months_of_saving_it_equals: pace > 0 ? Math.round((amt / pace) * 10) / 10 : null,
  };
}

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
    // who added each wish goes as an id the server turns into a first name ("wanted by Piyush")
    wish_list: k.wishes.map((x) => ({ label: x.wish.name, value: x.wish.amount, note: `${x.state === "ready" ? "ready now" : x.state === "soon" ? `in about ${x.months} months` : "hold for now"}, ${timeLabel(x.days)} of extra work${x.wish.added_by ? `, wanted by uid:${x.wish.added_by}` : ""}` })),
    income_this_month: k.inc.map((s) => ({ label: s.stream.label ?? s.stream.kind, value: s.received, note: `expected ₹${s.stream.amount_monthly} by day ${s.dueDay}, ${s.state}` })),
    spend_by_bucket_this_month: sum(thisMonth, (t) => BUCKET_WORD[k.bucketOf(t)] ?? "Other"),
    ...byMonth(k),
  };
  const g = k.goal;
  return {
    goal: g ? { name: g.name, amount: g.input.amount, saved: Math.round(g.input.saved), progress_pct: Math.round(g.pct * 100), saving_pace_per_month: Math.round(g.input.pace), reach_at_pace: g.eta ? monthLabelS(g.eta) : "never at this pace", time_to_reach: timeLabel(g.months * 30), agreed_date: k.planDate ?? "not agreed", needed_per_month_for_date: g.need ? Math.round(g.need.perMonth) : null, gap_per_month: g.need ? Math.round(g.need.gap) : null, on_track: g.onTrack } : "no goal set yet",
    purchase: amt ? purchaseFacts(k, amt) : null,
    // what he already told them on the Plan pages, so "Ask him next" continues the same thought
    your_read_of_this_month: lastRead(k, "month"),
    your_read_of_next_month: lastRead(k, "next"),
    savings_moves_this_month: monthRead(k).levers.map((l) => ({ move: l.title, why: l.detail, rupees: l.monthly, every_month: !l.oneOff, freedom_sooner: l.oneOff ? `${timeLabel(l.days)} of work` : timeLabel(l.days) })),
    today: k.today,
    time_now: new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }),
    expected_income_monthly: k.income.value,
    bucket_targets_monthly: k.totals,
    free_daily_earning: Math.round(k.fde.value),
    time_banked: timeLabel(k.banked.days.value),
    time_banked_this_month: timeLabel(k.banked.thisMonthDays),
    saved_total: Math.round(k.banked.saved),
    safe_to_spend_today: k.safe.value,
    daily_living_left_this_month: Math.round(k.status.buckets.living.left),
    alerts: k.alerts.map((a) => `${a.title}. ${a.body}`),
    datasets,
  };
}


/* One conversation per visit, kept outside React so it survives the chat panel being rebuilt */
type ChatState = { past: Msg[]; pastLoaded: boolean; showPast: boolean; msgs: Msg[]; text: string; busy: boolean; wait: { face: Face; lines: string[] } | null; seed: number };
const talk = (() => {
  let st: ChatState = { past: [], pastLoaded: false, showPast: false, msgs: [], text: "", busy: false, wait: null, seed: Math.random() };
  const subs = new Set<() => void>();
  return {
    get: () => st,
    set: (p: Partial<ChatState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); },
    sub: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  };
})();

/* Kairos lives here, in Plan: always open, one running thread. "Welcome back" each visit; the earlier thread opens on a tap. */
export type Scenario = { changed: boolean; summary: Record<string, unknown> } | null;
export function KairosPanel({ scenario = null, topWish = null }: { scenario?: Scenario; topWish?: { name: string; amount: number } | null }) {
  const k = useKairos();
  const { data, eye } = useStore();
  const name = "Kairos";
  const me = (firstName(data?.hh.name) || data?.profile.name || "?").slice(0, 1).toUpperCase();
  // the conversation lives outside the panel: a resize, a tab switch or a layout change redraws it, never resets it,
  // and a reply that is still on its way lands in the thread even if the panel was rebuilt meanwhile
  const chat = useSyncExternalStore(talk.sub, talk.get, talk.get);
  const { past, showPast, msgs, text, busy, wait } = chat;
  const setPast = (v: Msg[]) => talk.set({ past: v, pastLoaded: true });
  const setShowPast = (f: (v: boolean) => boolean) => talk.set({ showPast: f(talk.get().showPast) });
  const setMsgs = (v: Msg[]) => talk.set({ msgs: v });
  const setText = (v: string) => talk.set({ text: v });
  const setBusy = (v: boolean) => talk.set({ busy: v });
  const setWait = (v: ChatState["wait"]) => talk.set({ wait: v });
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [nod, setNod] = useState(0);
  const [line, setLine] = useState(0);
  useEffect(() => { if (!wait) return; setLine(0); const t = setInterval(() => setLine((x) => Math.min(x + 1, wait.lines.length - 1)), 1700); return () => clearInterval(t); }, [wait]);

  useEffect(() => {
    if (talk.get().pastLoaded) return; // read once per visit, not on every redraw
    sb().from("chat_messages").select("role,content,payload,created_at").order("created_at", { ascending: false }).limit(60)
      .then(({ data: rows }) => { setPast(((rows ?? []) as { role: "user" | "assistant"; content: string; payload: { visual?: Visual; proposal?: Msg["proposal"]; mood?: string } | null }[]).reverse().map((r) => ({ role: r.role, content: r.content, visual: r.payload?.visual ?? null, proposal: r.payload?.proposal ?? null, mood: r.payload?.mood ?? null }))); });
  }, []);
  useEffect(() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }, [msgs, busy, showPast, past.length]);
  const sendRef = useRef<(q: string) => void>(() => {});
  const ready = !!k && !!data;
  useEffect(() => {
    if (!ready) return;
    const take = () => { let q: string | null = null; try { q = sessionStorage.getItem("kairos.ask"); sessionStorage.removeItem("kairos.ask"); } catch {} if (q) setTimeout(() => sendRef.current(q!), 250); };
    take();
    window.addEventListener("kairos:ask", take);
    return () => window.removeEventListener("kairos:ask", take);
  }, [ready]);
  // a different opener each visit, picked from what is actually going on this month
  const seed = chat.seed;
  const opening = useMemo(() => {
    if (!k) return "";
    const nm = firstName(data?.hh.name) || data?.profile.name || "";
    const you = nm ? `, ${nm}` : "";
    const h = new Date().getHours();
    const over = k.status.lines.filter((l) => l.bucket === "living" && l.state === "over").map((l) => l.cat.name);
    const late = k.inc.filter((x) => x.state === "late").map((x) => x.stream.label ?? "income");
    const pick = (xs: string[]) => xs[Math.floor(seed * xs.length) % xs.length];
    const lines = [
      ...(over.length ? [`Ah${you}. ${over[0]} is over its target and it's only day ${Number(k.today.slice(8))}. Sit. Let's talk before it gets worse.`, `${over[0]} has already gone past its budget${you}. I've been waiting for you. Ask away.`] : []),
      ...(late.length ? [`${late[0]} hasn't landed yet${you}, and I'm already worried for you. What do you want to know?`] : []),
      h < 11 ? `Good morning${you}. Early riser, careful spender? We'll see. Ask me anything about your money.` : h < 17 ? `Back again${you}? Either something good happened, or something expensive. Which one?` : h < 22 ? `Evening${you}. Chai's ready, and so is your ledger. Ask.` : `It's late${you}. Nothing good is ever bought after 10 PM. What's on your mind?`,
      `Welcome back${you}. I've done the maths. You bring the questions.`,
      `Arre${you}, come. Your money has stories to tell, and some of them are embarrassing.`,
    ];
    return pick(lines);
  }, [k, data?.hh.name, data?.profile.name, seed]);
  if (!k || !data) return null;

  const send = async (q: string, base?: Msg[]) => {
    if (!q.trim() || talk.get().busy) return;
    const next: Msg[] = [...(base ?? talk.get().msgs), { role: "user", content: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      // his memory: the saved conversation from earlier visits plus this one, the latest 16 messages
      const history = [...past, ...next.slice(0, -1)].filter((m) => !m.failed).slice(-16).map((m) => ({ role: m.role, content: m.content }));
      const base = facts(k, q);
      setWait(waitingScript(q, base, name, eye));
      const f = { ...base, what_if_sliders: scenario?.changed ? scenario.summary : scenario ? { ...scenario.summary, note: "no sliders moved" } : null };
      // never leave the person staring at the waiting lines: give up after 45 seconds and say so
      const r = await Promise.race([
        callFn<{ text: string; visual?: Visual | null; proposal?: Msg["proposal"]; mood?: string | null }>("chat", { message: q, history, facts: f, hide_amounts: eye }),
        new Promise<never>((_, no) => setTimeout(() => no(new Error("Kairos took too long to answer")), 45000)),
      ]);
      if (!r?.text || !String(r.text).trim()) throw new Error("Kairos sent back an empty answer");
      setMsgs([...next, { role: "assistant", content: r.text, visual: r.visual, proposal: r.proposal, mood: r.mood ?? null }]);
      setNod((n) => n + 1);
      sb().from("chat_messages").insert([{ role: "user", content: q }, { role: "assistant", content: r.text, payload: { visual: r.visual, proposal: r.proposal, mood: r.mood ?? null } }]).then(({ error }) => { if (error) console.warn("chat not saved:", error.message); });
    } catch (e) {
      const why = (e as Error).message || "";
      const msg = /fetch|network|Failed to send/i.test(why) ? "Couldn't reach Kairos. Check your connection and try again." : `Kairos couldn't answer that one (${why.slice(0, 140)}). Try again.`;
      setMsgs([...next, { role: "assistant", content: msg, failed: true, q }]);
    }
    setWait(null); setBusy(false);
  };
  sendRef.current = send;
  const retry = (i: number) => { const m = msgs[i]; if (m?.q) send(m.q, msgs.slice(0, i - 1)); };
  // suggestions built from what is actually going on this month, so they change as the money does
  const overLine = k.status.lines.filter((l) => l.state === "over").sort((a, b) => b.spent - b.target - (a.spent - a.target))[0];
  const lateInc = k.inc.find((x) => x.state === "late");
  const chips = [
    scenario?.changed ? "Show me what changed" : null,
    overLine ? `Why is ${overLine.cat.name} over budget?` : "How did I do this month?",
    topWish && topWish.amount > 0 ? `Can I afford the ${topWish.name}?` : null,
    lateInc ? `Where is my ${lateInc.stream.label ?? "income"}?` : "Show my income for the last 3 months in a chart",
    k.goal && !k.goal.onTrack ? "How do I get back on track for freedom?" : "How do I reach freedom sooner?",
    "Where am I wasting money?",
    "What's safe to spend this week?",
  ].filter(Boolean) as string[];
  // tidy the screen: this visit's conversation folds into history and the suggestions come back
  const hideTalk = () => talk.set({ past: [...past, ...msgs.filter((m) => !m.failed)], msgs: [], showPast: false, seed: Math.random() });
  const active = msgs.length > 0 || showPast;
  const lastA = [...msgs].reverse().find((m) => m.role === "assistant");
  const lastMood = lastA?.mood ?? null, lastText = lastA?.content ?? "";
  const face: Face = busy && wait ? wait.face : lastMood ? moodFace(lastMood) : "neutral";

  return (
    <section className="card kairos-panel flex flex-col overflow-hidden h-full" aria-label={`Talk to ${name}`}>
      <div className={`kairos-head shrink-0 ${active ? "kh-compact" : "kh-hero"}`}>
        <Portrait face={face} size={active ? "sm" : "lg"} nod={nod} />
        <div className="min-w-0 flex-1 self-center">
          <h2 className={`serif leading-none ${active ? "text-[22px]" : "text-[28px] md:text-[32px]"}`}>Talk to {name}</h2>
          <div className="text-[13px] text-muted mt-1.5 kh-sub" aria-live="polite">{busy && wait ? <span className="kh-line">{FACE_WORD[wait.face]}</span> : lastMood ? <span className="kh-line">{name} {moodSay(lastMood, lastText)}</span> : "AI money guide"}</div>
        </div>
        <div className="self-end pb-3 pr-3 shrink-0 flex gap-1.5">
          {msgs.length > 0 && !busy && <button className="chip h-7 text-[12px]" onClick={hideTalk}>Hide conversation</button>}
          {past.length > 0 && <button className="chip h-7 text-[12px]" onClick={() => setShowPast((v) => !v)}>{showPast ? "Hide history" : `History (${Math.ceil(past.length / 2)})`}</button>}
        </div>
      </div>
      <div ref={scroller} className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0 scroll-soft">
        <AnimatePresence initial={false}>
          {showPast && (
            <motion.div key="past" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden space-y-3">
              {past.map((mm, i) => (
                <Bubble key={"p" + i} role={mm.role} initial={me} face={mm.role === "assistant" ? moodFace(mm.mood ?? null) : undefined}><Rich text={mm.content} /></Bubble>
              ))}
              <div className="flex items-center gap-2 text-[11px] text-muted font-bold uppercase tracking-wide"><span className="h-px flex-1 bg-[color:var(--glass-edge)]" />today<span className="h-px flex-1 bg-[color:var(--glass-edge)]" /></div>
            </motion.div>
          )}
        </AnimatePresence>
        <Bubble role="assistant" face="neutral"><span>{opening}</span></Bubble>
        {msgs.map((mm, i) => (
          <Bubble key={i} role={mm.role} initial={me} face={mm.role === "assistant" ? (mm.failed ? "neutral" : moodFace(mm.mood ?? null)) : undefined}>
            {mm.role === "assistant" && moodSay(mm.mood, mm.content) && <div className="mood-cap">{name} {moodSay(mm.mood, mm.content)}</div>}
            {mm.role === "assistant" ? <Rich text={mm.content} /> : <div className="whitespace-pre-wrap">{mm.content}</div>}
            {mm.failed && <button className="chip h-7 mt-2" onClick={() => retry(i)}>Try again</button>}
            {mm.visual && <VisualView v={mm.visual} k={k} q={msgs[i - 1]?.content ?? ""} />}
            {mm.proposal && <ProposalCard p={mm.proposal} />}
          </Bubble>
        ))}
        <div aria-live="polite" className="min-h-0">{busy && <div className="flex items-center gap-2 pl-1 text-[13.5px] italic text-ink2"><span className="w-2 h-2 rounded-full think-dot" style={{ background: "#A5729B" }} /><span key={line} className="kh-line">{wait ? wait.lines[line] : `${name} is thinking…`}</span></div>}</div>
      </div>
      {/* suggestions: centred above the input, gone for good once the first question of this visit is asked */}
      {msgs.length === 0 && !showPast && <div className="px-3 pb-3 flex flex-wrap justify-center gap-2 shrink-0" aria-label="Suggested questions">
        {chips.slice(0, 3).map((c, i) => <button key={c} type="button" className="chip h-7 px-3 text-[12px] ask-chip" style={{ animationDelay: `${i * 0.5}s` }} disabled={busy} onClick={() => send(c)}>{c}</button>)}
      </div>}
      <form className="p-3 flex gap-2 shrink-0 border-t border-[color:var(--glass-edge)]" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input ref={inputRef} aria-label={`Ask ${name}`} className="input" placeholder={`Ask ${name}…`} value={text} onChange={(e) => setText(e.target.value)} />
        <button aria-label="Send" className="btn btn-primary w-12 p-0 shrink-0" disabled={!text.trim() || busy}><ArrowUp size={18} /></button>
      </form>
    </section>
  );
}

function Bubble({ role, children, initial, face }: { role: "user" | "assistant"; children: React.ReactNode; initial?: string; face?: Face }) {
  // Kairos' replies carry his own small face, showing the mood of that reply
  if (role === "assistant" && face) return (
    <div className="flex items-start gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/brand/kairos-${face}.webp`} alt="" width={32} height={32} className="w-8 h-8 rounded-full object-cover object-top shrink-0 mt-0.5 ring-2 ring-white shadow-sm" style={{ background: "#EADCE6" }} />
      <Bubble role="assistant">{children}</Bubble>
    </div>
  );
  if (role === "user" && initial) return (
    <div className="flex items-end justify-end gap-2">
      <Bubble role="user">{children}</Bubble>
      <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center text-white text-[13px] font-bold" style={{ background: "#8B456F" }}>{initial}</span>
    </div>
  );
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className={`max-w-[88%] text-[13.5px] leading-[1.62] ${role === "user" ? "ml-auto btn-primary rounded-2xl rounded-br-md px-3.5 py-2.5" : "card-soft rounded-2xl rounded-bl-md px-3.5 py-2.5"}`}>
      {children}
    </motion.div>
  );
}

/** Kairos' words, lightly formatted: **bold**, "- " lists, paragraphs. No HTML from the model is ever rendered. */
function Rich({ text }: { text: string }) {
  const inline = (t: string) => t.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i} className="font-bold">{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
  const blocks: React.ReactNode[] = []; let list: string[] = [];
  const flush = () => { if (list.length) { blocks.push(<ul key={"l" + blocks.length} className="rich-list">{list.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>); list = []; } };
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (/^[-•*]\s+/.test(line)) { list.push(line.replace(/^[-•*]\s+/, "")); continue; }
    flush();
    if (line) blocks.push(<p key={"p" + blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="rich">{blocks}</div>;
}

/* Charts and tables drawn by the app itself from the engine's numbers: the model only picks which one */
// the app's own chart palette (the Home "This month, sliced" colours), softened to the same pastel used across Kairos
const VIZ = ["#C24F8B", "#6E5BC7", "#C9861A", "#2E9A68", "#3E86B5", "#D0543F", "#BDB3BC"];
const soft = (c: string, pct = 78) => `color-mix(in oklab, ${c} ${pct}%, #fff)`;
const softBar = (c: string) => `linear-gradient(90deg, ${soft(c, 38)}, ${soft(c, 82)})`;
function VisualView({ v, k, q }: { v: Visual; k: Kairos; q: string }) {
  const { eye } = useStore();
  const [hv, setHv] = useState<number | null>(null);
  // the chart's rows, worked out once per question rather than on every redraw
  const all = useMemo(() => facts(k, q).datasets[v.dataset] ?? [], [k, q, v.dataset]);
  if (!all.length) return null;
  const money = (n: number) => (eye ? "₹••••" : `${n < 0 ? "−" : ""}₹${fmt(Math.abs(n))}`);
  const kind = v.kind === "donut" && all.some((r) => r.value < 0) ? "bar" : v.kind;
  if (kind === "donut") {
    // at most seven slices; the rest fold into one
    const pos = all.filter((r) => r.value > 0);
    const rows = pos.length > 7 ? [...pos.slice(0, 6), { label: `${pos.length - 6} others`, value: pos.slice(6).reduce((s, r) => s + r.value, 0) }] : pos;
    const total = rows.reduce((s, r) => s + r.value, 0) || 1;
    const starts = rows.map((_, i) => -Math.PI / 2 + (rows.slice(0, i).reduce((s, r) => s + r.value, 0) / total) * Math.PI * 2);
    const arcs = rows.map((r, i) => { const a0 = starts[i], a1 = a0 + (r.value / total) * Math.PI * 2; const big = a1 - a0 > Math.PI ? 1 : 0; const R = 46, r0 = 30;
      const p = (ang: number, rad: number) => `${60 + rad * Math.cos(ang)},${60 + rad * Math.sin(ang)}`;
      const d = rows.length === 1 ? `M60,14 A46,46 0 1,1 59.99,14 L59.99,30 A30,30 0 1,0 60,30 Z` : `M${p(a0, R)} A${R},${R} 0 ${big},1 ${p(a1, R)} L${p(a1, r0)} A${r0},${r0} 0 ${big},0 ${p(a0, r0)} Z`;
      return <path key={i} d={d} fill={soft(VIZ[i % VIZ.length])} stroke="#fff" strokeWidth="1.2" opacity={hv === null || hv === i ? 1 : 0.35} onMouseEnter={() => setHv(i)} onMouseLeave={() => setHv(null)} style={{ transition: "opacity .16s ease" }} />; });
    const focus = hv !== null ? rows[hv] : null;
    return (
      <div className="viz mt-3">
        {v.title && <div className="viz-title">{v.title}</div>}
        <div className="flex items-center gap-4 flex-wrap">
          <svg viewBox="0 0 120 120" className="w-[132px] h-[132px] shrink-0" role="img" aria-label={v.title ?? "share of the total"}>
            {arcs}
            <text x="60" y="57" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--muted)">{focus ? focus.label.slice(0, 16) : "Total"}</text>
            <text x="60" y="70" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--ink)">{money(focus ? focus.value : total)}</text>
          </svg>
          <div className="flex-1 min-w-[160px] space-y-1.5">
            {rows.map((r, i) => (
              <div key={r.label} className={`viz-leg ${hv === i ? "on" : ""}`} onMouseEnter={() => setHv(i)} onMouseLeave={() => setHv(null)}>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: soft(VIZ[i % VIZ.length]) }} />
                <span className="truncate flex-1">{r.label}</span>
                <span className="text-muted num">{Math.round((r.value / total) * 100)}%</span>
                <b className="num w-[84px] text-right">{money(r.value)}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
  const rows = all.slice(0, 10);
  if (kind === "bar") {
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
    return (
      <div className="viz mt-3">
        {v.title && <div className="viz-title">{v.title}</div>}
        <div className="space-y-2.5">
          {rows.map((r, i) => (
            <div key={r.label} title={r.note}>
              <div className="flex justify-between gap-3 text-[12.5px]"><span className="truncate">{r.label}</span><b className={`num ${r.value < 0 ? "t-bad" : ""}`}>{money(r.value)}</b></div>
              <div className="viz-track mt-1"><motion.div className="viz-bar" style={{ originX: 0, background: r.value < 0 ? softBar("#D0543F") : softBar(VIZ[i % VIZ.length]) }} initial={{ scaleX: 0 }} animate={{ scaleX: Math.abs(r.value) / max }} transition={{ duration: 0.5, delay: i * 0.04, ease: [0.23, 1, 0.32, 1] }} /></div>
              {r.note && <div className="text-[11.5px] text-muted mt-0.5">{r.note}</div>}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="viz mt-3">
      {v.title && <div className="viz-title">{v.title}</div>}
      <table className="viz-table">
        <tbody>{rows.map((r) => <tr key={r.label}><td>{r.label}{r.note && <div className="text-muted text-[11.5px] font-normal">{r.note}</div>}</td><td className={`num ${r.value < 0 ? "t-bad" : ""}`}>{money(r.value)}</td></tr>)}</tbody>
        {rows.length > 2 && rows.every((r) => r.value >= 0) && <tfoot><tr><td>Total</td><td className="num">{money(rows.reduce((s, r) => s + r.value, 0))}</td></tr></tfoot>}
      </table>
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
