"use client";
/* Small SVG charts in the Nidhi manner: soft gradients, rounded marks, values that animate in. */
import { useEffect, useId, useState } from "react";

export function Spark({ values, color = "var(--t-savings)", height = 44 }: { values: number[]; color?: string; height?: number }) {
  const id = useId().replace(/:/g, "");
  const W = 200, H = height, pad = 3;
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const x = (i: number) => pad + (i / Math.max(1, values.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - min) / Math.max(1, max - min)) * (H - pad * 2);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none" aria-hidden>
      <defs><linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".3" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${x(values.length - 1)},${H} L${x(0)},${H} Z`} fill={`url(#s${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1] ?? 0)} r="4" fill="#fff" stroke={color} strokeWidth="2.5" />
    </svg>
  );
}

export function Donut({ parts, size = 150, thickness = 20, center, fmt }: { parts: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode; fmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setDrawn(true)); return () => cancelAnimationFrame(t); }, []);
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = (size - thickness) / 2, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="color-mix(in oklab, var(--ink) 6%, transparent)" strokeWidth={thickness} />
        {parts.map((p, i) => {
          const len = drawn ? (p.value / total) * c : 0;
          const el = (
            <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={hover === i ? thickness + 4 : thickness}
              strokeDasharray={`${Math.max(0, len - 3)} ${c}`} strokeDashoffset={-acc} strokeLinecap="round"
              style={{ transition: "stroke-dasharray .8s var(--ease-out), stroke-dashoffset .8s var(--ease-out), stroke-width .2s, opacity .2s", opacity: hover === null || hover === i ? 1 : 0.35, cursor: "pointer" }}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
          );
          acc += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center pointer-events-none">
        {hover !== null ? <div><div className="text-[11px] text-muted font-bold">{parts[hover].label}</div><div className="text-[15px] font-extrabold">{Math.round((parts[hover].value / total) * 100)}%</div>{fmt && <div className="text-[11px] font-bold text-ink2 num">{fmt(parts[hover].value)}</div>}</div> : center}
      </div>
    </div>
  );
}

export function DayBars({ days, pace, fmt }: { days: { day: string; value: number }[]; pace: number; fmt: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(pace * 1.6, ...days.map((d) => d.value), 1);
  return (
    <div>
      <div className="relative h-[200px] flex items-end gap-[5px]">
        <div className="absolute left-0 right-0 border-t-2 border-dashed z-10 pointer-events-none" style={{ bottom: `${(pace / max) * 100}%`, borderColor: "color-mix(in oklab, var(--t-living) 70%, transparent)" }}>
          <span className="absolute left-0 -top-5 text-[10.5px] font-bold px-1 rounded bg-[color:var(--glass)]" style={{ color: "var(--t-living)" }}>daily share {fmt(pace)}</span>
        </div>
        {days.map((d, i) => {
          const over = d.value > pace;
          return (
            <div key={d.day} className="flex-1 h-full flex items-end relative" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              {hover === i && <div className="tip absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full px-2.5 py-1.5 text-[11px] whitespace-nowrap z-20"><div className="text-muted font-semibold">{new Date(d.day + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</div><div className="font-extrabold text-[13px] num">{fmt(d.value)}</div><div className={over ? "t-bad font-bold" : "t-ok font-bold"}>{over ? `${fmt(d.value - pace)} over share` : "within share"}</div></div>}
              <div className="w-full rounded-t-md" style={{ height: `${Math.max(2, (d.value / max) * 100)}%`, background: over ? "linear-gradient(180deg, var(--bad), color-mix(in oklab, var(--bad) 55%, #fff))" : "linear-gradient(180deg, var(--t-living), color-mix(in oklab, var(--t-living) 50%, #fff))", opacity: hover === null || hover === i ? 1 : 0.55, transformOrigin: "bottom", animation: `growY .5s var(--ease-out) ${i * 20}ms both`, transition: "opacity .15s, height .5s var(--ease-out)" }} />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[10.5px] text-muted mt-1"><span>{new Date(days[0].day + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}</span><span>Today</span></div>
    </div>
  );
}

/* Month over month (Nidhi): bars with value labels, an optional stack, a dashed full-month average,
   a chip with the change from the month before, and a summary rail on the left. The latest month is drawn as "so far". */
export function MonthBars({ months, stacks, fmt, colors, partialLast = true, summaryLabel, picked = null, onPick, line }: {
  months: string[]; // labels, oldest first
  stacks: { label: string; values: number[] }[]; // one row per stack segment; a single row draws plain bars
  fmt: (n: number) => string; colors: string[]; partialLast?: boolean; summaryLabel?: string;
  /** click-to-filter, like a slicer: the picked month stays lit, the rest fade; clicking it again or the empty chart clears it */
  picked?: number | null; onPick?: (i: number | null) => void;
  /** a trend line drawn over the bars (e.g. income each month); when given it replaces the dashed average */
  line?: { label: string; values: number[]; color: string };
}) {
  const totals = months.map((_, i) => stacks.reduce((s, r) => s + (r.values[i] ?? 0), 0));
  const full = partialLast ? totals.slice(0, -1) : totals;
  const avg = full.length ? full.reduce((a, b) => a + b, 0) / full.length : 0;
  const max = Math.max(1, line ? 0 : avg, ...totals, ...(line?.values ?? [])) * 1.12;
  const last = totals.length - 1;
  const ch = (i: number) => (i > 0 && totals[i - 1] ? (totals[i] - totals[i - 1]) / totals[i - 1] : null);
  const hiI = full.indexOf(Math.max(...full)), loI = full.indexOf(Math.min(...full));
  const [hover, setHover] = useState<number | null>(null);
  // the bars grow in once, when the chart first appears; after that a new period or filter only re-sizes them smoothly
  const [intro, setIntro] = useState(true);
  useEffect(() => { const t = setTimeout(() => setIntro(false), 900); return () => clearTimeout(t); }, []);
  const prevFull = partialLast ? last - 1 : last;
  return (
    <div className="grid gap-5 grid-cols-1 md:grid-cols-[200px_1fr]">
      <div className="md:border-r border-[color:var(--glass-edge)] md:pr-5 grid grid-cols-3 gap-3 md:block md:space-y-4 self-center min-w-0">
        <div><div className="kicker">{summaryLabel ?? months[last]}{partialLast ? " so far" : ""}</div><div className="text-[19px] md:text-[28px] font-extrabold leading-tight">{fmt(totals[last] ?? 0)}</div></div>
        {prevFull >= 0 && <div><div className="kicker">{months[prevFull]}</div><div className="text-[19px] md:text-[22px] font-extrabold leading-tight">{fmt(totals[prevFull] ?? 0)}</div>
          {ch(prevFull) !== null && <div className={`text-[12.5px] font-bold ${ch(prevFull)! > 0 ? "t-bad" : "t-ok"}`}>{ch(prevFull)! > 0 ? "▲" : "▼"} {Math.abs(Math.round(ch(prevFull)! * 100))}% on {months[prevFull - 1]}</div>}</div>}
        {full.length > 1 && <div><div className="kicker">Highest · lowest</div><div className="text-[15px] md:text-[20px] font-extrabold">{months[hiI]} · {months[loI]}</div><div className="text-[12px] text-muted">{fmt(full[hiI])} and {fmt(full[loI])}</div></div>}
      </div>
      <div className="min-w-0">
        {line ? <div className="flex justify-end items-center gap-1.5 text-[12px] font-bold mb-1" style={{ color: line.color }}><span className="w-5 inline-block border-t-[3px] border-dashed" style={{ borderColor: line.color }} />{line.label}</div>
          : <div className="flex justify-end text-[12px] font-bold mb-1" style={{ color: "var(--accent)" }}>- - - Full-month average {fmt(avg)}</div>}
        <div className="relative h-[230px] flex items-end gap-3 md:gap-5 px-1" onClick={onPick ? (e) => { if (e.target === e.currentTarget) onPick(null); } : undefined}>
          {!line && avg > 0 && <div className="absolute left-0 right-0 border-t-2 border-dashed pointer-events-none" style={{ bottom: `${(avg / max) * 100}%`, borderColor: "color-mix(in oklab, var(--accent) 55%, transparent)" }} />}
          {line && <LineOver values={line.values} max={max} color={line.color} intro={intro} />}
          {months.map((m, i) => (
            <div key={months.length - i} className={`relative flex-1 h-full flex flex-col justify-end items-center min-w-0 ${onPick ? "cursor-pointer" : "cursor-default"}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
              onClick={onPick ? () => onPick(picked === i ? null : i) : undefined} role={onPick ? "button" : undefined} aria-pressed={onPick ? picked === i : undefined} aria-label={onPick ? `Filter the page to ${m}` : undefined}>
              {hover === i && totals[i] > 0 && (
                <div className={`tip absolute z-30 top-0 px-3 py-2.5 text-[12px] w-[190px] ${i > months.length / 2 ? "right-[60%]" : "left-[60%]"}`}>
                  <div className="flex justify-between font-extrabold text-[13px]"><span>{m}{partialLast && i === last ? " so far" : ""}</span><span className="num">{fmt(totals[i])}</span></div>
                  {stacks.length > 1 && <div className="mt-1.5 space-y-1">{stacks.map((st, si) => (st.values[i] ?? 0) > 0 && (
                    <div key={st.label} className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 min-w-0"><span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: colors[si % colors.length] }} /><span className="truncate">{st.label}</span></span><span className="num font-bold">{fmt(st.values[i] ?? 0)}</span></div>))}</div>}
                  {line ? (line.values[i] ?? 0) > 0 && <div className="mt-1.5 pt-1.5 border-t border-[color:var(--glass-edge)]"><div className="flex justify-between font-bold" style={{ color: line.color }}><span>{line.label}</span><span className="num">{fmt(line.values[i])}</span></div><div className="text-muted mt-0.5">{line.values[i] >= totals[i] ? `${fmt(line.values[i] - totals[i])} left after spending` : `${fmt(totals[i] - line.values[i])} more spent than came in`}</div></div>
                    : avg > 0 && <div className="mt-1.5 pt-1.5 border-t border-[color:var(--glass-edge)] text-muted">{totals[i] >= avg ? `${fmt(totals[i] - avg)} above` : `${fmt(avg - totals[i])} below`} average</div>}
                </div>
              )}
              <div className="text-[12px] font-bold num mb-1 whitespace-nowrap">{fmt(totals[i])}</div>
              <div className={`w-full max-w-[64px] flex flex-col-reverse rounded-xl overflow-hidden transition-opacity ${partialLast && i === last ? "outline-2 outline-dashed outline-offset-[-2px]" : ""}`}
                style={{ height: `${(totals[i] / max) * 100}%`, transformOrigin: "bottom", animation: intro ? `growY .55s var(--ease-out) ${i * 45}ms both` : undefined, transition: "height .55s var(--ease-out), opacity .2s", outlineColor: "var(--accent)", opacity: picked !== null ? (picked === i ? 1 : hover === i ? 0.6 : 0.28) : hover === null || hover === i ? 1 : 0.5, boxShadow: picked === i ? "0 0 0 2px var(--accent)" : undefined }}>
                {stacks.map((s, si) => <div key={s.label} style={{ height: totals[i] ? `${((s.values[i] ?? 0) / totals[i]) * 100}%` : 0, background: colors[si % colors.length], opacity: partialLast && i === last ? 0.55 : 1, transition: "height .55s var(--ease-out)" }} />)}
              </div>
              <div className={`text-[12.5px] mt-2 ${picked === i ? "font-extrabold t-acc" : "text-ink2"}`}>{m}</div>
              <div className="h-6 mt-1">{partialLast && i === last ? <span className="text-[11.5px] text-muted">so far</span> : ch(i) !== null ? <span className={`pill ${ch(i)! > 0 ? "p-bad" : "p-ok"}`}>{ch(i)! > 0 ? "▲" : "▼"} {Math.abs(Math.round(ch(i)! * 100))}%</span> : null}</div>
            </div>
          ))}
        </div>
        {stacks.length > 1 && <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[12.5px]">{stacks.map((s, si) => <span key={s.label} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[4px]" style={{ background: colors[si % colors.length] }} />{s.label}</span>)}</div>}
      </div>
    </div>
  );
}

/* a trend line laid over a bar chart: one point at the centre of each month's column, drawn in once */
function LineOver({ values, max, color, intro }: { values: number[]; max: number; color: string; intro: boolean }) {
  const n = values.length;
  const pts = values.map((v, i) => [((i + 0.5) / n) * 100, 100 - (Math.max(0, v) / max) * 100] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
  return (
    <div className="absolute inset-0 pointer-events-none z-20">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible">
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray="6 6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          style={{ clipPath: intro ? "inset(0 100% 0 0)" : "inset(0 0 0 0)", animation: intro ? "revealLine 1s var(--ease-out) .35s forwards" : undefined, transition: "d .55s var(--ease-out)" }} />
      </svg>
      {pts.map(([x, y], i) => values[i] > 0 && <span key={i} className="absolute w-2.5 h-2.5 rounded-full -translate-x-1/2 -translate-y-1/2 ring-2 ring-white" style={{ left: `${x}%`, top: `${y}%`, background: color, transition: "top .55s var(--ease-out)" }} />)}
    </div>
  );
}
