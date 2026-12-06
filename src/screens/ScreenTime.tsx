"use client";
/* Settings › Screen time (admins only): who spent how long on which screen, from the app_activity heartbeats
   (one a minute while signed in, unlocked and visible; heartbeats under 3 minutes apart are one visit). */
import { useEffect, useMemo, useState } from "react";
import { Sparkles, Timer } from "lucide-react";
import { sb } from "@/lib/sb";
import { Pills } from "@/ui/kit";

type Eng = { user_id: string; name: string | null; username: string | null; minutes: number; visits: number; visits_today: number; active_days: number; questions: number; first_seen: string | null; last_seen: string | null };
type Row = { user_id: string; name: string | null; username: string | null; screen: string; device: string | null; seconds: number; visits: number; last_seen: string };
export const LABEL: Record<string, string> = {
  home: "Home", budget: "Budget", spend: "Expenses", trends: "Trends", online: "Online shopping", plan: "Plan · This month", next: "Plan · Next month",
  whatif: "What if", wish: "Wish list", chat: "Talk to Kairos", clarify: "Clarify", ledger: "Ledger", configure: "Configure", settings: "Settings",
};
const PAL = ["#C24F8B", "#6E5BC7", "#C9861A", "#2E9A68", "#3E86B5", "#D0543F", "#8A6FA8", "#BDB3BC"];
export const dur = (s: number) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`);
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

export default function ScreenTime() {
  const [days, setDays] = useState("7");
  const [view, setView] = useState("person");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [eng, setEng] = useState<Map<string, Eng>>(new Map());
  const [now, setNow] = useState(0);

  useEffect(() => {
    let live = true;
    const d = Number(days);
    Promise.all([sb().rpc("kairos_activity_screens", { p_days: d }), sb().rpc("kairos_activity_people", { p_days: d })]).then(([a, b]) => {
      if (!live) return;
      const error = a.error ?? b.error;
      if (error) { setErr(error.message); return; }
      const ppl = new Map(((b.data ?? []) as Eng[]).map((e) => [e.user_id, { ...e, minutes: Number(e.minutes), visits: Number(e.visits), visits_today: Number(e.visits_today), active_days: Number(e.active_days), questions: Number(e.questions) }]));
      setErr(null); setNow(Date.now()); setEng(ppl);
      setRows(((a.data ?? []) as { user_id: string; screen: string; minutes: number; last_seen: string }[]).map((r) => {
        const p = ppl.get(r.user_id);
        return { user_id: r.user_id, name: p?.name ?? null, username: p?.username ?? null, screen: r.screen, device: null, seconds: Number(r.minutes) * 60, visits: 0, last_seen: r.last_seen };
      }));
    }, (e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [days]);

  const s = useMemo(() => {
    const list = rows ?? [];
    const color = new Map<string, string>();
    const scrTot = new Map<string, number>();
    list.forEach((r) => scrTot.set(r.screen, (scrTot.get(r.screen) ?? 0) + r.seconds));
    [...scrTot.entries()].sort((a, b) => b[1] - a[1]).forEach(([k], i) => color.set(k, PAL[i % PAL.length]));
    const people = new Map<string, { id: string; name: string; total: number; visits: number; last: string; phone: number; screens: Map<string, number> }>();
    for (const r of list) {
      const p = people.get(r.user_id) ?? { id: r.user_id, name: r.name || (r.username ? `@${r.username}` : "Someone"), total: 0, visits: 0, last: r.last_seen, phone: 0, screens: new Map() };
      p.total += r.seconds; p.visits += r.visits; if (r.device === "phone") p.phone += r.seconds;
      if (r.last_seen > p.last) p.last = r.last_seen;
      p.screens.set(r.screen, (p.screens.get(r.screen) ?? 0) + r.seconds);
      people.set(r.user_id, p);
    }
    const ppl = [...people.values()].sort((a, b) => b.total - a.total);
    const scr = [...scrTot.entries()].sort((a, b) => b[1] - a[1]).map(([k, sec]) => ({
      k, sec, who: ppl.filter((p) => p.screens.has(k)).map((p) => ({ name: p.name, sec: p.screens.get(k)! })).sort((a, b) => b.sec - a.sec),
    }));
    const total = ppl.reduce((t, p) => t + p.total, 0);
    const chat = scrTot.get("chat") ?? 0;
    const asked = [...eng.values()].reduce((t, e) => t + e.questions, 0);
    const today = [...eng.values()].reduce((t, e) => t + e.visits_today, 0);
    return { ppl, scr, total, color, chat, asked, today };
  }, [rows, eng]);
  // a plain verdict per person: is Kairos part of their routine, or only opened now and then?
  const verdict = (id: string, total: number) => {
    const e = eng.get(id), D = Number(days);
    const since = e?.first_seen ? Math.max(1, Math.ceil((now - new Date(e.first_seen).getTime()) / 86400000)) : D;
    const eff = Math.min(D, since), act = e?.active_days ?? 0;
    if (total < 180) return { t: "Barely used", c: "p-warn", why: "under 3 minutes in this period" };
    if (since <= D && act < 3 && D > 1) return { t: "Getting started", c: "p-mute", why: `first seen ${ago(e!.first_seen!)}` };
    if (act / eff >= 0.5 && total >= (D === 1 ? 300 : 600)) return { t: "Regular", c: "p-ok", why: `active ${act} of ${eff} day${eff === 1 ? "" : "s"}` };
    return { t: "Occasional", c: "p-warn", why: `active ${act} of ${eff} day${eff === 1 ? "" : "s"}` };
  };
  const chatLine = (id: string, sec: number) => {
    const q = eng.get(id)?.questions ?? 0;
    if (!sec && !q) return "Has not opened Talk to Kairos";
    if (!q) return `Opened Talk to Kairos (${dur(sec)}) but asked nothing`;
    return `Asked Kairos ${q} question${q === 1 ? "" : "s"}${sec ? ` · ${dur(sec)} in the chat` : ""}`;
  };
  const label = (k: string) => LABEL[k] ?? k;

  return (
    <section className="card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold flex items-center gap-1.5"><Timer size={15} /> Screen time</h2>
        <Pills size="sm" value={days} onChange={(v) => { if (v !== days) { setRows(null); setDays(v); } }} options={[{ value: "1", label: "Today" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} />
      </div>
      <p className="text-[12.5px] text-muted mt-1">How long each person spends on each screen. Kairos notes the screen once a minute while someone is signed in, past the passkey and looking at the app; the lock screen or a hidden tab stops it. Gaps under 3 minutes count as one visit. Recording started on 6 Dec 2026.</p>

      {err ? <p className="text-[13px] t-bad mt-3">{err}</p> : rows === null ? <p className="text-[13px] text-muted mt-3">Loading…</p> : s.total === 0 ? <p className="text-[13px] text-muted mt-4 text-center">No screen time recorded in this period yet.</p> : <>
        <div className="grid grid-cols-3 gap-2.5 mt-3">
          {([["Visits today", String(s.today)], ["Total time", dur(s.total)], ["Asked Kairos", `${s.asked} Qs`]] as const).map(([l, v]) => (
            <div key={l} className="card-soft p-3 min-w-0"><div className="kicker">{l}</div><div className="text-[17px] md:text-[20px] font-extrabold num mt-0.5 truncate">{v}</div></div>
          ))}
        </div>

        <p className="text-[12.5px] text-ink2 mt-3">{s.ppl.length} {s.ppl.length === 1 ? "person" : "people"} used Kairos. {label(s.scr[0].k)} takes {Math.round((s.scr[0].sec / s.total) * 100)}% of all time; Talk to Kairos takes {Math.round((s.chat / s.total) * 100)}%{s.asked ? `, with ${s.asked} question${s.asked === 1 ? "" : "s"} asked` : ""}.</p>

        <div className="mt-3"><Pills size="sm" value={view} onChange={setView} options={[{ value: "person", label: "By person" }, { value: "screen", label: "By screen" }]} /></div>

        {view === "person" ? (
          <div className="mt-3 space-y-2">{s.ppl.map((p) => {
            const list = [...p.screens.entries()].sort((a, b) => b[1] - a[1]);
            const v = verdict(p.id, p.total);
            return (
              <div key={p.id} className="card-soft p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-semibold text-[14px] truncate">{p.name}</div>
                  <div className="text-[15px] font-extrabold num shrink-0">{dur(p.total)}</div>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 mb-0.5"><span className={`pill ${v.c}`}>{v.t}</span><span className="text-[12px] text-muted">{v.why}</span></div>
                <div className="text-[12px] text-muted">{(() => { const e = eng.get(p.id); const vt = e?.visits_today ?? 0, v = e?.visits ?? 0; return `${vt} visit${vt === 1 ? "" : "s"} today${days !== "1" ? ` · ${v} in ${days} days` : ""} · last active ${ago(e?.last_seen ?? p.last)}`; })()}</div>
                <div className="flex h-2 rounded-full overflow-hidden mt-2" style={{ background: "color-mix(in oklab, var(--ink) 7%, transparent)" }}>
                  {list.map(([k, sec]) => <div key={k} title={`${label(k)} · ${dur(sec)}`} style={{ width: `${(sec / p.total) * 100}%`, background: s.color.get(k) }} />)}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 mt-2">
                  {list.map(([k, sec]) => (
                    <div key={k} className="flex items-center gap-1.5 text-[12.5px] min-w-0">
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ background: s.color.get(k) }} />
                      <span className="truncate text-ink2">{label(k)}</span>
                      <span className="ml-auto num font-semibold shrink-0">{dur(sec)}</span>
                    </div>
                  ))}
                </div>
                <div className="text-[12.5px] mt-2 pt-2 border-t border-[color:var(--glass-edge)] text-ink2">{chatLine(p.id, p.screens.get("chat") ?? 0)}</div>
              </div>
            );
          })}</div>
        ) : (
          <div className="mt-3 space-y-2.5">{s.scr.map((r) => (
            <div key={r.k}>
              <div className="flex items-center justify-between text-[13px]">
                <span className="flex items-center gap-1.5 font-semibold"><span className="h-2 w-2 rounded-full" style={{ background: s.color.get(r.k) }} />{label(r.k)}</span>
                <span className="num font-bold">{dur(r.sec)}</span>
              </div>
              <div className="h-1.5 rounded-full mt-1 overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 7%, transparent)" }}>
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.sec / s.scr[0].sec) * 100)}%`, background: s.color.get(r.k) }} />
              </div>
              <div className="text-[12px] text-muted mt-0.5">{r.who.map((w) => `${w.name} ${dur(w.sec)}`).join(" · ")}</div>
            </div>
          ))}</div>
        )}
      </>}
    </section>
  );
}

/* Settings, for everyone: says plainly what is recorded and why, and shows the person their own week */
export function HowKairosLearns() {
  const [me, setMe] = useState<{ minutes: number; top_screen: string | null; active_days: number } | null>(null);
  useEffect(() => {
    let live = true;
    sb().rpc("kairos_my_activity", { p_days: 7 }).then(({ data }) => {
      const r = (data as { minutes: number; top_screen: string | null; active_days: number }[] | null)?.[0];
      if (live && r) setMe({ minutes: Number(r.minutes), top_screen: r.top_screen, active_days: Number(r.active_days) });
    });
    return () => { live = false; };
  }, []);
  return (
    <section className="card p-4 md:p-5">
      <h2 className="text-[15px] font-extrabold flex items-center gap-1.5"><Sparkles size={15} /> How Kairos gets smarter</h2>
      <p className="text-[13.5px] text-ink2 mt-2 leading-relaxed">
        Kairos keeps a quiet note of <b>which screens you open and for how long</b>: one tick a minute while the app is unlocked and on your screen. It notes the screen, never what is on it, and it stops the moment the lock comes up or you switch away.
      </p>
      <p className="text-[13.5px] text-ink2 mt-2 leading-relaxed">
        Why? So Kairos can learn <b>which reports this family actually leans on</b>, <b>which suggestions you act on and which you skip</b>, and where a question to Kairos saved you a trip through the screens. That is how its advice gets sharper and more yours over time. Your household admins can see this summary; it never leaves Kairos.
      </p>
      {me && me.minutes > 0 && (
        <div className="card-soft p-3 mt-3 flex items-center gap-2.5">
          <Timer size={16} className="shrink-0 text-muted" />
          <p className="text-[13px]">Your last 7 days: <b className="num">{dur(me.minutes * 60)}</b> with Kairos over {me.active_days} day{me.active_days === 1 ? "" : "s"}{me.top_screen ? <>, mostly on <b>{LABEL[me.top_screen] ?? me.top_screen}</b></> : null}.</p>
        </div>
      )}
    </section>
  );
}
