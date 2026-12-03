"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Lock, Plus, Trash2 } from "lucide-react";
import { addDays, fmt, fmtShort, monthKey, recommendPlan, spanLabel } from "@/engine/engine";
import type { Commitment, Frequency, Goal, IncomeSource, PushLevel } from "@/engine/types";
import { useStore } from "@/lib/store";
import { todayIST } from "@/lib/model";
import { sb } from "@/lib/sb";
import { Mark, Money, Pills } from "@/ui/kit";
import { fmtDate } from "./Home";

/* ---------- local draft state ---------- */
interface DGoal { key: string; name: string; target: number; months: number; saved: number; growth: number }
interface DIncome { kind: string; amount: number; varies: boolean }
interface DCommit { key: string; kind: string; option_type: string; label: string; amount: number; frequency: Frequency; due_day: number; end_date: string | null; goal_key: string | null; growth: number | null; counts_as: "saving" | "fixed" }

const OPTIONS: { group: string; items: { label: string; kind: string; counts_as: "saving" | "fixed"; growth: number | null }[] }[] = [
  { group: "Bank & post office", items: ["FD", "RD", "NSC", "KVP", "MIS", "SCSS", "Sukanya Samriddhi"].map((l) => ({ label: l, kind: "saving", counts_as: "saving" as const, growth: 7 })) },
  { group: "Retirement", items: [{ label: "EPF / VPF", g: 8.25 }, { label: "PPF", g: 7.1 }, { label: "NPS", g: 9 }].map((x) => ({ label: x.label, kind: "saving", counts_as: "saving" as const, growth: x.g })) },
  { group: "Market", items: ["MF SIP", "Lump-sum MF", "Shares", "ETFs"].map((l) => ({ label: l, kind: "saving", counts_as: "saving" as const, growth: 10 })) },
  { group: "Gold", items: ["Gold bonds / ETFs", "Digital gold", "Jeweller's scheme"].map((l) => ({ label: l, kind: "saving", counts_as: "saving" as const, growth: 8 })) },
  { group: "Insurance (saving)", items: ["Endowment", "Money-back", "ULIP"].map((l) => ({ label: l, kind: "insurance_saving", counts_as: "saving" as const, growth: 5 })) },
  { group: "Insurance (protection)", items: ["Term cover", "Health cover"].map((l) => ({ label: l, kind: "insurance_protection", counts_as: "fixed" as const, growth: null })) },
  { group: "Chit fund", items: [{ label: "Chit fund", kind: "chit", counts_as: "saving" as const, growth: 6 }] },
  { group: "Loans", items: ["Home loan", "Vehicle loan", "Personal loan", "Education loan", "Gold loan", "Credit-card EMI"].map((l) => ({ label: l, kind: "loan_emi", counts_as: "fixed" as const, growth: null })) },
];

const GOAL_IDEAS = ["Family trip", "House down payment", "New car", "Child's education", "Wedding", "New laptop", "Emergency fund"];
let seq = 0;
const k = () => `k${++seq}`;

export default function Setup({ onDone, replan = false }: { onDone: () => void; replan?: boolean }) {
  const { data } = useStore();
  const today = todayIST();
  const existing = data!;

  // Start from what's already saved (edit plan) or sensible defaults (first run)
  const [goals, setGoals] = useState<DGoal[]>(() => existing.goals.length
    ? existing.goals.map((g) => ({ key: g.id, name: g.name, target: g.target, months: Math.max(3, Math.round((new Date(g.target_date).getTime() - Date.now()) / (30.44 * 864e5))), saved: g.already_saved, growth: g.growth_rate }))
    : [{ key: k(), name: "", target: 200000, months: 18, saved: 0, growth: 7 }]);
  const [cushion, setCushion] = useState<number>(Number(existing.profile.cushion_months_now ?? 0));
  const [incomes, setIncomes] = useState<DIncome[]>(() => existing.incomes.length ? existing.incomes.map((s) => ({ kind: s.kind, amount: s.amount_monthly, varies: s.varies })) : [{ kind: "salary", amount: 80000, varies: false }]);
  const [payday, setPayday] = useState<number>(existing.profile.payday ?? 1);
  const [home, setHome] = useState<"own" | "rent" | "family" | "pg">(existing.commitments.some((c) => c.kind === "rent") ? "rent" : existing.commitments.some((c) => c.kind === "home_emi") ? "own" : "rent");
  const [homeAmt, setHomeAmt] = useState<number>(existing.commitments.find((c) => c.kind === "rent" || c.kind === "home_emi")?.amount ?? 20000);
  const [homeEnd, setHomeEnd] = useState<string>("");
  const [ride, setRide] = useState<"car" | "bike" | "both" | "none">(existing.commitments.some((c) => c.kind === "vehicle_emi") ? "car" : "none");
  const [rideEmi, setRideEmi] = useState<number>(existing.commitments.find((c) => c.kind === "vehicle_emi")?.amount ?? 0);
  const [rideEnd, setRideEnd] = useState<string>(existing.commitments.find((c) => c.kind === "vehicle_emi")?.end_date ?? "");
  const [fuel, setFuel] = useState<number>(3000);
  const [commits, setCommits] = useState<DCommit[]>(() => existing.commitments.filter((c) => !["rent", "home_emi", "vehicle_emi"].includes(c.kind)).map((c) => ({ key: c.id, kind: c.kind, option_type: c.option_type ?? c.label, label: c.label, amount: c.amount, frequency: c.frequency, due_day: c.due_day ?? 5, end_date: c.end_date, goal_key: c.goal_id, growth: c.growth_rate, counts_as: c.counts_as })));
  const [basics, setBasics] = useState({ Electricity: 2500, Groceries: 10000, "Phone & internet": 1500, "Household help": 3000 });
  const [push, setPush] = useState<PushLevel>(existing.profile.push_level ?? "balanced");
  const [saveOverride, setSaveOverride] = useState<number | null>(null);
  const [step, setStep] = useState(replan ? 9 : 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // build engine inputs from the draft
  const engineIn = useMemo(() => {
    const g: Goal[] = goals.filter((x) => x.name && x.target > 0).map((x, i) => ({ id: x.key, name: x.name, photo_url: null, target: x.target, already_saved: x.saved, target_date: addDays(today, x.months * 30.44), priority: i + 1, is_focus: i === 0, growth_rate: x.growth }));
    const inc: IncomeSource[] = incomes.map((s, i) => ({ id: String(i), kind: s.kind, label: s.kind, amount_monthly: s.amount, payday, varies: s.varies }));
    const c: Commitment[] = [];
    if ((home === "rent" || home === "pg") && homeAmt > 0) c.push({ id: "home", kind: "rent", option_type: null, label: home === "pg" ? "PG" : "House rent", amount: homeAmt, frequency: "monthly", due_day: 5, start_date: today, end_date: null, goal_id: null, growth_rate: null, counts_as: "fixed" });
    if (home === "own" && homeAmt > 0) c.push({ id: "home", kind: "home_emi", option_type: "Home loan", label: "Home loan EMI", amount: homeAmt, frequency: "monthly", due_day: 5, start_date: today, end_date: homeEnd || null, goal_id: null, growth_rate: null, counts_as: "fixed" });
    if (ride !== "none" && rideEmi > 0) c.push({ id: "ride", kind: "vehicle_emi", option_type: "Vehicle loan", label: "Vehicle EMI", amount: rideEmi, frequency: "monthly", due_day: 10, start_date: today, end_date: rideEnd || null, goal_id: null, growth_rate: null, counts_as: "fixed" });
    for (const x of commits) c.push({ id: x.key, kind: x.kind, option_type: x.option_type, label: x.label, amount: x.amount, frequency: x.frequency, due_day: x.due_day, start_date: today, end_date: x.end_date, goal_id: x.goal_key, growth_rate: x.growth, counts_as: x.counts_as });
    const living = Object.values(basics).reduce((a, b) => a + b, 0) + (ride !== "none" ? fuel : 0);
    return { g, inc, c, living };
  }, [goals, incomes, payday, home, homeAmt, homeEnd, ride, rideEmi, rideEnd, fuel, commits, basics, today]);

  const plan = useMemo(() => recommendPlan({ today, incomes: engineIn.inc, commitments: engineIn.c, goals: engineIn.g, livingBasics: engineIn.living, push, cushionMonthsNow: cushion, saveOverride: saveOverride ?? undefined }), [engineIn, push, cushion, saveOverride, today]);

  const lockPlan = async () => {
    setBusy(true); setErr(null);
    try {
      const c = sb();
      const uid = existing.profile.id;
      const catId = (n: string) => existing.categories.find((x) => x.name === n)?.id;
      const month0 = monthKey(today) + "-01";
      if (!replan) {
        // first run: write the answers
        await c.from("profiles").update({ focus_goal_id: null }).eq("id", uid);
        await c.from("commitments").delete().eq("user_id", uid);
        await c.from("goals").delete().eq("user_id", uid);
        await c.from("income_sources").delete().eq("user_id", uid);
      }
      const goalIds: Record<string, string> = {};
      if (!replan) {
        const { data: gs, error } = await c.from("goals").insert(engineIn.g.map((g) => ({ name: g.name, target: g.target, already_saved: g.already_saved, target_date: g.target_date, priority: g.priority, is_focus: g.is_focus, growth_rate: g.growth_rate }))).select("id,name");
        if (error) throw error;
        engineIn.g.forEach((g, i) => (goalIds[g.id] = gs![i].id));
        await c.from("income_sources").insert(engineIn.inc.map((s) => ({ kind: s.kind, label: s.label, amount_monthly: s.amount_monthly, payday, varies: s.varies })));
        const { error: ce } = await c.from("commitments").insert(engineIn.c.map((x) => ({ kind: x.kind, option_type: x.option_type, label: x.label, amount: x.amount, frequency: x.frequency, due_day: x.due_day, start_date: x.start_date, end_date: x.end_date, goal_id: x.goal_id ? goalIds[x.goal_id] ?? null : null, growth_rate: x.growth_rate, counts_as: x.counts_as })));
        if (ce) throw ce;
        const kit = [["Groceries", basics.Groceries], ["Bills & Utilities", basics.Electricity + basics["Phone & internet"]], ["Household", basics["Household help"]], ["Fuel", ride !== "none" ? fuel : 0], ["Food & Dining", Math.round(plan.split.lifestyle * 0.3)], ["Shopping", Math.round(plan.split.lifestyle * 0.25)], ["Entertainment", Math.round(plan.split.lifestyle * 0.08)], ["Subscriptions", Math.round(plan.split.lifestyle * 0.06)]] as const;
        await c.from("kitties").delete().eq("user_id", uid);
        await c.from("kitties").insert(kit.filter(([, v]) => v > 0).map(([n, v]) => ({ category_id: catId(n), monthly_limit: v })));
      } else {
        existing.goals.forEach((g) => (goalIds[g.id] = g.id));
        // goal dates/targets may have moved on the reveal sliders
        for (const g of engineIn.g) await c.from("goals").update({ target: g.target, target_date: g.target_date, already_saved: g.already_saved }).eq("id", g.id);
      }
      const version = Math.max(0, ...existing.plans.map((p) => p.version)) + 1;
      // a new version applies from this month: switch off any older version that starts this month
      await c.from("plans").update({ is_active: false }).eq("user_id", uid);
      const { error: pe } = await c.from("plans").upsert({
        version, locked_at: new Date().toISOString(), effective_from: month0, is_active: true,
        split: plan.split, goal_contrib: Object.fromEntries(Object.entries(plan.goalContrib).map(([gk, v]) => [goalIds[gk] ?? gk, v])),
        assumptions: { push, livingBasics: engineIn.living, takeHome: plan.takeHome, cushionTarget: plan.cushionTarget, explanation: plan.explanation, saveOverride },
      }, { onConflict: "user_id,version" });
      if (pe) throw pe;
      const focus = engineIn.g[0] ? goalIds[engineIn.g[0].id] : null;
      await c.from("profiles").update({ onboarded: true, payday, push_level: push, cushion_months_now: cushion, focus_goal_id: focus }).eq("id", uid);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };

  const cards: { q: string; body: React.ReactNode; ok?: boolean }[] = [
    {
      q: "What are you saving for?",
      ok: goals.some((g) => g.name && g.target > 0),
      body: (
        <div className="space-y-4">
          {goals.map((g, i) => (
            <div key={g.key} className="card-soft p-4 space-y-3">
              <div className="flex gap-2">
                <input className="input" placeholder={i === 0 ? "e.g. Family trip to Goa" : "Another goal"} value={g.name} onChange={(e) => setGoals(goals.map((x) => x.key === g.key ? { ...x, name: e.target.value } : x))} />
                {goals.length > 1 && <button className="btn btn-ghost w-12 p-0 shrink-0" aria-label="Remove goal" onClick={() => setGoals(goals.filter((x) => x.key !== g.key))}><Trash2 size={16} /></button>}
              </div>
              {!g.name && <div className="flex flex-wrap gap-1.5">{GOAL_IDEAS.map((n) => <button key={n} className="chip h-7 text-[12px]" onClick={() => setGoals(goals.map((x) => x.key === g.key ? { ...x, name: n } : x))}>{n}</button>)}</div>}
              <Slider label="How much" value={g.target} min={10000} max={5000000} step={g.target < 200000 ? 5000 : g.target < 1000000 ? 25000 : 100000} fmtV={(v) => `₹${fmtShort(v)}`} onChange={(v) => setGoals(goals.map((x) => x.key === g.key ? { ...x, target: v, saved: Math.min(x.saved, v) } : x))} />
              <Slider label="By when" value={g.months} min={3} max={120} step={1} fmtV={(v) => `${fmtDate(addDays(today, v * 30.44))} · ${v < 24 ? `${v} months` : `${(v / 12).toFixed(1)} yrs`}`} onChange={(v) => setGoals(goals.map((x) => x.key === g.key ? { ...x, months: v } : x))} />
            </div>
          ))}
          {goals.length < 3 && <button className="btn btn-ghost" onClick={() => setGoals([...goals, { key: k(), name: "", target: 100000, months: 24, saved: 0, growth: 7 }])}><Plus size={16} /> Add a goal</button>}
          <p className="text-[12px] text-muted">The first goal is your focus — every spend is shown in days against it.</p>
        </div>
      ),
    },
    {
      q: "How much have you already put aside?",
      body: (
        <div className="space-y-4">
          {goals.filter((g) => g.name).map((g) => (
            <div key={g.key} className="card-soft p-4">
              <Slider label={g.name} value={g.saved} min={0} max={g.target} step={Math.max(1000, Math.round(g.target / 100 / 1000) * 1000)} fmtV={(v) => `₹${fmtShort(v)} · ${Math.round((v / g.target) * 100)}%`} onChange={(v) => setGoals(goals.map((x) => x.key === g.key ? { ...x, saved: v } : x))} />
              <div className="text-[12px] text-muted mt-1">Kairos tracks only the gap: ₹{fmtShort(g.target - g.saved)}</div>
            </div>
          ))}
        </div>
      ),
    },
    {
      q: "How big is your safety cushion today?",
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {[[0, "None yet"], [1, "About 1 month"], [3, "About 3 months"], [6, "6+ months"]].map(([v, l]) => <button key={v} className="chip h-12 justify-center" data-on={cushion === v} onClick={() => setCushion(Number(v))}>{l}</button>)}
          </div>
          <p className="text-[13px] text-ink2">Money you could live on if income stopped. The target is 3 months of expenses — 6 if your income varies or others depend on you.</p>
        </div>
      ),
    },
    {
      q: "Where does your money come from?",
      ok: incomes.some((s) => s.amount > 0),
      body: (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {["salary", "business", "freelance", "rent", "other"].map((kd) => {
              const on = incomes.some((s) => s.kind === kd);
              return <button key={kd} className="chip capitalize" data-on={on} onClick={() => setIncomes(on ? incomes.filter((s) => s.kind !== kd) : [...incomes, { kind: kd, amount: 20000, varies: kd !== "salary" && kd !== "rent" }])}>{kd === "rent" ? "Rent received" : kd}</button>;
            })}
          </div>
          {incomes.map((s) => (
            <div key={s.kind} className="card-soft p-4">
              <Slider label={`${s.kind === "rent" ? "Rent received" : s.kind[0].toUpperCase() + s.kind.slice(1)} · take-home a month`} value={s.amount} min={0} max={500000} step={1000} fmtV={(v) => `₹${fmt(v)}`} onChange={(v) => setIncomes(incomes.map((x) => x.kind === s.kind ? { ...x, amount: v } : x))} />
              <div className="flex gap-2 mt-2"><button className="chip h-8" data-on={!s.varies} onClick={() => setIncomes(incomes.map((x) => x.kind === s.kind ? { ...x, varies: false } : x))}>Fixed</button><button className="chip h-8" data-on={s.varies} onClick={() => setIncomes(incomes.map((x) => x.kind === s.kind ? { ...x, varies: true } : x))}>Varies</button></div>
            </div>
          ))}
          <Slider label="Payday" value={payday} min={1} max={31} step={1} fmtV={(v) => `${v}${["th", "st", "nd", "rd"][((v % 100) - 20) % 10] || ["th", "st", "nd", "rd"][v % 100] || "th"} of the month`} onChange={setPayday} />
          {incomes.some((s) => s.varies) && <p className="text-[12px] text-muted">Variable income is planned on 85% of what you entered — the lower average plus a buffer.</p>}
        </div>
      ),
    },
    {
      q: "Where do you live?",
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">{([["own", "Own home"], ["rent", "Rent"], ["family", "With family"], ["pg", "PG / hostel"]] as const).map(([v, l]) => <button key={v} className="chip h-12 justify-center" data-on={home === v} onClick={() => setHome(v)}>{l}</button>)}</div>
          {home !== "family" && <Slider label={home === "own" ? "Home loan EMI (0 if none)" : "Rent a month"} value={homeAmt} min={0} max={150000} step={500} fmtV={(v) => `₹${fmt(v)}`} onChange={setHomeAmt} />}
          {home === "own" && homeAmt > 0 && <DateField label="EMI ends" value={homeEnd} onChange={setHomeEnd} />}
        </div>
      ),
    },
    {
      q: "How do you get around?",
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2">{(["car", "bike", "both", "none"] as const).map((v) => <button key={v} className="chip h-12 justify-center capitalize" data-on={ride === v} onClick={() => setRide(v)}>{v}</button>)}</div>
          {ride !== "none" && <>
            <Slider label="Vehicle EMI (0 if none)" value={rideEmi} min={0} max={80000} step={500} fmtV={(v) => `₹${fmt(v)}`} onChange={setRideEmi} />
            {rideEmi > 0 && <DateField label="EMI ends" value={rideEnd} onChange={setRideEnd} />}
            <Slider label="Fuel a month" value={fuel} min={0} max={20000} step={250} fmtV={(v) => `₹${fmt(v)}`} onChange={setFuel} />
          </>}
        </div>
      ),
    },
    {
      q: "What are you already committed to?",
      body: <Commitments commits={commits} setCommits={setCommits} goals={goals} />,
    },
    {
      q: "Your monthly basics",
      body: (
        <div className="space-y-3">
          {(Object.keys(basics) as (keyof typeof basics)[]).map((n) => <Slider key={n} label={n} value={basics[n]} min={0} max={n === "Groceries" ? 40000 : 15000} step={250} fmtV={(v) => `₹${fmt(v)}`} onChange={(v) => setBasics({ ...basics, [n]: v })} />)}
          <p className="text-[12px] text-muted">Typical amounts are filled in. Nudge them to match your home.</p>
        </div>
      ),
    },
    {
      q: "How hard should Kairos push?",
      body: (
        <div className="space-y-2">
          {([["comfortable", "Comfortable", "Save 10% first. Room to breathe."], ["balanced", "Balanced", "Save 20% first. The healthy middle."], ["stretch", "Stretch", "Save 30% first. Goals arrive much sooner."]] as const).map(([v, l, s]) => (
            <button key={v} onClick={() => setPush(v)} className={`w-full text-left card-soft p-4 border-2 transition-colors ${push === v ? "border-accent" : "border-transparent"}`}>
              <div className="font-bold">{l}</div><div className="text-[13px] text-ink2">{s}</div>
            </button>
          ))}
        </div>
      ),
    },
  ];

  const isReveal = step >= cards.length;
  const back = () => (step > 0 && !(replan && step === cards.length) ? setStep(step - 1) : replan ? onDone() : null);

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="flex items-center gap-3 px-4 h-14 border-b border-line">
        <button aria-label="Back" className="press w-9 h-9 grid place-items-center rounded-full bg-soft" onClick={back} disabled={step === 0 && !replan}><ArrowLeft size={18} /></button>
        <div className="flex-1 h-1.5 rounded-full bg-line overflow-hidden">
          <motion.div className="h-full bg-accent rounded-full" style={{ originX: 0 }} animate={{ scaleX: (step + 1) / (cards.length + 1) }} transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }} />
        </div>
        <Mark size={28} progress={(step + 1) / (cards.length + 1)} />
      </header>
      <main className="flex-1 w-full max-w-[560px] mx-auto px-4 pt-6" style={{ paddingBottom: "calc(110px + var(--safe-b))" }}>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}>
            {!isReveal ? (
              <>
                <div className="text-[12px] text-muted font-semibold">{step + 1} of {cards.length}</div>
                <h1 className="serif text-[36px] leading-tight mt-1 mb-5">{cards[step].q}</h1>
                {cards[step].body}
              </>
            ) : (
              <Reveal plan={plan} goals={goals} setGoals={setGoals} push={push} setPush={(p) => { setPush(p); setSaveOverride(null); }} saveOverride={saveOverride} setSaveOverride={setSaveOverride} today={today} replan={replan} />
            )}
          </motion.div>
        </AnimatePresence>
        {err && <p className="t-bad text-[13px] mt-4">{err}</p>}
      </main>
      <footer className="fixed bottom-0 left-0 right-0 p-4 bg-bg/90 backdrop-blur-md border-t border-line" style={{ paddingBottom: "calc(16px + var(--safe-b))" }}>
        <div className="max-w-[560px] mx-auto flex gap-2">
          {replan && isReveal && <button className="btn btn-ghost flex-1 h-12" onClick={onDone}>Cancel</button>}
          {!isReveal
            ? <button className="btn btn-primary w-full h-12" disabled={cards[step].ok === false} onClick={() => setStep(step + 1)}>{step === cards.length - 1 ? "Show my plan" : "Next"}</button>
            : <button className="btn btn-primary flex-1 h-12" disabled={busy || plan.takeHome <= 0} onClick={lockPlan}><Lock size={16} /> {busy ? "Locking…" : replan ? `Save as Plan v${Math.max(0, ...existing.plans.map((p) => p.version)) + 1}` : "Lock plan"}</button>}
        </div>
      </footer>
    </div>
  );
}

function Reveal({ plan, goals, setGoals, push, setPush, saveOverride, setSaveOverride, today, replan }: {
  plan: ReturnType<typeof recommendPlan>; goals: DGoal[]; setGoals: (g: DGoal[]) => void; push: PushLevel; setPush: (p: PushLevel) => void;
  saveOverride: number | null; setSaveOverride: (n: number | null) => void; today: string; replan: boolean;
}) {
  const s = plan.split;
  const parts = [
    { k: "Fixed", v: s.fixed, c: "#C9A0DC", d: "Rent, EMIs, insurance" }, { k: "Living", v: s.living, c: "#E2B4D3", d: "Groceries, bills, help, fuel" },
    { k: "Lifestyle", v: s.lifestyle, c: "#F2C26B", d: "Food out, shopping, fun" }, { k: "Safety cushion", v: s.cushion, c: "#9FB7E8", d: "Until it reaches 3–6 months" },
    { k: "Goals", v: s.goals, c: "#8FD6A8", d: "Incl. SIPs and RDs" },
  ];
  const save = s.cushion + s.goals;
  return (
    <div className="space-y-4">
      <div>
        <div className="text-[12px] text-muted font-semibold">{replan ? "Edit plan · preview" : "Your plan"}</div>
        <h1 className="serif text-[36px] leading-tight mt-1">Save <Money v={save} /> first, every payday.</h1>
        <p className="text-[14px] text-ink2 mt-2">{plan.explanation}</p>
      </div>
      {plan.warnings.map((w) => <div key={w} className="card-soft p-3 text-[13px] t-warn">{w}</div>)}
      <div className="card p-4">
        <div className="flex h-3 rounded-full overflow-hidden gap-0.5">{parts.map((p) => <motion.div key={p.k} style={{ background: p.c }} animate={{ flexGrow: Math.max(0.001, p.v) }} transition={{ duration: 0.5 }} />)}</div>
        <div className="mt-3 divide-y divide-line">
          {parts.map((p) => <div key={p.k} className="flex justify-between py-2"><div><div className="text-[14px] font-semibold flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: p.c }} />{p.k}</div><div className="text-[12px] text-muted ml-[18px]">{p.d}</div></div><div className="text-right"><b><Money v={p.v} roll /></b><div className="text-[11px] text-muted">{plan.takeHome ? Math.round((p.v / plan.takeHome) * 100) : 0}%</div></div></div>)}
        </div>
      </div>
      <div className="card p-4 space-y-3">
        <Pills value={push} onChange={setPush} options={[{ value: "comfortable", label: "Comfortable" }, { value: "balanced", label: "Balanced" }, { value: "stretch", label: "Stretch" }]} />
        <Slider label="Save first each month" value={saveOverride ?? save} min={0} max={Math.max(save, Math.round(plan.takeHome * 0.6))} step={500} fmtV={(v) => `₹${fmt(v)}`} onChange={setSaveOverride} />
      </div>
      <div className="card p-4 space-y-4">
        <div className="text-[13px] font-bold text-ink2 uppercase tracking-wide">When each goal arrives</div>
        {goals.filter((g) => g.name).map((g) => {
          const a = plan.arrivals[g.key];
          const target = addDays(today, g.months * 30.44);
          const late = a?.arrival ? a.arrival > target : true;
          return (
            <div key={g.key}>
              <div className="flex justify-between text-[14px]"><b>{g.name}</b><span className={late ? "t-warn" : "t-ok"}>{a?.arrival ? fmtDate(a.arrival) : "not at this pace"}</span></div>
              <div className="text-[12px] text-muted mb-1">₹{fmt(plan.goalContrib[g.key] ?? 0)} a month · {a?.daysVsTarget != null ? (a.daysVsTarget >= 0 ? `${spanLabel(a.daysVsTarget)} early` : `${spanLabel(a.daysVsTarget)} late`) : ""}</div>
              <Slider label="Target date" value={g.months} min={3} max={120} step={1} fmtV={(v) => fmtDate(addDays(today, v * 30.44))} onChange={(v) => setGoals(goals.map((x) => x.key === g.key ? { ...x, months: v } : x))} />
            </div>
          );
        })}
      </div>
      <p className="text-[12px] text-muted">Starting point: 50/30/20 on take-home, bent to your real fixed costs and push level. Kairos suggests amounts and kinds of saving, never a specific fund or share. Once locked, the plan is read-only; edits save as a new version.</p>
    </div>
  );
}

function Commitments({ commits, setCommits, goals }: { commits: DCommit[]; setCommits: (c: DCommit[]) => void; goals: DGoal[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-3">
      {commits.map((c) => (
        <div key={c.key} className="card-soft p-4 space-y-3">
          <div className="flex justify-between items-center"><b>{c.option_type}</b><span className="flex items-center gap-2"><span className="text-[11px] text-muted">{c.counts_as === "saving" ? "counts as saving" : "fixed cost"}</span><button aria-label="Remove" onClick={() => setCommits(commits.filter((x) => x.key !== c.key))}><Trash2 size={15} /></button></span></div>
          <Slider label="Amount" value={c.amount} min={0} max={c.kind === "loan_emi" ? 150000 : 100000} step={500} fmtV={(v) => `₹${fmt(v)}`} onChange={(v) => setCommits(commits.map((x) => x.key === c.key ? { ...x, amount: v } : x))} />
          <div className="flex flex-wrap gap-1.5">{(["monthly", "quarterly", "half_yearly", "yearly", "one_time"] as Frequency[]).map((f) => <button key={f} className="chip h-7 text-[12px]" data-on={c.frequency === f} onClick={() => setCommits(commits.map((x) => x.key === c.key ? { ...x, frequency: f } : x))}>{f.replace("_", "-")}</button>)}</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="label">Due day</span><input className="input mt-1" type="number" min={1} max={31} value={c.due_day} onChange={(e) => setCommits(commits.map((x) => x.key === c.key ? { ...x, due_day: Math.min(31, Math.max(1, +e.target.value || 1)) } : x))} /></label>
            <DateField label="Ends (optional)" value={c.end_date ?? ""} onChange={(v) => setCommits(commits.map((x) => x.key === c.key ? { ...x, end_date: v || null } : x))} />
          </div>
          {c.counts_as === "saving" && (
            <>
              <div className="flex flex-wrap gap-1.5 items-center"><span className="label mr-1">For goal</span>
                <button className="chip h-7 text-[12px]" data-on={!c.goal_key} onClick={() => setCommits(commits.map((x) => x.key === c.key ? { ...x, goal_key: null } : x))}>None</button>
                {goals.filter((g) => g.name).map((g) => <button key={g.key} className="chip h-7 text-[12px]" data-on={c.goal_key === g.key} onClick={() => setCommits(commits.map((x) => x.key === c.key ? { ...x, goal_key: g.key } : x))}>{g.name}</button>)}
              </div>
              <Slider label="Expected growth a year" value={c.growth ?? 0} min={0} max={15} step={0.25} fmtV={(v) => `${v}%`} onChange={(v) => setCommits(commits.map((x) => x.key === c.key ? { ...x, growth: v } : x))} />
            </>
          )}
        </div>
      ))}
      {!adding ? <button className="btn btn-ghost" onClick={() => setAdding(true)}><Plus size={16} /> Add</button> : (
        <div className="card-soft p-3 max-h-[46dvh] overflow-y-auto">
          {OPTIONS.map((grp) => (
            <div key={grp.group} className="mb-3">
              <div className="label mb-1.5">{grp.group}</div>
              <div className="flex flex-wrap gap-1.5">{grp.items.map((it) => <button key={it.label} className="chip h-8" onClick={() => { setCommits([...commits, { key: k(), kind: it.kind, option_type: it.label, label: it.label, amount: 5000, frequency: "monthly", due_day: 5, end_date: null, goal_key: null, growth: it.growth, counts_as: it.counts_as }]); setAdding(false); }}>{it.label}</button>)}</div>
            </div>
          ))}
        </div>
      )}
      <p className="text-[12px] text-muted">Yearly or quarterly items become a monthly set-aside and show in Upcoming on their due date. When an EMI ends, Kairos offers to move that money to your goals.</p>
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, fmtV, disabled }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmtV: (v: number) => string; disabled?: boolean }) {
  const p = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <label className="block">
      <div className="flex justify-between items-baseline gap-2"><span className="label">{label}</span><span className="text-[15px] font-bold num text-right">{fmtV(value)}</span></div>
      <input type="range" className="slider" min={min} max={max} step={step} value={value} disabled={disabled} style={{ ["--p" as string]: `${p}%` }} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="block"><span className="label">{label}</span><input className="input mt-1" type="date" value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
