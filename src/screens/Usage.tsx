"use client";
/* Settings › AI usage: every Claude call the app makes is logged on the server (feature, model, tokens, approximate cost).
   Read only when this card is open; nothing here calls a model. */
import { useEffect, useMemo, useState } from "react";
import { Cpu, KeyRound } from "lucide-react";
import { callFn, sb } from "@/lib/sb";
import { useStore } from "@/lib/store";
import { Pills } from "@/ui/kit";

type Row = { created_at: string; feature: string; model: string; input_tokens: number; output_tokens: number; cost_usd: number };
type Range = "month" | "last" | "3m" | "all";
const MODEL: Record<string, string> = { "claude-sonnet-5-5": "Sonnet 5.5", "claude-haiku-5-5": "Haiku 5.5" };
const PAL = ["#C24F8B", "#6E5BC7", "#C9861A", "#2E9A68", "#3E86B5", "#D0543F", "#BDB3BC"];

const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "< $0.01" : `$${n.toFixed(n < 1 ? 3 : 2)}`);
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export default function AiUsage() {
  const [range, setRange] = useState<Range>("month");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const now = new Date();
    const from = range === "month" ? new Date(now.getFullYear(), now.getMonth(), 1)
      : range === "last" ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
      : range === "3m" ? new Date(now.getFullYear(), now.getMonth() - 2, 1) : null;
    const to = range === "last" ? new Date(now.getFullYear(), now.getMonth(), 1) : null;
    let q = sb().from("ai_usage").select("created_at,feature,model,input_tokens,output_tokens,cost_usd").order("created_at", { ascending: false }).limit(5000);
    if (from) q = q.gte("created_at", from.toISOString());
    if (to) q = q.lt("created_at", to.toISOString());
    q.then(({ data, error }) => { if (!live) return; if (error) setErr(error.message); else { setErr(null); setRows((data ?? []).map((r) => ({ ...r, cost_usd: Number(r.cost_usd) })) as Row[]); } });
    return () => { live = false; };
  }, [range]);

  const sum = useMemo(() => {
    const list = rows ?? [];
    const by = new Map<string, { calls: number; inp: number; out: number; cost: number; models: Set<string> }>();
    const months = new Map<string, { calls: number; inp: number; out: number; cost: number }>();
    for (const r of list) {
      const f = by.get(r.feature) ?? { calls: 0, inp: 0, out: 0, cost: 0, models: new Set<string>() };
      f.calls++; f.inp += r.input_tokens; f.out += r.output_tokens; f.cost += r.cost_usd; f.models.add(MODEL[r.model] ?? r.model);
      by.set(r.feature, f);
      const m = ym(new Date(r.created_at));
      const mm = months.get(m) ?? { calls: 0, inp: 0, out: 0, cost: 0 };
      mm.calls++; mm.inp += r.input_tokens; mm.out += r.output_tokens; mm.cost += r.cost_usd; months.set(m, mm);
    }
    const feats = [...by.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.cost - a.cost || b.calls - a.calls);
    const total = feats.reduce((s, f) => ({ calls: s.calls + f.calls, inp: s.inp + f.inp, out: s.out + f.out, cost: s.cost + f.cost }), { calls: 0, inp: 0, out: 0, cost: 0 });
    return { feats, total, months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])) };
  }, [rows]);
  const maxCost = Math.max(1e-9, ...sum.feats.map((f) => f.cost));

  return (
    <section className="card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold flex items-center gap-1.5"><Cpu size={15} /> AI usage</h2>
        <Pills size="sm" value={range} onChange={(v) => setRange(v as Range)} options={[{ value: "month", label: "This month" }, { value: "last", label: "Last month" }, { value: "3m", label: "Last 3 months" }, { value: "all", label: "Overall" }]} />
      </div>
      <p className="text-[12.5px] text-muted mt-1">Every call Kairos makes to Claude, by feature. Cost is an estimate from Anthropic&apos;s list prices (Haiku 5.5: $0.10 in / $0.50 out per million tokens; Sonnet 5.5: $2 / $10). Logging started on 4 Dec 2026; earlier calls aren&apos;t counted.</p>

      {err ? <p className="text-[13px] t-bad mt-3">{err}</p> : rows === null ? <p className="text-[13px] text-muted mt-3">Loading…</p> : <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mt-3">
          {([["Calls", String(sum.total.calls)], ["Tokens in", tok(sum.total.inp)], ["Tokens out", tok(sum.total.out)], ["Approx. cost", usd(sum.total.cost)]] as const).map(([l, v]) => (
            <div key={l} className="card-soft p-3"><div className="kicker">{l}</div><div className="text-[20px] font-extrabold num mt-0.5">{v}</div></div>
          ))}
        </div>

        {sum.feats.length === 0 ? <p className="text-[13px] text-muted mt-4 text-center">No AI calls in this period.</p> : (
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-[13px] min-w-[560px]">
              <thead><tr className="text-left text-[11px] uppercase tracking-wider text-muted">
                <th className="py-2 font-bold">Feature</th><th className="py-2 font-bold">Model</th><th className="py-2 font-bold text-right">Calls</th><th className="py-2 font-bold text-right">Tokens in</th><th className="py-2 font-bold text-right">Tokens out</th><th className="py-2 font-bold text-right">Cost</th>
              </tr></thead>
              <tbody>{sum.feats.map((f, i) => (
                <tr key={f.name} className="border-t border-[color:var(--glass-edge)]">
                  <td className="py-2 pr-3">
                    <div className="font-semibold">{f.name}</div>
                    <div className="h-1.5 rounded-full mt-1 overflow-hidden" style={{ background: "color-mix(in oklab, var(--ink) 7%, transparent)" }}>
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, (f.cost / maxCost) * 100)}%`, background: `linear-gradient(90deg, color-mix(in oklab, ${PAL[i % PAL.length]} 38%, #fff), color-mix(in oklab, ${PAL[i % PAL.length]} 82%, #fff))` }} />
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-ink2 whitespace-nowrap">{[...f.models].join(", ")}</td>
                  <td className="py-2 text-right num">{f.calls}</td>
                  <td className="py-2 text-right num">{tok(f.inp)}</td>
                  <td className="py-2 text-right num">{tok(f.out)}</td>
                  <td className="py-2 text-right num font-bold">{usd(f.cost)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr className="border-t-2 border-[color:var(--glass-edge)] font-extrabold">
                <td className="py-2" colSpan={2}>Total</td><td className="py-2 text-right num">{sum.total.calls}</td><td className="py-2 text-right num">{tok(sum.total.inp)}</td><td className="py-2 text-right num">{tok(sum.total.out)}</td><td className="py-2 text-right num">{usd(sum.total.cost)}</td>
              </tr></tfoot>
            </table>
          </div>
        )}

        {(range === "all" || range === "3m") && sum.months.length > 1 && (
          <div className="mt-4">
            <div className="label mb-1.5">By month</div>
            <div className="grid gap-1.5">{sum.months.map(([m, v]) => (
              <div key={m} className="flex items-center justify-between text-[13px] border-b border-[color:var(--glass-edge)] pb-1.5">
                <span className="font-semibold">{new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</span>
                <span className="text-ink2 num">{v.calls} calls · {tok(v.inp + v.out)} tokens · <b className="text-ink">{usd(v.cost)}</b></span>
              </div>
            ))}</div>
          </div>
        )}
      </>}
    </section>
  );
}

/* Settings › AI key: Kairos runs on its own Anthropic key unless the household brings one. The key is checked, sealed on the
   server and never shown again; the app only sees its last four characters. */
export function AiKey({ toast }: { toast: (m: string) => void }) {
  const { data, refresh } = useStore();
  const hh = data!.hh as unknown as { ai_key_hint?: string | null; ai_key_set_at?: string | null };
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (body: Record<string, unknown>) => {
    setBusy(true);
    try { const r = await callFn<{ ok: boolean; using: string; error?: string }>("ai-key", body); toast(r.using === "own" ? "Your key works. Kairos uses it from now on." : "Back on Kairos' own key."); setKey(""); refresh(["profile"]); }
    catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const own = !!hh.ai_key_hint;
  return (
    <section className="card p-4">
      <div className="flex items-center gap-2"><KeyRound size={15} /><h2 className="text-[15px] font-extrabold">AI key</h2>
        <span className="pill ml-auto" style={{ background: own ? "color-mix(in oklab, #2E9A68 14%, #fff)" : "var(--glass-2)", color: own ? "#1F6E4A" : undefined }}>{own ? `Your key ••••${hh.ai_key_hint}` : "Kairos' key"}</span></div>
      <p className="text-[12.5px] text-muted mt-1">Kairos uses its own Anthropic key by default. Add yours and every AI call (chat, mail scan, statements, Kairos&apos; reads) runs on it and is billed to you. The key is checked, locked away on the server and never shown again.</p>
      <div className="flex flex-wrap gap-2 mt-3">
        <input type="password" autoComplete="off" className="input input-sm flex-1 min-w-[220px]" placeholder={own ? "Paste a new key to replace yours" : "sk-ant-…"} value={key} onChange={(e) => setKey(e.target.value.trim())} aria-label="Anthropic API key" />
        <button className="btn btn-primary h-[38px] px-4" disabled={busy || key.length < 20} onClick={() => go({ key })}>{busy ? "Checking…" : "Check and save"}</button>
        {own && <button className="btn btn-ghost h-[38px] px-3" disabled={busy} onClick={() => go({ clear: true })}>Use Kairos&apos; key</button>}
      </div>
      {own && hh.ai_key_set_at && <p className="text-[11.5px] text-muted mt-2">Added {new Date(hh.ai_key_set_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.</p>}
    </section>
  );
}
