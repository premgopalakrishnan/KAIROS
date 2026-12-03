"use client";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { fmt, fmtShort } from "@/engine/engine";
import { useStore } from "@/lib/store";

/* ---------- soft view transitions (Prem's rule: never flicker) ---------- */
let queue: (() => void)[] | null = null;
export function soft(fn: () => void) {
  if (typeof document === "undefined") return fn();
  let rm = false;
  try { rm = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch {}
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> } };
  if (!doc.startViewTransition || rm || document.hidden || document.readyState !== "complete") return fn();
  if (queue) { queue.push(fn); return; }
  queue = [fn];
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    const a = queue!;
    queue = { push: (f: () => void) => f() } as unknown as (() => void)[];
    try { flushSync(() => a.forEach((f) => f())); } finally { queue = null; }
  };
  try {
    const t = doc.startViewTransition(run);
    [t.ready, t.finished, t.updateCallbackDone].forEach((p) => p?.catch?.(() => {}));
  } catch { run(); }
}

/* ---------- numbers that roll to their new value ---------- */
export function Rolling({ value, format = (n: number) => fmt(n), className = "" }: { value: number; format?: (n: number) => string; className?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) { mv.set(value); return; }
    const c = animate(mv, value, { duration: 0.7, ease: [0.23, 1, 0.32, 1] });
    return () => c.stop();
  }, [value, reduce, mv]);
  return <motion.span className={`num ${className}`}>{text}</motion.span>;
}

/* ---------- amounts respect the eye toggle ---------- */
export function Money({ v, short = false, roll = false, sign = false, className = "" }: { v: number; short?: boolean; roll?: boolean; sign?: boolean; className?: string }) {
  const { eye } = useStore();
  if (eye) return <span className={`masked ${className}`}>₹••••</span>;
  const f = (n: number) => `${sign && n > 0 ? "+" : n < 0 ? "−" : ""}₹${short ? fmtShort(Math.abs(n)) : fmt(Math.abs(n))}`;
  if (roll) return <Rolling value={v} format={f} className={className} />;
  return <span className={`num ${className}`}>{f(v)}</span>;
}

/* ---------- sliding pill selector ---------- */
export function Pills<T extends string>({ options, value, onChange, size = "md", className = "" }: {
  options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: "sm" | "md"; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLButtonElement>(`[data-v="${CSS.escape(value)}"]`);
    if (el) setBox({ x: el.offsetLeft, w: el.offsetWidth });
  }, [value, options.length]);
  const h = size === "sm" ? "h-8 text-[12px]" : "h-10 text-[13px]";
  return (
    <div ref={ref} className={`relative flex rounded-full bg-soft p-1 border border-line overflow-x-auto no-scrollbar ${className}`}>
      {box && (
        <span
          className="absolute top-1 bottom-1 rounded-full bg-accent"
          style={{ transform: `translateX(${box.x - 4}px)`, width: box.w, left: 4, transition: "transform 260ms var(--ease-out), width 260ms var(--ease-out)" }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          data-v={o.value}
          onClick={() => onChange(o.value)}
          className={`relative z-10 ${h} px-3.5 rounded-full font-semibold whitespace-nowrap transition-colors duration-200 ${o.value === value ? "text-[#2a1230]" : "text-ink2"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- the mark: K inside a progress ring whose leading edge is the gold moment ---------- */
export function Mark({ size = 40, progress = 0.78, k = true, pulse = false }: { size?: number; progress?: number; k?: boolean; pulse?: boolean }) {
  const r = 26, c = 2 * Math.PI * r;
  const p = Math.max(0.02, Math.min(1, progress));
  const ang = -Math.PI / 2 + p * 2 * Math.PI;
  const dx = 32 + r * Math.cos(ang), dy = 32 + r * Math.sin(ang);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" stroke="var(--line)" strokeWidth="4" />
      <motion.circle
        cx="32" cy="32" r={r} fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - p) }}
        transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }} transform="rotate(-90 32 32)"
      />
      {k && <path d="M25 20v24M25 33l13-13M30 28l9 16" stroke="var(--ink)" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />}
      <motion.circle initial={false} animate={{ cx: dx, cy: dy }} transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }} r="5" fill="var(--gold)" className={pulse ? "moment" : ""} />
    </svg>
  );
}

/* ---------- bottom sheet ---------- */
export function Sheet({ open, onClose, children, title, tall = false }: { open: boolean; onClose: () => void; children: ReactNode; title?: ReactNode; tall?: boolean }) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => { if (open) setMounted(true); }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!mounted) return null;
  return (
    <div className="fixed inset-0 z-50" aria-modal role="dialog">
      <motion.div className="absolute inset-0 bg-black/55" initial={{ opacity: 0 }} animate={{ opacity: open ? 1 : 0 }} transition={{ duration: 0.2 }} onClick={onClose} />
      <motion.div
        className={`absolute left-0 right-0 bottom-0 md:left-1/2 md:right-auto md:bottom-auto md:top-1/2 md:w-[520px] card rounded-b-none md:rounded-[22px] flex flex-col ${tall ? "max-h-[92dvh]" : "max-h-[85dvh]"}`}
        style={{ paddingBottom: "calc(16px + var(--safe-b))" }}
        initial={{ y: "100%" }}
        animate={{ y: open ? 0 : "100%" }}
        transition={{ duration: open ? 0.42 : 0.24, ease: [0.32, 0.72, 0, 1] }}
        onAnimationComplete={() => { if (!open) setMounted(false); }}
        drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.6 }}
        onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 500) onClose(); }}
      >
        <div className="mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-line md:hidden" />
        {title && <div className="px-5 pt-3 pb-2 text-[17px] font-bold">{title}</div>}
        <div className="px-5 pb-2 overflow-y-auto">{children}</div>
      </motion.div>
    </div>
  );
}

/* ---------- small helpers ---------- */
export function Section({ title, action, children, className = "" }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[13px] font-bold tracking-wide text-ink2 uppercase">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Bar({ pct, state }: { pct: number; state?: "green" | "amber" | "red" }) {
  const color = state === "red" ? "var(--bad)" : state === "amber" ? "var(--warn)" : "var(--ok)";
  return (
    <div className="h-2 rounded-full bg-line overflow-hidden">
      <motion.div className="h-full rounded-full" style={{ background: color, originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: Math.min(1, pct) }} transition={{ duration: 0.7, ease: [0.23, 1, 0.32, 1] }} />
    </div>
  );
}

export function Toast({ msg }: { msg: string | null }) {
  return (
    <div className="pointer-events-none fixed left-1/2 -translate-x-1/2 z-[60]" style={{ bottom: "calc(96px + var(--safe-b))" }}>
      <motion.div
        initial={false}
        animate={{ opacity: msg ? 1 : 0, y: msg ? 0 : 12 }}
        transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
        className="card px-4 py-2.5 text-[14px] font-semibold shadow-2xl"
      >
        {msg}
      </motion.div>
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (m: string) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(null), 2600);
  };
  return { msg, show };
}
