"use client";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { X } from "lucide-react";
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
export function Pills<T extends string>({ options, value, onChange, size = "md", className = "", stretch = false, pinFirst = false }: {
  options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: "sm" | "md"; className?: string; stretch?: boolean;
  /** keep the first option (e.g. "All") frozen at the left while the rest scroll under it */
  pinFirst?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLButtonElement>(`[data-v="${CSS.escape(value)}"]`);
    setBox(el ? { x: el.offsetLeft, w: el.offsetWidth } : null); // a value outside the options (e.g. a month picked in a chart) lights none
    // when the pills are wider than the screen, bring the chosen one into view
    const c = ref.current;
    if (el && c && c.scrollWidth > c.clientWidth) c.scrollTo({ left: el.offsetLeft - (c.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
  }, [value, options.length]);
  // re-measure when the bar resizes (stretched pills change width with the card)
  useEffect(() => {
    const el = ref.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { const b = el.querySelector<HTMLButtonElement>(`[data-v="${CSS.escape(value)}"]`); if (b) setBox({ x: b.offsetLeft, w: b.offsetWidth }); });
    ro.observe(el); return () => ro.disconnect();
  }, [value]);
  const h = size === "sm" ? "h-8 text-[12px]" : "h-9 text-[13px]";
  const [hov, setHov] = useState<{ x: number; w: number } | null>(null);
  return (
    <div ref={ref} onPointerLeave={() => setHov(null)} className={`relative inline-flex max-w-full rounded-full p-[3px] border overflow-x-auto no-scrollbar ${className}`}
      style={{ background: "color-mix(in oklab, var(--ink) 6%, var(--glass))", borderColor: "color-mix(in oklab, var(--ink) 12%, transparent)", boxShadow: "inset 0 1px 2px rgba(0,0,0,.06)" }}>
      {hov && <span className="ind-hover" style={{ top: 3, bottom: 3, left: 0, width: hov.w, transform: `translateX(${hov.x}px)` }} />}
      {box && !(pinFirst && value === options[0]?.value) && <span className="ind" style={{ top: 3, bottom: 3, left: 0, width: box.w, transform: `translateX(${box.x}px)` }} />}
      {options.map((o, i) => (
        <button
          key={o.value}
          data-v={o.value}
          onPointerEnter={(e) => { if (e.pointerType !== "touch") setHov({ x: e.currentTarget.offsetLeft, w: e.currentTarget.offsetWidth }); }}
          onClick={() => onChange(o.value)}
          className={`${pinFirst && i === 0 ? "sticky left-0 z-20 pin-pill" : "relative z-10"} ${h} ${stretch ? "flex-1" : ""} px-3.5 rounded-full font-bold whitespace-nowrap transition-colors duration-200 ${o.value === value ? "text-white" : "text-ink2 hover:text-ink"}`}
        >
          {pinFirst && i === 0 && o.value === value && <span className="ind" style={{ inset: 0 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- pointer-following highlight for any list of buttons (Nidhi rail / menus) ---------- */
export function useFollow<T extends HTMLElement>(activeKey: string, axis: "x" | "y" = "y") {
  const ref = useRef<T>(null);
  const [hl, setHl] = useState<{ p: number; s: number } | null>(null); // the selected item: moves only when the choice changes
  const [hov, setHov] = useState<{ p: number; s: number } | null>(null); // a faint pill that follows the pointer
  const measure = (el: HTMLElement) => (axis === "y" ? { p: el.offsetTop, s: el.offsetHeight } : { p: el.offsetLeft, s: el.offsetWidth });
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-k="${CSS.escape(activeKey)}"]`);
    setHl(el ? measure(el) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, axis]);
  useEffect(() => {
    const root = ref.current; if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { const el = root.querySelector<HTMLElement>(`[data-k="${CSS.escape(activeKey)}"]`); if (el) setHl(measure(el)); });
    ro.observe(root); return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);
  const enter = (e: React.PointerEvent<HTMLElement>) => { if (e.pointerType === "touch") return; setHov(measure(e.currentTarget)); };
  const leave = () => setHov(null);
  return { ref, hl, hov, enter, leave };
}

/* ---------- the CoKindle Labs credit, as on DealBoard and NoshDesk: the CoKindle mark beside "A CoKindle Labs product" ---------- */
export function CoKindleCredit({ className = "" }: { className?: string }) {
  return (
    <div className={"flex items-center justify-center gap-2 text-[12px] text-muted " + className}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/cokindle-mark.png" alt="CoKindle" width={22} height={22} style={{ width: 22, height: 22, objectFit: "contain" }} />
      <span>A CoKindle Labs product</span>
    </div>
  );
}

/* ---------- the Kairos mark: a glass hourglass with a gold drop, the moment ---------- */
export function Mark({ size = 40, pulse = false }: { size?: number; progress?: number; k?: boolean; pulse?: boolean }) {
  // the glass app tile from the brand kit
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/tile-256.png" width={size} height={size} alt="" aria-hidden className={pulse ? "moment" : ""} style={{ flex: "none", width: size, height: size, borderRadius: size * 0.22, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.25))" }} />;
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
      <motion.div className="absolute inset-0 bg-black/55" initial={{ opacity: 0 }} animate={{ opacity: open ? 1 : 0 }} transition={{ duration: 0.2 }} />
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
        <button type="button" aria-label="Close" onClick={onClose} className="sheet-x absolute right-3 top-3 md:top-3.5 z-[1] w-8 h-8 rounded-full grid place-items-center"><X size={16} /></button>
        <div className="px-5 pt-3 pb-2 pr-12 text-[17px] font-bold min-h-[44px]">{title}</div>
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

/* range fill: how far along the slider is, for the track gradient */
export const pf = (v: number, min: number, max: number) => ({ ["--p" as string]: `${Math.max(0, Math.min(100, ((v - min) / (max - min || 1)) * 100))}%` }) as React.CSSProperties;

/* ---------- one centred filter bar: every screen's filters sit the same way ---------- */
export function FilterBar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`card filterbar ${className}`}>{children}</section>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="fld"><div className="label">{label}</div>{children}</div>;
}
