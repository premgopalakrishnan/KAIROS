"use client";
import { useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { spanLabel } from "@/engine/engine";
import type { Transaction } from "@/engine/types";
import { useModel } from "@/lib/model";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Money } from "@/ui/kit";
import { fmtDate } from "./Home";

const QUICK = ["Food & Dining", "Groceries", "Shopping", "Transport", "Household", "Gifts", "Health", "Personal care", "Entertainment", "Bills & Utilities"];

/** turns "UPI to rk.traders@ybl" into "rk.traders" for a merchant name */
export function cleanName(raw: string | null) {
  if (!raw) return "Unknown";
  const m = raw.match(/(?:to|from)\s+([^@\s]+)@/i);
  const base = m ? m[1] : raw;
  return base.replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

export default function SortCards({ toast }: { toast: (m: string) => void }) {
  const m = useModel()!;
  const { data, refresh, patch } = useStore();
  const queue = m.sortQueue;
  const [cat, setCat] = useState<string | null>(null);
  const top = queue[0];

  const resolve = async (t: Transaction, categoryName: string, remember = true) => {
    const c = data!.categories.find((x) => x.name === categoryName);
    if (!c) return;
    // optimistic: drop the card at once
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, category_id: c.id, needs_sort: false } : x)) }));
    setCat(null);
    const name = cleanName(t.merchant_raw);
    let merchantId = t.merchant_id;
    if (remember && categoryName !== "Transfers") {
      const { data: mm } = await sb().from("merchants").upsert({ clean_name: name, default_category_id: c.id, aliases: [t.merchant_raw ?? name] }, { onConflict: "user_id,clean_name" }).select("id").single();
      merchantId = mm?.id ?? merchantId;
    }
    await sb().from("transactions").update({ category_id: c.id, needs_sort: false, merchant_id: merchantId }).eq("id", t.id);
    // same payee waiting in the queue → clear it too
    const same = queue.filter((x) => x.id !== t.id && x.merchant_raw === t.merchant_raw);
    if (same.length) await sb().from("transactions").update({ category_id: c.id, needs_sort: false, merchant_id: merchantId }).in("id", same.map((x) => x.id));
    toast(categoryName === "Transfers" ? "Marked as a transfer — not counted as spend" : `${name} → ${categoryName}. Remembered.${same.length ? ` ${same.length} more cleared.` : ""}`);
    refresh(["transactions", "merchants"]);
  };

  return (
    <div className="space-y-4 max-w-[560px] mx-auto">
      <div>
        <h1 className="text-[24px] font-bold">Sort</h1>
        <p className="text-muted text-[14px]">{queue.length ? `${queue.length} spends Kairos wasn't sure about. One answer and the payee is remembered.` : "All clear. Nothing to sort."}</p>
      </div>

      <div className="relative h-[300px]">
        {queue.slice(0, 3).reverse().map((t, i, arr) => {
          const depth = arr.length - 1 - i;
          return depth === 0
            ? <SwipeCard key={t.id} t={t} onRight={() => resolve(t, cat ?? m.categoryName(t) ?? "Uncategorised")} onLeft={() => resolve(t, "Transfers", false)} focusName={m.focus?.name} cost={m.costInDays(t.amount).value} />
            : <div key={t.id} className="absolute inset-0 card" style={{ transform: `translateY(${depth * 10}px) scale(${1 - depth * 0.04})`, opacity: 1 - depth * 0.3 }} />;
        })}
        {!top && <div className="absolute inset-0 card grid place-items-center text-ink2"><div className="text-center"><Check className="mx-auto mb-2 t-ok" size={36} />Inbox is tidy.</div></div>}
      </div>

      {top && (
        <>
          <div className="flex flex-wrap gap-2 justify-center">
            {QUICK.map((q) => <button key={q} className="chip" data-on={cat === q} onClick={() => resolve(top, q)}>{q}</button>)}
          </div>
          <div className="flex justify-between text-[12px] text-muted px-2">
            <span className="flex items-center gap-1"><ArrowLeft size={14} /> swipe left: a transfer, not spend</span>
            <span className="flex items-center gap-1">tap a category <ArrowRight size={14} /></span>
          </div>
        </>
      )}
    </div>
  );
}

function SwipeCard({ t, onRight, onLeft, focusName, cost }: { t: Transaction; onRight: () => void; onLeft: () => void; focusName?: string; cost: number | null }) {
  const x = useMotionValue(0);
  const rot = useTransform(x, [-200, 200], [-8, 8]);
  const leftHint = useTransform(x, [-120, -20], [1, 0]);
  const rightHint = useTransform(x, [20, 120], [0, 1]);
  return (
    <motion.div
      className="absolute inset-0 card p-6 flex flex-col touch-none cursor-grab active:cursor-grabbing"
      style={{ x, rotate: rot }}
      drag="x" dragElastic={0.6} dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={(_, i) => {
        if (i.offset.x < -110 || i.velocity.x < -600) animate(x, -600, { duration: 0.25 }).then(onLeft);
        else if (i.offset.x > 110 || i.velocity.x > 600) animate(x, 600, { duration: 0.25 }).then(onRight);
      }}
      initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}
    >
      <motion.div style={{ opacity: leftHint }} className="absolute top-4 left-4 text-[12px] font-bold px-2 py-1 rounded-md bg-soft text-ink2">TRANSFER</motion.div>
      <motion.div style={{ opacity: rightHint }} className="absolute top-4 right-4 text-[12px] font-bold px-2 py-1 rounded-md bg-accent text-[#2a1230]">KEEP</motion.div>
      <div className="text-[13px] text-muted mt-6">{fmtDate(t.txn_date)} · {t.channel.toUpperCase()} · from mail</div>
      <div className="serif text-[52px] leading-none mt-2"><Money v={t.amount} /></div>
      <div className="text-[17px] font-semibold mt-3 break-all">{t.merchant_raw}</div>
      <div className="mt-auto text-[13px] text-ink2">If this was spending, it cost <b className="t-warn">{spanLabel(cost)}</b> of {focusName}.</div>
      <div className="text-[13px] text-muted mt-1">What was it?</div>
    </motion.div>
  );
}
