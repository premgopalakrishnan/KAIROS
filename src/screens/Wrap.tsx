"use client";
import { Share2 } from "lucide-react";
import { isVariableSpend, monthKey, spanLabel, sumBy } from "@/engine/engine";
import { useModel } from "@/lib/model";
import { useStore } from "@/lib/store";
import { Mark, Money, Sheet } from "@/ui/kit";

/** Month-end story card for the last closed month. */
export default function Wrap({ open, onClose }: { open: boolean; onClose: () => void }) {
  const m = useModel();
  const { data } = useStore();
  if (!m || !data) return null;
  const closed = m.history.filter((h) => h.month < m.month);
  const h = closed[closed.length - 1];
  if (!h) return <Sheet open={open} onClose={onClose} title="Monthly wrap"><p className="text-ink2 pb-4">Your first wrap arrives at the end of this month.</p></Sheet>;
  const label = new Date(h.month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
  const spends = data.transactions.filter((t) => monthKey(t.txn_date) === h.month && isVariableSpend(t, m.bucketOf));
  const topCat = sumBy(spends, m.categoryName, (t) => t.amount)[0];
  const topStore = sumBy(spends, m.merchantName, (t) => t.amount)[0];
  const won = (h.days ?? 0) >= 0;
  const share = async () => {
    const text = `${won ? "I won" : "I lost"} ${spanLabel(h.days)} on my ${m.focus?.name ?? "goal"} in ${label} — with Kairos.`;
    try { if (navigator.share) await navigator.share({ text, url: location.origin }); else { await navigator.clipboard.writeText(text); alert("Copied"); } } catch {}
  };
  return (
    <Sheet open={open} onClose={onClose} tall>
      <div className="pb-3">
        <div className="relative overflow-hidden rounded-[22px] grad-diag p-6 aspect-[4/5] flex flex-col">
          <div className="flex items-center gap-2"><Mark size={28} progress={0.72} /><b>Kairos · {label}</b></div>
          <div className="mt-auto">
            <div className="text-ink2 text-[15px]">{won ? "You won" : "You lost"}</div>
            <div className="serif text-[72px] leading-[0.9]">{spanLabel(h.days)}</div>
            <div className="text-[16px] mt-1">{won ? "closer to" : "further from"} <b>{m.focus?.name}</b></div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-2 text-[12px]">
            <div className="rounded-xl bg-black/20 p-3"><div className="text-ink2">Biggest category</div><b className="text-[14px]">{topCat?.key}</b></div>
            <div className="rounded-xl bg-black/20 p-3"><div className="text-ink2">Most visited</div><b className="text-[14px]">{topStore?.key}</b></div>
            <div className="rounded-xl bg-black/20 p-3 col-span-2"><div className="text-ink2">Against the plan</div><b className="text-[14px]"><Money v={h.surplus.value} sign /></b></div>
          </div>
          <div className="text-[11px] text-ink2 mt-4">a CoKindle Labs product</div>
        </div>
        <button className="btn btn-primary w-full mt-3" onClick={share}><Share2 size={16} /> Share</button>
      </div>
    </Sheet>
  );
}
