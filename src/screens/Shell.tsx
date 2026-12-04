"use client";
import { useEffect, useRef, useState } from "react";
import { Bell, Eye, EyeOff, Home as HomeIcon, ListChecks, Plus, ReceiptText, Settings2, SlidersHorizontal, Wallet } from "lucide-react";
import { useStore } from "@/lib/store";
import { useKairos } from "@/lib/kairos";
import { loadDemo } from "@/demo/load";
import { callFn, sb } from "@/lib/sb";
import { registerSW } from "@/lib/push";
import { Mark, soft, Toast, useFollow, useToast } from "@/ui/kit";
import { Splash } from "./Root";
import Home from "./Home";
import Budget from "./Budget";
import Clarify from "./Clarify";
import Ledger from "./Ledger";
import Settings from "./Settings";
import Plan from "./Plan";
import QuickAdd from "./QuickAdd";
import Chat from "./Chat";
import Lock, { useIdleLock } from "./Lock";
import Setup from "./Setup";
import Notifications from "./Notifications";

export type Route = "home" | "budget" | "plan" | "clarify" | "ledger" | "settings";

export default function Shell() {
  const { data, loading, error, refresh, eye, setEye } = useStore();
  const k = useKairos();
  const [route, setRoute] = useState<Route>("home");
  const [add, setAdd] = useState(false);
  const [bell, setBell] = useState(false);
  const [skipSetup, setSkipSetup] = useState(false);
  const [seeding, setSeeding] = useState<string | null>(null);
  const toast = useToast();
  const lock = useIdleLock(data?.profile.idle_lock_minutes ?? 2, data?.profile.id);

  // service worker: lets the app install on a phone and receive notifications
  useEffect(() => { registerSW(); }, []);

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
    setRoute("settings");
    toast.show("Mailbox connected. Rebuilding your last months from the inbox…");
    callFn<{ found: number; added: number }>("mail-scan", { mailbox_id: id, trigger: "manual" })
      .then((r) => { toast.show(`Inbox rebuilt · ${r.found} money mails · ${r.added} transactions`); refresh(); })
      .catch((e) => toast.show(e.message));
  }, [data, refresh, toast]);

  const go = (r: Route) => soft(() => { setRoute(r); setBell(false); window.scrollTo({ top: 0 }); });

  if (error === "PENDING") return <Waiting />;
  if (error) return <Splash line={`Couldn't load: ${error}`} />;
  if (loading || !data || !k) return <Splash />;
  if (seeding) return <Splash line={seeding + "…"} />;
  if (!data.hh.onboarded && !skipSetup) {
    if (data.profile.role !== "admin") return <Waiting line="Kairos isn't set up yet. An admin finishes the first setup, then you're in." />;
    const sample = async () => {
      if (!confirm("Load the sample persona (Arjun, six months of history)? You can replace it later.")) return;
      setSeeding("Loading sample data");
      try { await loadDemo(sb(), setSeeding); await refresh(); } catch (e) { toast.show((e as Error).message); }
      setSeeding(null);
    };
    return <Setup onDone={() => refresh()} onSample={sample} onSkip={() => { setSkipSetup(true); setRoute("settings"); }} />;
  }

  const nav = ([
    { r: "home", label: "Home", icon: <HomeIcon size={19} /> },
    { r: "budget", label: "Budget", icon: <Wallet size={19} />, mod: "budget" },
    { r: "plan", label: "Plan", icon: <SlidersHorizontal size={19} />, mod: "plan" },
    { r: "clarify", label: "Clarify", icon: <ListChecks size={19} />, badge: k.clarify.length, mod: "clarify" },
    { r: "ledger", label: "Ledger", icon: <ReceiptText size={19} />, mod: "ledger" },
  ] as { r: Route; label: string; icon: React.ReactNode; badge?: number; mod?: string }[]).filter((n) => !n.mod || k.on(n.mod));
  const bellOn = k.on("notifications");
  const addOn = k.on("quick_add");
  const alertsN = k.alerts.length + k.unread.length;
  const allowed = (r: Route) => r === "home" || r === "settings" || nav.some((n) => n.r === r);
  const view: Route = allowed(route) ? route : "home";

  return (
    <div className="min-h-dvh md:flex">
      {/* desktop: glass side menu */}
      <aside className="hidden md:flex md:flex-col w-[236px] shrink-0 sticky top-0 h-dvh p-3">
        <div className="glass h-full flex flex-col p-3 rounded-[22px]">
          <div className="flex items-center gap-2.5 px-2 py-2 mb-3">
            <Mark size={36} />
            <div><div className="font-extrabold text-[18px] leading-none tracking-tight">Kairos</div><div className="text-[11px] text-muted mt-1">a moment closer to your goal</div></div>
          </div>
          <RailNav items={[...nav, { r: "settings", label: "Settings", icon: <Settings2 size={19} /> }]} route={view} onGo={go} />
          {addOn && <button className="btn btn-primary mt-4" onClick={() => setAdd(true)}><Plus size={18} /> Quick add</button>}
          <div className="mt-auto space-y-2">
            {bellOn && <button className="btn btn-ghost w-full h-10" onClick={() => setBell(true)}><Bell size={16} /> Notifications {alertsN > 0 && <span className="pill p-bad">{alertsN}</span>}</button>}
            <button className="btn btn-ghost w-full h-10" onClick={() => setEye(!eye)}>{eye ? <EyeOff size={16} /> : <Eye size={16} />} {eye ? "Amounts hidden" : "Hide amounts"}</button>
            <div className="text-[11px] text-muted px-2 pt-1">Hackathon Batch 30</div>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
        {/* phone: glass top bar */}
        <header className="md:hidden sticky top-0 z-30 px-3 pt-2">
          <div className="glass flex items-center justify-between px-3 h-14 rounded-[18px]">
            <div className="flex items-center gap-2"><Mark size={30} /><span className="font-extrabold tracking-tight">Kairos</span></div>
            <div className="flex items-center gap-1.5">
              {bellOn && <IconBtn label="Notifications" onClick={() => setBell(true)} dot={alertsN}><Bell size={18} /></IconBtn>}
              <IconBtn label="Hide amounts" onClick={() => setEye(!eye)}>{eye ? <EyeOff size={18} /> : <Eye size={18} />}</IconBtn>
              <IconBtn label="Settings" onClick={() => go("settings")}><Settings2 size={18} /></IconBtn>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1360px] px-4 md:px-7 pt-4 md:pt-7" style={{ paddingBottom: "calc(116px + var(--safe-b))" }}>
          {view === "home" && <Home onGo={go} toast={toast.show} />}
          {view === "budget" && <Budget onGo={go} toast={toast.show} />}
          {view === "plan" && <Plan toast={toast.show} />}
          {view === "clarify" && <Clarify toast={toast.show} />}
          {view === "ledger" && <Ledger toast={toast.show} />}
          {view === "settings" && <Settings toast={toast.show} />}
        </main>
      </div>

      <BottomNav items={nav} route={view} onGo={go} onAdd={addOn ? () => setAdd(true) : null} />

      <QuickAdd open={add} onClose={() => setAdd(false)} toast={toast.show} />
      <Notifications open={bell} onClose={() => setBell(false)} onGo={go} />
      {k.on("chat") && <Chat />}
      <Toast msg={toast.msg} />
      {lock.locked && <Lock onUnlock={lock.unlock} />}
    </div>
  );
}

function IconBtn({ label, onClick, children, dot }: { label: string; onClick: () => void; children: React.ReactNode; dot?: number }) {
  return (
    <button aria-label={label} onClick={onClick} className="press relative w-10 h-10 grid place-items-center rounded-full btn-ghost">
      {children}
      {!!dot && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 grid place-items-center rounded-full text-[10px] font-bold text-[#2E1533]" style={{ background: "var(--bad)" }}>{dot}</span>}
    </button>
  );
}

/* Pointer-following highlight on the side menu */
function RailNav({ items, route, onGo }: { items: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; route: Route; onGo: (r: Route) => void }) {
  const f = useFollow<HTMLDivElement>(route, "y");
  return (
    <div ref={f.ref} className="relative flex flex-col gap-1" onPointerLeave={f.leave}>
      {f.hl && <span className="absolute left-0 right-0 rounded-xl ind-quiet" style={{ top: 0, height: f.hl.s, transform: `translateY(${f.hl.p}px)`, transition: "transform 260ms var(--ease-out), height 260ms var(--ease-out)" }} />}
      {items.map((i) => (
        <button key={i.r} data-k={i.r} onPointerEnter={f.enter} onClick={() => onGo(i.r)}
          className={`relative z-10 flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] font-bold ${route === i.r ? "text-ink" : "text-muted"}`}>
          <span className={route === i.r ? "t-acc" : ""}>{i.icon}</span>{i.label}
          {!!i.badge && <span className="ml-auto pill p-acc">{i.badge}</span>}
        </button>
      ))}
    </div>
  );
}

function BottomNav({ items, route, onGo, onAdd }: { items: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; route: Route; onGo: (r: Route) => void; onAdd: (() => void) | null }) {
  const f = useFollow<HTMLDivElement>(route, "x");
  const left = items.slice(0, 2), right = items.slice(2);
  const Btn = (i: (typeof items)[number]) => (
    <button key={i.r} data-k={i.r} onClick={() => onGo(i.r)} className={`relative z-10 flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-14 text-[10.5px] font-bold ${route === i.r ? "text-white" : "text-muted"}`}>
      <span className="relative">{i.icon}{!!i.badge && <span className="absolute -top-1.5 -right-2.5 text-[10px] min-w-4 h-4 px-1 grid place-items-center rounded-full text-[#2E1533] font-bold" style={{ background: "var(--bad)" }}>{i.badge}</span>}</span>
      {i.label}
    </button>
  );
  const active = items.some((i) => i.r === route);
  return (
    <nav className="md:hidden fixed left-3 right-3 z-40 glass rounded-[22px]" style={{ bottom: "calc(10px + var(--safe-b))" }}>
      <div ref={f.ref} className="relative flex items-center px-1">
        {f.hl && active && <span className="ind" style={{ top: 6, height: 52, left: 0, width: f.hl.s, transform: `translateX(${f.hl.p}px)`, borderRadius: 16 }} />}
        {left.map(Btn)}
        {onAdd && <button aria-label="Quick add" onClick={onAdd} className="press relative z-10 mx-1 w-12 h-12 shrink-0 rounded-full grid place-items-center btn-primary"><Plus size={22} /></button>}
        {right.map(Btn)}
      </div>
    </nav>
  );
}

function Waiting({ line }: { line?: string }) {
  return (
    <div className="min-h-dvh grid place-items-center p-6">
      <div className="card p-6 max-w-sm text-center space-y-3 rise">
        <div className="text-[20px] font-extrabold">Almost there</div>
        <p className="text-[14px] text-ink2">{line ?? "Your login is waiting for an admin to add you to Kairos."}</p>
        <button className="btn btn-ghost" onClick={() => sb().auth.signOut()}>Sign out</button>
      </div>
    </div>
  );
}
