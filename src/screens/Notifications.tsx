"use client";
import { useEffect } from "react";
import { BellRing, CalendarClock, IndianRupee, Moon, Wallet } from "lucide-react";
import { useKairos, type Alert } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Sheet } from "@/ui/kit";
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
  return a.kind === "unknown_credit" || a.kind === "clarify" ? "clarify" : a.kind === "late_income" || a.kind === "new_month" ? "home" : "budget";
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
  if (!k) return null;
  return (
    <Sheet open={open} onClose={onClose} title={<span className="flex items-center gap-2"><BellRing size={18} /> Notifications</span>} tall>
      <div className="space-y-4 pb-3">
        <section className="space-y-2">
          <div className="kicker">Needs you</div>
          {k.alerts.length === 0 && <p className="text-[13.5px] text-muted">Nothing needs you right now.</p>}
          {k.alerts.map((a) => (
            <button key={a.id} className={`tile w-full text-left ${a.tone === "bad" ? "tint-bad" : a.tone === "warn" ? "tint-warn" : ""}`} onClick={() => { onClose(); onGo(routeFor(a)); }}>
              <div className="font-extrabold text-[14px]">{a.title}</div>
              <div className="text-[13px] text-ink2">{a.body}</div>
            </button>
          ))}
        </section>
        <section className="space-y-1">
          <div className="kicker">Earlier</div>
          {k.nudges.length === 0 && <p className="text-[13.5px] text-muted">Alerts, payday snapshots and your 10 PM summary land here.</p>}
          <div className="divide-y divide-[color:var(--glass-edge)]">
            {k.nudges.slice(0, 30).map((n) => (
              <div key={n.id} className="flex gap-3 py-2.5">
                <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center card-soft t-acc">{ICON[n.kind] ?? <BellRing size={15} />}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted"><span className="font-bold uppercase tracking-wide">{LABEL[n.kind] ?? "Kairos"}</span><span>{when(n.created_at)}</span></div>
                  <div className={`text-[13.5px] ${n.read_at ? "text-ink2" : "text-ink font-semibold"}`}>{n.body}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
        <p className="text-[11.5px] text-muted">For now, alerts show here in the app. Phone notifications come in a later phase; email alerts after that.</p>
      </div>
    </Sheet>
  );
}
