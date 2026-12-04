"use client";
import { useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { ArrowLeft, Check } from "lucide-react";
import { BUCKET_LABEL, inr, timeLabel } from "@/engine/budget";
import type { Transaction } from "@/engine/types";
import { cleanName, useKairos } from "@/lib/kairos";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { fmtDate } from "@/lib/fmt";
import { Money } from "@/ui/kit";

export default function Clarify({ toast }: { toast: (m: string) => void }) {
  const k = useKairos()!;
  const { refresh, patch } = useStore();
  const queue = k.clarify;
  const top = queue[0];
  const sys = (name: string) => k.system.find((c) => c.name === name)?.id ?? null;

  const drop = (t: Transaction, change: Partial<Transaction>) =>
    patch((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, ...change, needs_sort: false } : x)) }));

  const asSpend = async (t: Transaction, lineId: string, name: string) => {
    drop(t, { category_id: lineId });
    const payee = cleanName(t.merchant_raw);
    const { data: mm } = await sb().from("merchants").upsert({ clean_name: payee, default_category_id: lineId, aliases: [t.merchant_raw ?? payee] }, { onConflict: "user_id,clean_name" }).select("id").single();
    const same = queue.filter((x) => x.merchant_raw === t.merchant_raw && x.direction === "debit").map((x) => x.id);
    await sb().from("transactions").update({ category_id: lineId, needs_sort: false, merchant_id: mm?.id ?? null }).in("id", same.length ? same : [t.id]);
    toast(`${payee} → ${name}. Remembered.${same.length > 1 ? ` ${same.length - 1} more cleared.` : ""}`);
    refresh(["transactions", "merchants"]);
  };
  const asTransfer = async (t: Transaction) => {
    drop(t, { category_id: sys("Transfers") });
    await sb().from("transactions").update({ category_id: sys("Transfers"), needs_sort: false }).eq("id", t.id);
    toast("Marked as your own transfer. Not counted as spend or income.");
    refresh(["transactions"]);
  };
  const asIncome = async (t: Transaction, streamId: string, label: string) => {
    drop(t, { income_source_id: streamId, category_id: sys("Other income") });
    await sb().from("transactions").update({ income_source_id: streamId, category_id: sys("Other income"), needs_sort: false }).eq("id", t.id);
    toast(`Counted as ${label} income for this month.`);
    refresh(["transactions"]);
  };
  const newStream = async (t: Transaction) => {
    const label = prompt("Name this income stream", "Freelance");
    if (!label) return;
    const { data: s, error } = await sb().from("income_sources").insert({ kind: "other", label, amount_monthly: t.amount, payday: Number(t.txn_date.slice(8, 10)), varies: true, sort: k.streams.length, match_hint: cleanName(t.merchant_raw) }).select("id").single();
    if (error || !s) return toast(error?.message ?? "Couldn't add the stream");
    await asIncome(t, s.id, label);
    refresh(["incomes"]);
  };
  const asRefund = async (t: Transaction) => {
    drop(t, { category_id: sys("Other income") });
    await sb().from("transactions").update({ category_id: sys("Other income"), needs_sort: false, note: "refund" }).eq("id", t.id);
    toast("Marked as a refund. Not counted as income.");
    refresh(["transactions"]);
  };

  const living = k.lines.filter((l) => l.bucket === "living");
  const others = k.lines.filter((l) => l.bucket !== "living");

  return (
    <div className="space-y-4 max-w-[620px] mx-auto">
      <div className="rise">
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Clarify</h1>
        <p className="text-muted text-[14px]">{queue.length ? `${queue.length} item${queue.length > 1 ? "s" : ""} Kairos wasn't sure about. Answer once and the payee is remembered.` : "All clear. Nothing to clarify."}</p>
      </div>

      <div className="relative h-[280px]">
        {queue.slice(0, 3).reverse().map((t, i, arr) => {
          const depth = arr.length - 1 - i;
          return depth === 0
            ? <SwipeCard key={t.id} t={t} days={k.days(t.amount)} onLeft={() => asTransfer(t)} />
            : <div key={t.id} className="absolute inset-0 card" style={{ transform: `translateY(${depth * 10}px) scale(${1 - depth * 0.04})`, opacity: 1 - depth * 0.3 }} />;
        })}
        {!top && <div className="absolute inset-0 card grid place-items-center text-ink2"><div className="text-center"><Check className="mx-auto mb-2 t-ok" size={36} />Everything is clear.</div></div>}
      </div>

      {top && top.direction === "debit" && (
        <div className="card p-4 space-y-3">
          <div className="label">{BUCKET_LABEL.living}</div>
          <div className="flex flex-wrap gap-2">{living.map((l) => <button key={l.id} className="chip" onClick={() => asSpend(top, l.id, l.name)}>{l.name}</button>)}</div>
          <div className="label pt-1">Other</div>
          <div className="flex flex-wrap gap-2">
            {others.map((l) => <button key={l.id} className="chip" onClick={() => asSpend(top, l.id, l.name)}>{l.name}</button>)}
            <button className="chip" onClick={() => asTransfer(top)}><ArrowLeft size={13} /> My own transfer</button>
          </div>
        </div>
      )}
      {top && top.direction === "credit" && (
        <div className="card p-4 space-y-3">
          <div className="label">Money in · what is it?</div>
          <div className="flex flex-wrap gap-2">
            {k.streams.map((s) => <button key={s.id} className="chip" onClick={() => asIncome(top, s.id, s.label ?? s.kind)}>{s.label ?? s.kind}</button>)}
            <button className="chip" data-on="true" onClick={() => newStream(top)}>+ New income stream</button>
            <button className="chip" onClick={() => asRefund(top)}>Refund</button>
            <button className="chip" onClick={() => asTransfer(top)}>My own transfer</button>
          </div>
        </div>
      )}
      {top && <p className="text-center text-[12px] text-muted">Swipe the card left if it was a transfer between your own accounts.</p>}
    </div>
  );
}

function SwipeCard({ t, days, onLeft }: { t: Transaction; days: number | null; onLeft: () => void }) {
  const x = useMotionValue(0);
  const rot = useTransform(x, [-200, 200], [-7, 7]);
  const leftHint = useTransform(x, [-120, -20], [1, 0]);
  const credit = t.direction === "credit";
  return (
    <motion.div
      className={`absolute inset-0 tile ${credit ? "tint-ok" : "tint-living"} p-6 flex flex-col touch-none cursor-grab active:cursor-grabbing`}
      style={{ x, rotate: rot }}
      drag="x" dragElastic={0.6} dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={(_, i) => { if (i.offset.x < -110 || i.velocity.x < -600) animate(x, -600, { duration: 0.25 }).then(onLeft); }}
      initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}
    >
      <motion.div style={{ opacity: leftHint }} className="absolute top-4 left-4 pill p-mute">OWN TRANSFER</motion.div>
      <div className="text-[12.5px] text-muted mt-5">{fmtDate(t.txn_date)} · {t.channel.toUpperCase()} · {credit ? "money in" : "money out"}</div>
      <div className="text-[46px] font-extrabold tracking-tight leading-none mt-2"><Money v={t.amount} /></div>
      <div className="text-[16px] font-semibold mt-3 break-all">{t.merchant_raw}</div>
      <div className="mt-auto text-[13px] text-ink2">{credit ? `If this is income, it adds ${inr(t.amount)} to this month.` : <>If this was spending, it cost <b className="t-acc">{timeLabel(days)} of extra work</b>.</>}</div>
    </motion.div>
  );
}
