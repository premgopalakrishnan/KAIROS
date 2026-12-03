"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeOff, Home as HomeIcon, Layers, Plus, Settings2, Shuffle } from "lucide-react";
import { useStore } from "@/lib/store";
import { useModel } from "@/lib/model";
import { loadDemo } from "@/demo/load";
import { callFn, sb } from "@/lib/sb";
import { Mark, soft, Toast, useToast } from "@/ui/kit";
import { Splash } from "./Root";
import Home from "./Home";
import Insights from "./Insights";
import SortCards from "./Sort";
import Me from "./Me";
import QuickAdd from "./QuickAdd";
import Chat from "./Chat";
import Lock, { useIdleLock } from "./Lock";
import Setup from "./Setup";
import PaydaySplit from "./PaydaySplit";
import Wrap from "./Wrap";

export type Route = "home" | "insights" | "sort" | "me";
export type Overlay = null | "add" | "split" | "wrap" | "replan";

export default function Shell() {
  const { data, loading, error, refresh, eye, setEye } = useStore();
  const m = useModel();
  const [route, setRoute] = useState<Route>("home");
  const [tab, setTab] = useState<string>("week");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [seeding, setSeeding] = useState<string | null>(null);
  const toast = useToast();
  const lock = useIdleLock(data?.profile.idle_lock_minutes ?? 2, data?.profile.id);

  // the demo login rebuilds its persona the first time it opens
  const seededOnce = useRef(false);
  useEffect(() => {
    if (!data || seededOnce.current) return;
    if (data.profile.role === "demo" && data.goals.length === 0) {
      seededOnce.current = true;
      setSeeding("Connecting to the demo inbox");
      loadDemo(sb(), setSeeding).then(() => refresh()).catch((e) => toast.show(e.message)).finally(() => setSeeding(null));
    }
  }, [data, refresh, toast]);

  // back from Google / Microsoft consent: run the first scan straight away
  const handledReturn = useRef(false);
  useEffect(() => {
    if (!data || handledReturn.current) return;
    const q = new URLSearchParams(location.search);
    const id = q.get("connected"), err = q.get("mail_error");
    if (!id && !err) return;
    handledReturn.current = true;
    history.replaceState(null, "", location.pathname);
    if (err) { toast.show(`Mailbox not connected: ${err}`); return; }
    setRoute("me");
    toast.show("Mailbox connected. Rebuilding your last months from the inbox…");
    callFn<{ found: number; added: number }>("mail-scan", { mailbox_id: id, trigger: "manual" })
      .then((r) => { toast.show(`Inbox rebuilt · ${r.found} money mails · ${r.added} transactions`); refresh(); })
      .catch((e) => toast.show(e.message));
  }, [data, refresh, toast]);

  const go = (r: Route, t?: string) => soft(() => { setRoute(r); if (t) setTab(t); window.scrollTo({ top: 0 }); });

  if (error) return <Splash line={`Couldn't load: ${error}`} />;
  if (loading || !data) return <Splash />;
  if (seeding) return <Splash line={seeding + "…"} />;
  if (!data.profile.onboarded || overlay === "replan") return <Setup onDone={() => { setOverlay(null); refresh(); }} replan={overlay === "replan"} />;
  if (!m) return <Splash />;

  const nav: { r: Route; label: string; icon: React.ReactNode; badge?: number }[] = [
    { r: "home", label: "Home", icon: <HomeIcon size={20} /> },
    { r: "insights", label: "Insights", icon: <Layers size={20} /> },
    { r: "sort", label: "Sort", icon: <Shuffle size={20} />, badge: m.sortQueue.length },
    { r: "me", label: "Me", icon: <Settings2 size={20} /> },
  ];

  return (
    <div className="min-h-dvh md:flex">
      {/* desktop rail */}
      <aside className="hidden md:flex md:flex-col w-[232px] shrink-0 border-r border-line sticky top-0 h-dvh p-4">
        <div className="flex items-center gap-2.5 px-2 py-2 mb-4">
          <Mark size={34} progress={m.goalStates[0]?.pct ?? 0.5} />
          <span className="font-bold text-[18px]">Kairos</span>
        </div>
        <RailNav items={nav} route={route} onGo={go} />
        <button className="btn btn-primary mt-4" onClick={() => setOverlay("add")}><Plus size={18} /> Quick add</button>
        <div className="mt-auto space-y-2">
          <button className="btn btn-ghost w-full" onClick={() => setEye(!eye)}>{eye ? <EyeOff size={16} /> : <Eye size={16} />} {eye ? "Amounts hidden" : "Hide amounts"}</button>
          <div className="text-[11px] text-muted px-2">a CoKindle Labs product</div>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
        {/* mobile top bar */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 bg-bg/85 backdrop-blur-md border-b border-line/60">
          <div className="flex items-center gap-2"><Mark size={28} progress={m.goalStates[0]?.pct ?? 0.5} /><span className="font-bold">Kairos</span></div>
          <button aria-label="Hide amounts" className="press w-10 h-10 grid place-items-center rounded-full bg-soft border border-line" onClick={() => setEye(!eye)}>
            {eye ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </header>

        <main className="mx-auto max-w-[1100px] px-4 md:px-8 pt-4 md:pt-8" style={{ paddingBottom: "calc(110px + var(--safe-b))" }}>
          {route === "home" && <Home onGo={go} onOverlay={setOverlay} toast={toast.show} />}
          {route === "insights" && <Insights tab={tab} setTab={(t) => soft(() => setTab(t))} />}
          {route === "sort" && <SortCards toast={toast.show} />}
          {route === "me" && <Me toast={toast.show} onReplan={() => setOverlay("replan")} />}
          <footer className="text-center text-[11px] text-muted pt-10 md:hidden">a CoKindle Labs product</footer>
        </main>
      </div>

      {/* mobile bottom bar */}
      <BottomNav items={nav} route={route} onGo={go} onAdd={() => setOverlay("add")} />

      <QuickAdd open={overlay === "add"} onClose={() => setOverlay(null)} toast={toast.show} />
      <PaydaySplit open={overlay === "split"} onClose={() => setOverlay(null)} toast={toast.show} />
      <Wrap open={overlay === "wrap"} onClose={() => setOverlay(null)} />
      <Chat />
      <Toast msg={toast.msg} />
      {lock.locked && <Lock onUnlock={lock.unlock} />}
    </div>
  );
}

/* Pointer-following highlight on the rail */
function RailNav({ items, route, onGo }: { items: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; route: Route; onGo: (r: Route) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hl, setHl] = useState<{ y: number; h: number } | null>(null);
  const active = useRef<{ y: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-r="${route}"]`);
    if (el) { active.current = { y: el.offsetTop, h: el.offsetHeight }; setHl(active.current); }
  }, [route]);
  return (
    <div ref={ref} className="relative flex flex-col gap-1" onPointerLeave={() => setHl(active.current)}>
      {hl && <span className="absolute left-0 right-0 rounded-xl bg-soft border border-line" style={{ top: 0, height: hl.h, transform: `translateY(${hl.y}px)`, transition: "transform 220ms var(--ease-out), height 220ms var(--ease-out)" }} />}
      {items.map((i) => (
        <button
          key={i.r} data-r={i.r}
          onPointerEnter={(e) => setHl({ y: e.currentTarget.offsetTop, h: e.currentTarget.offsetHeight })}
          onClick={() => onGo(i.r)}
          className={`relative z-10 flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] font-semibold ${route === i.r ? "text-ink" : "text-muted"}`}
        >
          <span className={route === i.r ? "text-accent" : ""}>{i.icon}</span>{i.label}
          {!!i.badge && <span className="ml-auto text-[11px] min-w-5 h-5 px-1.5 grid place-items-center rounded-full bg-gold text-[#2a1230]">{i.badge}</span>}
        </button>
      ))}
    </div>
  );
}

function BottomNav({ items, route, onGo, onAdd }: { items: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; route: Route; onGo: (r: Route) => void; onAdd: () => void }) {
  const left = items.slice(0, 2), right = items.slice(2);
  const ref = useRef<HTMLDivElement>(null);
  const [x, setX] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-r="${route}"]`);
    if (el) setX({ x: el.offsetLeft, w: el.offsetWidth });
  }, [route]);
  const Btn = (i: (typeof items)[number]) => (
    <button key={i.r} data-r={i.r} onClick={() => onGo(i.r)} className={`relative z-10 flex-1 flex flex-col items-center justify-center gap-0.5 h-14 text-[11px] font-semibold ${route === i.r ? "text-ink" : "text-muted"}`}>
      <span className="relative">{i.icon}{!!i.badge && <span className="absolute -top-1.5 -right-2.5 text-[10px] min-w-4 h-4 px-1 grid place-items-center rounded-full bg-gold text-[#2a1230]">{i.badge}</span>}</span>
      {i.label}
    </button>
  );
  return (
    <nav className="md:hidden fixed left-3 right-3 z-40 card bg-panel/95 backdrop-blur-md" style={{ bottom: "calc(10px + var(--safe-b))" }}>
      <div ref={ref} className="relative flex items-center px-1">
        {x && <span className="absolute top-1.5 bottom-1.5 rounded-2xl bg-soft" style={{ left: 0, width: x.w, transform: `translateX(${x.x}px)`, transition: "transform 260ms var(--ease-out)" }} />}
        {left.map(Btn)}
        <button aria-label="Quick add" onClick={onAdd} className="press relative z-10 mx-1 w-12 h-12 rounded-full grid place-items-center grad-diag border border-line shadow-lg">
          <Plus size={22} />
        </button>
        {right.map(Btn)}
      </div>
    </nav>
  );
}
