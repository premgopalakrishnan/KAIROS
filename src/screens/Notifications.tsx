"use client";
import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BellRing, CalendarClock, ChevronRight, IndianRupee, Megaphone, Moon, Wallet, X } from "lucide-react";
import { useKairos, type Alert } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import type { Route } from "./Shell";

const ICON: Record<string, React.ReactNode> = {
  daily_snapshot: <Moon size={15} />, income_landed: <IndianRupee size={15} />, income_late: <CalendarClock size={15} />, bill_due: <CalendarClock size={15} />, over: <Wallet size={15} />,
};
const LABEL: Record<string, string> = { daily_snapshot: "10 PM snapshot", income_landed: "Income", income_late: "Expected income", bill_due: "Bill due", over: "Over budget" };

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const day = new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const t = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return day === today ? `Today, ${t}` : `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}, ${t}`;
}

export function routeFor(a: Alert): Route {
  switch (a.kind) {
    case "unknown_credit": case "clarify": return "clarify";
    case "late_income": case "bill_due": return "plan";
    case "new_month": return "next";
    default: return "budget";
  }
}

export default function Notifications({ open, onClose, onGo }: { open: boolean; onClose: () => void; onGo: (r: Route) => void }) {
  const k = useKairos();
  const { patch } = useStore();
  // opening the centre marks everything as read
  useEffect(() => {
    if (!open || !k?.unread.length) return;
    const ids = k.unread.map((n) => n.id);
    const at = new Date().toISOString();
    patch((d) => ({ ...d, nudges: d.nudges.map((n) => (ids.includes(n.id) ? { ...n, read_at: at } : n)) }));
    sb().from("nudges").update({ read_at: at }).in("id", ids).then(() => {});
  }, [open, k?.unread, patch]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onClose]);
  if (!k) return null;
  const tone = (a: Alert) => (a.tone === "bad" ? "var(--bad, #D0543F)" : a.tone === "warn" ? "#C9861A" : "#8E5A86");
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="fixed inset-0 z-[60]" style={{ background: "rgba(30,10,30,.12)" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={onClose} />
          <motion.div key="panel" role="dialog" aria-label="Notifications" className="notif fixed z-[61] flex flex-col"
            initial={{ opacity: 0, scale: 0.96, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }} style={{ transformOrigin: "top right" }}>
            <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-[color:var(--glass-edge)]">
              <div className="flex items-center gap-2 font-extrabold text-[15px]"><BellRing size={17} /> Notifications
                {k.alerts.length > 0 && <span className="pill p-mute">{k.alerts.length} need you</span>}</div>
              <button className="w-8 h-8 grid place-items-center rounded-full hover:bg-black/5" aria-label="Close" onClick={onClose}><X size={16} /></button>
            </div>
            <div className="overflow-y-auto px-2 py-2">
              <div className="kicker px-2 pt-1 pb-1.5">Needs you</div>
              {k.alerts.length === 0 && <p className="text-[13px] text-muted px-2 pb-2">Nothing needs you right now.</p>}
              {k.alerts.map((a) => (
                <button key={a.id} className="notif-row w-full text-left flex gap-3 items-start rounded-xl px-2 py-2.5" onClick={() => { onClose(); onGo(routeFor(a)); }}>
                  <span className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: tone(a) }} />
                  <span className="min-w-0 flex-1"><span className="block font-bold text-[13.5px]">{a.title}</span><span className="block text-[12.5px] text-ink2 line-clamp-2">{a.body}</span></span>
                  <ChevronRight size={15} className="text-muted mt-1 shrink-0" />
                </button>
              ))}
              <div className="kicker px-2 pt-3 pb-1.5">Earlier</div>
              {k.nudges.length === 0 && <p className="text-[13px] text-muted px-2 pb-2">Payday snapshots and your 10 PM summary land here.</p>}
              {k.nudges.slice(0, 30).map((n) => (
                <div key={n.id} className="flex gap-3 px-2 py-2.5">
                  <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center card-soft t-acc">{n.kind === "team_note" ? <Megaphone size={15} /> : ICON[n.kind] ?? <BellRing size={15} />}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted"><span className="font-bold uppercase tracking-wide">{n.kind === "team_note" && typeof (n.data as { from?: unknown } | null)?.from === "string" ? `From ${(n.data as { from: string }).from}` : LABEL[n.kind] ?? "Kairos"}</span><span>{when(n.created_at)}</span></div>
                    <div className={`text-[13px] ${n.read_at ? "text-ink2" : "text-ink font-semibold"}`}>{n.body}</div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
