"use client";
/* Settings › Screen time (admins only): who spent how long on which screen.
   Counted only while the app was unlocked, visible and in use (no tap or scroll for 2 minutes stops the clock). */
import { useEffect, useMemo, useState } from "react";
import { Timer } from "lucide-react";
import { sb } from "@/lib/sb";
import { Pills } from "@/ui/kit";

type Row = { user_id: string; name: string | null; username: string | null; screen: string; device: string | null; seconds: number; visits: number; last_seen: string };
const LABEL: Record<string, string> = {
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

  useEffect(() => {
    let live = true;
    sb().rpc("kairos_screen_time", { p_days: Number(days) }).then(({ data, error }) => {
      if (!live) return;
      if (error) setErr(error.message); else { setErr(null); setRows(((data ?? []) as Row[]).map((r) => ({ ...r, seconds: Number(r.seconds), visits: Number(r.visits) }))); }
    });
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
    return { ppl, scr, total, color };
  }, [rows]);
  const label = (k: string) => LABEL[k] ?? k;

  return (
    <section className="card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold flex items-center gap-1.5"><Timer size={15} /> Screen time</h2>
        <Pills size="sm" value={days} onChange={(v) => { if (v !== days) { setRows(null); setDays(v); } }} options={[{ value: "1", label: "Today" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} />
      </div>
      <p className="text-[12.5px] text-muted mt-1">How long each person spends on each screen. Time counts only while Kairos is unlocked, on screen and in use; two minutes without a tap or scroll stops the clock. Recording started on 6 Dec 2026.</p>

      {err ? <p className="text-[13px] t-bad mt-3">{err}</p> : rows === null ? <p className="text-[13px] text-muted mt-3">Loading…</p> : s.total === 0 ? <p className="text-[13px] text-muted mt-4 text-center">No screen time recorded in this period yet.</p> : <>
        <div className="grid grid-cols-3 gap-2.5 mt-3">
          {([["Total time", dur(s.total)], ["People", String(s.ppl.length)], ["Top screen", label(s.scr[0].k)]] as const).map(([l, v]) => (
            <div key={l} className="card-soft p-3 min-w-0"><div className="kicker">{l}</div><div className="text-[17px] md:text-[20px] font-extrabold num mt-0.5 truncate">{v}</div></div>
          ))}
        </div>

        <div className="mt-4"><Pills size="sm" value={view} onChange={setView} options={[{ value: "person", label: "By person" }, { value: "screen", label: "By screen" }]} /></div>

        {view === "person" ? (
          <div className="mt-3 space-y-2">{s.ppl.map((p) => {
            const list = [...p.screens.entries()].sort((a, b) => b[1] - a[1]);
            return (
              <div key={p.id} className="card-soft p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-semibold text-[14px] truncate">{p.name}</div>
                  <div className="text-[15px] font-extrabold num shrink-0">{dur(p.total)}</div>
                </div>
                <div className="text-[12px] text-muted">{p.visits} visit{p.visits === 1 ? "" : "s"} · last active {ago(p.last)}{p.phone > 0 ? ` · ${Math.round((p.phone / p.total) * 100)}% on phone` : ""}</div>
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
