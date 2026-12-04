"use client";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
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

/* ---------- sliding pill selector (Nidhi: gradient glass indicator glides under the choice) ---------- */
export function Pills<T extends string>({ options, value, onChange, size = "md", className = "" }: {
  options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: "sm" | "md"; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLButtonElement>(`[data-v="${CSS.escape(value)}"]`);
    if (el) setBox({ x: el.offsetLeft, w: el.offsetWidth });
  }, [value, options.length]);
  const h = size === "sm" ? "h-8 text-[12px]" : "h-9 text-[13px]";
  return (
    <div ref={ref} className={`relative inline-flex max-w-full rounded-full p-[3px] border overflow-x-auto no-scrollbar ${className}`}
      style={{ background: "color-mix(in oklab, var(--ink) 6%, var(--glass))", borderColor: "color-mix(in oklab, var(--ink) 12%, transparent)", boxShadow: "inset 0 1px 2px rgba(0,0,0,.06)" }}>
      {box && <span className="ind" style={{ top: 3, bottom: 3, left: 0, width: box.w, transform: `translateX(${box.x}px)` }} />}
      {options.map((o) => (
        <button
          key={o.value}
          data-v={o.value}
          onClick={() => onChange(o.value)}
          className={`relative z-10 ${h} px-3.5 rounded-full font-bold whitespace-nowrap transition-colors duration-200 ${o.value === value ? "text-white" : "text-ink2 hover:text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- pointer-following highlight for any list of buttons (Nidhi rail / menus) ---------- */
export function useFollow<T extends HTMLElement>(activeKey: string, axis: "x" | "y" = "y") {
  const ref = useRef<T>(null);
  const [hl, setHl] = useState<{ p: number; s: number } | null>(null);
  const active = useRef<{ p: number; s: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-k="${CSS.escape(activeKey)}"]`);
    if (el) { active.current = axis === "y" ? { p: el.offsetTop, s: el.offsetHeight } : { p: el.offsetLeft, s: el.offsetWidth }; setHl(active.current); }
  }, [activeKey, axis]);
  const enter = (e: React.PointerEvent<HTMLElement>) => { const el = e.currentTarget; setHl(axis === "y" ? { p: el.offsetTop, s: el.offsetHeight } : { p: el.offsetLeft, s: el.offsetWidth }); };
  const leave = () => setHl(active.current);
  return { ref, hl, enter, leave };
}

/* ---------- the Kairos mark: a glass hourglass with a gold drop, the moment ---------- */
export function Mark({ size = 40, pulse = false }: { size?: number; progress?: number; k?: boolean; pulse?: boolean }) {
  const u = useId().replace(/:/g, "");
  const id = (s: string) => `${s}${u}`;
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden className={pulse ? "moment" : ""} style={{ flex: "none", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.25))" }}>
      <defs>
        <linearGradient id={id("kbg")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5A2C62" /><stop offset="1" stopColor="#26112A" /></linearGradient>
        <radialGradient id={id("ko1")} cx=".18" cy=".15" r=".6"><stop offset="0" stopColor="#C478AA" stopOpacity=".55" /><stop offset="1" stopColor="#C478AA" stopOpacity="0" /></radialGradient>
        <linearGradient id={id("kgl")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".34" /><stop offset="1" stopColor="#fff" stopOpacity=".10" /></linearGradient>
        <linearGradient id={id("ksd")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F4D9EC" /><stop offset="1" stopColor="#C995BE" /></linearGradient>
        <linearGradient id={id("kgd")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FBD873" /><stop offset="1" stopColor="#D99A1E" /></linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="230" fill={`url(#${id("kbg")})`} />
      <rect width="1024" height="1024" rx="230" fill={`url(#${id("ko1")})`} />
      <path d="M300 230 H724 Q744 230 738 250 Q700 400 548 494 Q528 512 548 530 Q700 624 738 774 Q744 794 724 794 H300 Q280 794 286 774 Q324 624 476 530 Q496 512 476 494 Q324 400 286 250 Q280 230 300 230 Z" fill={`url(#${id("kgl")})`} stroke="#F4EAF2" strokeOpacity=".75" strokeWidth="16" />
      <path d="M392 380 H632 Q590 440 530 478 Q512 490 494 478 Q434 440 392 380 Z" fill={`url(#${id("ksd")})`} opacity=".9" />
      <path d="M330 770 Q350 680 512 640 Q674 680 694 770 Z" fill={`url(#${id("ksd")})`} />
      <circle cx="512" cy="580" r="34" fill={`url(#${id("kgd")})`} />
      <rect x="250" y="206" width="524" height="40" rx="20" fill="#F4EAF2" />
      <rect x="250" y="778" width="524" height="40" rx="20" fill="#F4EAF2" />
    </svg>
  );
}

/* ---------- bottom sheet ---------- */
export function Sheet({ open, onClose, children, title, tall = false }: { open: boolean; onClose: () => void; children: ReactNode; title?: ReactNode; tall?: boolean }) {
  const [mounted, setMounted] = useState(open);
  const [wide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches);
  useEffect(() => { if (open) setMounted(true); }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end md:items-center justify-center md:p-6" aria-modal role="dialog">
      <motion.div className="absolute inset-0 bg-black/55" initial={{ opacity: 0 }} animate={{ opacity: open ? 1 : 0 }} transition={{ duration: 0.2 }} onClick={onClose} />
      <motion.div
        className={`relative w-full md:w-[520px] card rounded-b-none md:rounded-[22px] flex flex-col ${tall ? "max-h-[92dvh]" : "max-h-[85dvh]"}`}
        style={{ paddingBottom: "calc(16px + var(--safe-b))" }}
        initial={wide ? { y: 24, opacity: 0, scale: 0.97 } : { y: "100%" }}
        animate={wide ? { y: open ? 0 : 16, opacity: open ? 1 : 0, scale: open ? 1 : 0.98 } : { y: open ? 0 : "100%" }}
        transition={{ duration: open ? 0.42 : 0.24, ease: [0.32, 0.72, 0, 1] }}
        onAnimationComplete={() => { if (!open) setMounted(false); }}
        drag={wide ? false : "y"} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.6 }}
        onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 500) onClose(); }}
      >
        <div className="mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-line md:hidden" />
        {title && <div className="px-5 pt-3 pb-2 text-[17px] font-bold">{title}</div>}
        <div className="px-5 pb-2 overflow-y-auto">{children}</div>
      </motion.div>
    </div>,
    document.body,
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

export function Bar({ pct, over = false, tint }: { pct: number; over?: boolean; tint?: string; state?: string }) {
  return (
    <div className={`bar ${over ? "over" : ""}`} style={tint ? ({ "--tint": tint } as React.CSSProperties) : undefined}>
      <b style={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%` }} />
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
