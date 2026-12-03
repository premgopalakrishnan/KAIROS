"use client";
import { useEffect, useMemo, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { ChevronsRight } from "lucide-react";
import { fmt, spanLabel } from "@/engine/engine";
import { useModel } from "@/lib/model";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Money, Sheet } from "@/ui/kit";
import { Slider } from "./Setup";

export default function PaydaySplit({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const m = useModel();
  const { data } = useStore();
  const salary = useMemo(() => data?.transactions.find((t) => t.direction === "credit" && t.txn_date >= (m?.cycle.start ?? "") && m?.categoryName(t) === "Salary"), [data, m]);
  const [alloc, setAlloc] = useState<Record<string, number>>({});
  useEffect(() => { if (m && open) setAlloc(Object.fromEntries(m.goalStates.map((g) => [g.goal.id, g.monthly]))); }, [m, open]);
  if (!m) return null;

  const landed = salary?.amount ?? m.th;
  const goalsTotal = Object.values(alloc).reduce((a, b) => a + b, 0);
  const planned = m.goalStates.reduce((a, g) => a + g.monthly, 0);
  const extra = goalsTotal - planned;
  const left = landed - m.split.fixed - m.split.cushion - goalsTotal;

  const accept = async () => {
    await sb().from("nudges").insert({ kind: "payday_split", body: `Saved first: ₹${fmt(goalsTotal + m.split.cushion)}`, data: { alloc, cushion: m.split.cushion, landed } });
    toast(`Saved first: ₹${fmt(goalsTotal + m.split.cushion)} set aside. ₹${fmt(Math.max(0, left))} left to live on.`);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} tall title="Payday split">
      <div className="space-y-4 pb-2">
        <div className="card-soft p-4">
          <div className="text-[13px] text-muted">{salary ? "Salary landed" : "Expected on payday"}</div>
          <div className="serif text-[44px] leading-none"><Money v={landed} /></div>
          <div className="text-[13px] text-ink2 mt-1">Before you spend a rupee, this is where it goes.</div>
        </div>
        <Row label="Bills & EMIs (reserved)" v={m.split.fixed} />
        {m.split.cushion > 0 && <Row label="Safety cushion" v={m.split.cushion} />}
        {m.goalStates.map((g) => (
          <div key={g.goal.id} className="card-soft p-3">
            <Slider label={g.goal.name} value={alloc[g.goal.id] ?? g.monthly} min={0} max={Math.max(g.monthly * 3, 5000)} step={500} fmtV={(v) => `₹${fmt(v)}`} onChange={(v) => setAlloc({ ...alloc, [g.goal.id]: v })} />
            {g.goal.id === m.focus?.id && (alloc[g.goal.id] ?? 0) !== g.monthly && (
              <div className="text-[12px] mt-1">{(alloc[g.goal.id] ?? 0) > g.monthly ? <span className="t-ok">Arrives {spanLabel(((alloc[g.goal.id] - g.monthly) / g.monthly) * 30)} sooner on this month alone</span> : <span className="t-warn">Arrives {spanLabel(((g.monthly - alloc[g.goal.id]) / g.monthly) * 30)} later</span>}</div>
            )}
          </div>
        ))}
        <Row label="Left to live on" v={left} strong />
        {extra !== 0 && <p className="text-[12px] text-muted">{extra > 0 ? `₹${fmt(extra)} more than your plan goes to goals this month.` : `₹${fmt(-extra)} less than your plan goes to goals this month.`}</p>}
        <SwipeToAccept onAccept={accept} />
      </div>
    </Sheet>
  );
}

function Row({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return <div className={`flex justify-between px-1 ${strong ? "text-[16px] font-bold" : "text-[14px]"}`}><span className={strong ? "" : "text-ink2"}>{label}</span><Money v={v} roll /></div>;
}

function SwipeToAccept({ onAccept }: { onAccept: () => void }) {
  const x = useMotionValue(0);
  const [w, setW] = useState(300);
  const fill = useTransform(x, [0, w - 56], [0, 1]);
  return (
    <div ref={(el) => { if (el) setW(el.offsetWidth); }} className="relative h-14 rounded-full bg-soft border border-line overflow-hidden select-none">
      <motion.div className="absolute inset-y-0 left-0 bg-accent/25" style={{ width: useTransform(x, (v) => v + 56) }} />
      <motion.div style={{ opacity: useTransform(fill, [0, 0.5], [1, 0]) }} className="absolute inset-0 grid place-items-center text-[14px] font-semibold text-ink2 pointer-events-none">Swipe to save first</motion.div>
      <motion.button
        aria-label="Swipe to accept" className="absolute top-1 left-1 w-12 h-12 rounded-full bg-accent text-[#2a1230] grid place-items-center touch-none"
        style={{ x }} drag="x" dragConstraints={{ left: 0, right: w - 56 }} dragElastic={0.02} dragMomentum={false}
        onDragEnd={() => { if (x.get() > (w - 56) * 0.8) { animate(x, w - 56, { duration: 0.15 }); onAccept(); } else animate(x, 0, { type: "spring", bounce: 0.2, duration: 0.4 }); }}
        onKeyDown={(e) => { if (e.key === "Enter") onAccept(); }}
      >
        <ChevronsRight size={22} />
      </motion.button>
    </div>
  );
}
