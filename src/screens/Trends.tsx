"use client";
import { inr, monthLabel, timeLabel } from "@/engine/budget";
import { categoryByMonth, lastMonths, onlineView, recurring } from "@/engine/insights";
import { useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { Money } from "@/ui/kit";

const mon = (m: string) => monthLabel(m + "-01").split(" ")[0];

function Bars({ rows, fmt, highlight, tint = "var(--accent)" }: { rows: { label: string; value: number; sub?: string }[]; fmt: (v: number) => string; highlight?: (l: string) => boolean; tint?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex justify-between text-[12.5px]"><span className="truncate pr-2">{r.label}{r.sub && <span className="text-muted"> · {r.sub}</span>}</span><b className="num">{fmt(r.value)}</b></div>
          <div className={`bar mt-1 ${highlight?.(r.label) ? "over" : ""}`} style={{ "--tint": tint } as React.CSSProperties}><b style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export function TrendsView() {
  const k = useKairos()!;
  const { eye } = useStore();
  const months = lastMonths(k.today, 6);
  const heat = categoryByMonth(k.lines.filter((l) => l.bucket === "living" || l.bucket === "planned"), k.txns, months);
  const living = k.lines.filter((l) => l.bucket === "living");
  const livingRows = categoryByMonth(living, k.txns, months);
  const totals = months.map((_, i) => livingRows.reduce((s, r) => s + r.values[i], 0));
  const target = k.totals.living;
  const maxT = Math.max(target, ...totals, 1);
  const skipIds = new Set(k.lines.filter((l) => l.bucket === "savings" || /emi|loan/i.test(l.name)).map((l) => l.id));
  const rec = recurring(k.txns as never, k.today, (x) => !x.category_id || skipIds.has(x.category_id));
  const frac = k.status.dayFrac || 1;
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  return (
    <div className="grid gap-3 lg:grid-cols-[1.3fr_1fr] upd">
      <section className="card p-4">
        <h2 className="text-[15px] font-extrabold">Daily living, month by month</h2>
        <p className="text-[12px] text-muted">Bars are what you spent; the line is your target of {money(target)}. This month is still running.</p>
        <div className="relative h-[180px] mt-4 flex items-end gap-3">
          <div className="absolute left-0 right-0 border-t-2 border-dashed" style={{ bottom: `${(target / maxT) * 100}%`, borderColor: "var(--t-living)" }} />
          {totals.map((v, i) => (
            <div key={months[i]} className="flex-1 flex flex-col items-center justify-end h-full">
              <div className="text-[11px] font-bold num mb-1">{eye ? "" : `${Math.round(v / 1000)}k`}</div>
              <div className="w-full max-w-[46px] rounded-t-lg" style={{ height: `${(v / maxT) * 100}%`, background: v > target ? "linear-gradient(180deg, var(--bad), color-mix(in oklab, var(--bad) 60%, #fff))" : "linear-gradient(180deg, var(--t-living), color-mix(in oklab, var(--t-living) 55%, #fff))", transformOrigin: "bottom", animation: "growY .6s var(--ease-out) both", opacity: i === totals.length - 1 ? 0.6 : 1 }} />
              <div className="text-[11px] text-muted mt-1">{mon(months[i])}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="text-[15px] font-extrabold">Recurring charges</h2>
        <p className="text-[12px] text-muted">Payments that come back every month. A price rise is flagged.</p>
        <div className="mt-2 divide-y divide-[color:var(--glass-edge)]">
          {rec.slice(0, 8).map((r) => (
            <div key={r.name} className="flex items-center justify-between py-2 text-[13.5px]">
              <span className="truncate">{r.name}</span>
              <span className="flex items-center gap-2 shrink-0">{r.rose && <span className="pill p-warn">up {money(r.rose)}</span>}<b className="num">{money(r.monthly)}</b></span>
            </div>
          ))}
          {!rec.length && <p className="text-[13px] text-muted py-2">Nothing recurring yet.</p>}
        </div>
      </section>

      <section className="card p-4 lg:col-span-2 overflow-x-auto">
        <h2 className="text-[15px] font-extrabold">Where it goes, by category</h2>
        <p className="text-[12px] text-muted">Darker means closer to or over that month&apos;s target. Pace compares this month so far with your usual month.</p>
        <table className="ledger mt-2">
          <thead><tr><th>Category</th>{months.map((m) => <th key={m} className="text-right">{mon(m)}</th>)}<th className="text-right">Pace vs usual</th></tr></thead>
          <tbody>
            {heat.map((r) => {
              const tgt = r.cat.bucket === "planned" ? (r.cat.annual_amount ?? 0) / 12 : r.cat.monthly_target;
              const prev = r.values.slice(0, -1).filter((x) => x > 0);
              const usual = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : 0;
              const now = r.values[r.values.length - 1] / frac;
              const ch = usual && r.cat.bucket === "living" ? (now - usual) / usual : 0;
              const last = usual && r.cat.bucket === "living";
              return (
                <tr key={r.cat.id}>
                  <td className="font-semibold whitespace-nowrap">{r.cat.name}</td>
                  {r.values.map((v, i) => {
                    const f = tgt ? Math.min(1.4, v / tgt) : 0;
                    return <td key={i} className="text-right num text-[12px] font-semibold" style={{ background: v ? `color-mix(in oklab, ${f > 1 ? "var(--bad)" : `var(--t-${r.cat.bucket})`} ${Math.round(10 + f * 35)}%, transparent)` : undefined }}>{v ? (eye ? "••" : `${(v / 1000).toFixed(1)}k`) : "—"}</td>;
                  })}
                  <td className={`text-right text-[12px] font-bold ${ch > 0.1 ? "t-bad" : ch < -0.1 ? "t-ok" : "text-muted"}`}>{last ? `${ch > 0 ? "+" : ""}${Math.round(ch * 100)}%` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function OnlineView() {
  const k = useKairos()!;
  const { eye } = useStore();
  const v = onlineView(k.txns as never, k.lines, k.today);
  const money = (n: number) => (eye ? "₹••••" : inr(n));
  return (
    <div className="space-y-3 upd">
      <div className="card-soft p-3 text-[13px] text-ink2">Online shopping has its own view so you can see <b className="text-ink">where</b> it goes, <b className="text-ink">what</b> you buy and <b className="text-ink">when</b> it spikes. It is the spend that grows quietly.</div>
      <div className="grid gap-3 grid-cols-3">
        <div className="tile tint-living"><div className="kicker">This month</div><div className="text-[20px] font-extrabold"><Money v={v.thisMonth} roll /></div><div className="text-[11.5px] text-muted">{timeLabel(k.days(v.thisMonth))} of extra work</div></div>
        <div className="tile"><div className="kicker">Monthly average</div><div className="text-[20px] font-extrabold"><Money v={v.avg} roll /></div><div className="text-[11.5px] text-muted">last 5 months</div></div>
        <div className="tile tint-gold"><div className="kicker">Six months</div><div className="text-[20px] font-extrabold"><Money v={v.total} roll /></div><div className="text-[11.5px] text-muted">{timeLabel(k.days(v.total))} of extra work</div></div>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <section className="card p-4"><h2 className="text-[14px] font-extrabold mb-3">Where · by store</h2><Bars rows={v.byStore} fmt={money} tint="var(--t-living)" /></section>
        <section className="card p-4"><h2 className="text-[14px] font-extrabold mb-3">What · by type</h2><Bars rows={v.byType.map((x) => ({ ...x, sub: timeLabel(k.days(x.value)) }))} fmt={money} tint="var(--t-fixed)" /></section>
        <section className="card p-4"><h2 className="text-[14px] font-extrabold mb-3">When · by month</h2><Bars rows={v.byMonth.map((x) => ({ ...x, label: mon(x.label) }))} fmt={money} highlight={(l) => v.spikes.map(mon).includes(l)} tint="var(--t-planned)" />
          {v.spikes.length > 0 && <p className="text-[12px] t-bad mt-2">Spike in {v.spikes.map(mon).join(", ")}: more than 1.5 times your usual month.</p>}</section>
      </div>
    </div>
  );
}
