"use client";
/* Small SVG charts in the Nidhi manner: soft gradients, rounded marks, values that animate in. */
import { useId, useState } from "react";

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

export function Donut({ parts, size = 150, thickness = 20, center }: { parts: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = (size - thickness) / 2, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="color-mix(in oklab, var(--ink) 6%, transparent)" strokeWidth={thickness} />
        {parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = (
            <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={hover === i ? thickness + 4 : thickness}
              strokeDasharray={`${Math.max(0, len - 3)} ${c}`} strokeDashoffset={-acc} strokeLinecap="round"
              style={{ transition: "stroke-dasharray .7s var(--ease-out), stroke-width .2s" }}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
          );
          acc += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center pointer-events-none">
        {hover !== null ? <div><div className="text-[11px] text-muted font-bold">{parts[hover].label}</div><div className="text-[15px] font-extrabold">{Math.round((parts[hover].value / total) * 100)}%</div></div> : center}
      </div>
    </div>
  );
}

export function DayBars({ days, pace, fmt }: { days: { day: string; value: number }[]; pace: number; fmt: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(pace * 1.6, ...days.map((d) => d.value), 1);
  return (
    <div>
      <div className="relative h-[120px] flex items-end gap-[5px]">
        <div className="absolute left-0 right-0 border-t-2 border-dashed z-10 pointer-events-none" style={{ bottom: `${(pace / max) * 100}%`, borderColor: "color-mix(in oklab, var(--t-living) 70%, transparent)" }}>
          <span className="absolute left-0 -top-5 text-[10.5px] font-bold px-1 rounded bg-[color:var(--glass)]" style={{ color: "var(--t-living)" }}>daily share {fmt(pace)}</span>
        </div>
        {days.map((d, i) => {
          const over = d.value > pace;
          return (
            <div key={d.day} className="flex-1 h-full flex items-end relative" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              {hover === i && <div className="absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full card px-2 py-1 text-[11px] font-bold whitespace-nowrap z-20">{fmt(d.value)}</div>}
              <div className="w-full rounded-t-md" style={{ height: `${Math.max(2, (d.value / max) * 100)}%`, background: over ? "linear-gradient(180deg, var(--bad), color-mix(in oklab, var(--bad) 55%, #fff))" : "linear-gradient(180deg, var(--t-living), color-mix(in oklab, var(--t-living) 50%, #fff))", opacity: hover === null || hover === i ? 1 : 0.55, transformOrigin: "bottom", animation: `growY .5s var(--ease-out) ${i * 20}ms both`, transition: "opacity .15s" }} />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[10.5px] text-muted mt-1"><span>{new Date(days[0].day + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}</span><span>Today</span></div>
    </div>
  );
}
