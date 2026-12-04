"use client";
import { useEffect, useRef, useState } from "react";
import { BarChart3, Bell, Eye, EyeOff, Home as HomeIcon, ListChecks, MoreHorizontal, PieChart, Plus, ReceiptText, Settings2, ShoppingBag, SlidersHorizontal, Sliders, Wallet } from "lucide-react";
import { useStore } from "@/lib/store";
import { useKairos } from "@/lib/kairos";
import { loadDemo } from "@/demo/load";
import { callFn, sb } from "@/lib/sb";
import { registerSW } from "@/lib/push";
import { Mark, Sheet, soft, Toast, useFollow, useToast } from "@/ui/kit";
import { Splash } from "./Root";
import Home from "./Home";
import Budget from "./Budget";
import Clarify from "./Clarify";
import Ledger from "./Ledger";
import Settings from "./Settings";
import Configure from "./Configure";
import { SpendView, TrendsPage, OnlinePage } from "./Spend";
import Plan from "./Plan";
import QuickAdd from "./QuickAdd";
import Chat from "./Chat";
import Lock, { useIdleLock } from "./Lock";
import Setup from "./Setup";
import Notifications from "./Notifications";
import { AccountMenu } from "./Account";

export type Route = "home" | "budget" | "spend" | "trends" | "online" | "plan" | "clarify" | "ledger" | "configure" | "settings";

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
    { r: "spend", label: "Spend", icon: <PieChart size={19} /> },
    { r: "trends", label: "Trends", icon: <BarChart3 size={19} />, mod: "trends" },
    { r: "online", label: "Online shopping", icon: <ShoppingBag size={19} />, mod: "online" },
    { r: "plan", label: "Plan", icon: <SlidersHorizontal size={19} />, mod: "plan" },
    { r: "clarify", label: "Clarify", icon: <ListChecks size={19} />, badge: k.clarify.length, mod: "clarify" },
    { r: "ledger", label: "Ledger", icon: <ReceiptText size={19} />, mod: "ledger" },
  ] as { r: Route; label: string; icon: React.ReactNode; badge?: number; mod?: string }[]).filter((n) => !n.mod || k.on(n.mod));
  const bellOn = k.on("notifications");
  const addOn = k.on("quick_add");
  const alertsN = k.alerts.length + k.unread.length;
  const allowed = (r: Route) => r === "home" || r === "settings" || r === "configure" || nav.some((n) => n.r === r);
  const view: Route = allowed(route) ? route : "home";

  return (
    <div className="min-h-dvh">
      {/* desktop: Nidhi-style dark plum masthead with the menu as pills */}
      <header className="masthead hidden md:block sticky top-0 z-30">
        <div className="mx-auto max-w-[1360px] px-7 pt-4 pb-3">
          <div className="flex items-center gap-5">
            <div className="flex items-center gap-3 min-w-0">
              <Mark size={44} />
              <div className="min-w-0">
                <div className="leading-none"><span className="font-extrabold text-[24px] tracking-tight">Kairos</span> <span className="serif text-[22px] opacity-90">time desk</span></div>
                <div className="text-[12.5px] text-muted mt-1 truncate">Money shown as time · <b className="text-ink2">a moment closer to your goal</b></div>
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {addOn && <button className="btn btn-primary h-10" onClick={() => setAdd(true)}><Plus size={17} /> Quick add</button>}
              {bellOn && <button aria-label="Notifications" className="btn btn-ghost h-10" onClick={() => setBell(true)}><Bell size={16} /> {alertsN > 0 ? <span className="pill" style={{ background: "rgba(255,255,255,.16)", color: "#fff" }}>{alertsN}</span> : "Alerts"}</button>}
              <IconBtn label={eye ? "Show amounts" : "Hide amounts"} onClick={() => setEye(!eye)}>{eye ? <EyeOff size={17} /> : <Eye size={17} />}</IconBtn>
              <AccountMenu toast={toast.show} onSettings={() => go("settings")} />
            </div>
          </div>
          <div className="flex justify-center mt-3">
            <MastNav items={[...nav, { r: "configure", label: "Configure", icon: <Sliders size={16} /> }, { r: "settings", label: "Settings", icon: <Settings2 size={16} /> }]} route={view} onGo={go} />
          </div>
        </div>
      </header>

      <div className="min-w-0">
        {/* phone: glass top bar */}
        <header className="md:hidden sticky top-0 z-30 px-3 pt-2">
          <div className="glass flex items-center justify-between px-3 h-14 rounded-[18px]">
            <div className="flex items-center gap-2"><Mark size={30} /><span className="font-extrabold tracking-tight">Kairos</span></div>
            <div className="flex items-center gap-1.5">
              {bellOn && <IconBtn label="Notifications" onClick={() => setBell(true)} dot={alertsN}><Bell size={18} /></IconBtn>}
              <IconBtn label="Hide amounts" onClick={() => setEye(!eye)}>{eye ? <EyeOff size={18} /> : <Eye size={18} />}</IconBtn>
              <AccountMenu compact toast={toast.show} onSettings={() => go("settings")} />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1360px] px-4 md:px-7 pt-4 md:pt-6" style={{ paddingBottom: "calc(116px + var(--safe-b))" }}>
          {view === "home" && <Home onGo={go} toast={toast.show} />}
          {view === "budget" && <Budget onGo={go} toast={toast.show} />}
          {view === "plan" && <Plan toast={toast.show} />}
          {view === "clarify" && <Clarify toast={toast.show} />}
          {view === "ledger" && <Ledger toast={toast.show} />}
          {view === "spend" && <SpendView />}
          {view === "trends" && <TrendsPage />}
          {view === "online" && <OnlinePage />}
          {view === "configure" && <Configure toast={toast.show} />}
          {view === "settings" && <Settings toast={toast.show} />}
        </main>
      </div>

      <BottomNav items={nav.filter((n) => ["home", "budget", "plan", "clarify"].includes(n.r))} more={[...nav.filter((n) => !["home", "budget", "plan", "clarify"].includes(n.r)), { r: "configure" as Route, label: "Configure", icon: <Sliders size={19} /> }, { r: "settings" as Route, label: "Settings", icon: <Settings2 size={19} /> }]} route={view} onGo={go} onAdd={addOn ? () => setAdd(true) : null} />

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
      {!!dot && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 grid place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: "var(--bad)" }}>{dot}</span>}
    </button>
  );
}

/* The menu as one glass pill bar in the masthead; a light glass pill slides under the choice and follows the pointer (Nidhi) */
function MastNav({ items, route, onGo }: { items: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; route: Route; onGo: (r: Route) => void }) {
  const f = useFollow<HTMLDivElement>(route, "x");
  return (
    <div ref={f.ref} onPointerLeave={f.leave} className="relative flex items-center gap-1 p-1.5 rounded-full" style={{ background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.14)" }}>
      {f.hl && <span className="ind-mast absolute rounded-full" style={{ top: 6, bottom: 6, left: 0, width: f.hl.s, transform: `translateX(${f.hl.p}px)`, transition: "transform 300ms var(--ease-out), width 300ms var(--ease-out)" }} />}
      {items.map((i) => (
        <button key={i.r} data-k={i.r} onPointerEnter={f.enter} onClick={() => onGo(i.r)}
          className={`relative z-10 flex items-center gap-2 h-10 px-4 rounded-full text-[14.5px] font-semibold whitespace-nowrap transition-colors ${route === i.r ? "text-white" : "text-[#D9C8D7] hover:text-white"}`}>
          {i.label}
          {!!i.badge && <span className="pill" style={{ background: "#E9C3DD", color: "#3A2340" }}>{i.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/* Phone: Quick add first, then the main screens; More opens the rest. A plum pill follows the finger and sits under the current screen. */
function BottomNav({ items, more, route, onGo, onAdd }: { items: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; more: { r: Route; label: string; icon: React.ReactNode; badge?: number }[]; route: Route; onGo: (r: Route) => void; onAdd: (() => void) | null }) {
  const inMore = more.some((m) => m.r === route);
  const f = useFollow<HTMLDivElement>(inMore ? "more" : route, "x");
  const [open, setOpen] = useState(false);
  const cell = "relative z-10 flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-14 text-[10.5px] font-bold";
  return (
    <>
      <nav className="md:hidden fixed left-3 right-3 z-40 glass rounded-[22px]" style={{ bottom: "calc(10px + var(--safe-b))" }}>
        <div ref={f.ref} onPointerLeave={f.leave} className="relative flex items-center px-1">
          {f.hl && <span className="ind" style={{ top: 6, height: 52, left: 0, width: f.hl.s, transform: `translateX(${f.hl.p}px)`, borderRadius: 16 }} />}
          {onAdd && <button data-k="add" aria-label="Quick add" onPointerEnter={f.enter} onClick={onAdd} className={`${cell} text-ink`}>
            <span className="w-7 h-7 rounded-full grid place-items-center text-white" style={{ background: "var(--plum)" }}><Plus size={16} /></span>Add</button>}
          {items.map((i) => (
            <button key={i.r} data-k={i.r} onPointerEnter={f.enter} onClick={() => onGo(i.r)} className={`${cell} ${route === i.r ? "text-white" : "text-muted"}`}>
              <span className="relative">{i.icon}{!!i.badge && <span className="absolute -top-1.5 -right-2.5 text-[10px] min-w-4 h-4 px-1 grid place-items-center rounded-full text-white font-bold" style={{ background: "var(--bad)" }}>{i.badge}</span>}</span>
              {i.label}
            </button>
          ))}
          <button data-k="more" onPointerEnter={f.enter} onClick={() => setOpen(true)} className={`${cell} ${inMore ? "text-white" : "text-muted"}`}><MoreHorizontal size={19} />More</button>
        </div>
      </nav>
      <Sheet open={open} onClose={() => setOpen(false)} title="More">
        <div className="grid grid-cols-2 gap-2 pb-3">
          {more.map((m) => (
            <button key={m.r} onClick={() => { setOpen(false); onGo(m.r); }} className={`tile text-left flex items-center gap-2.5 ${route === m.r ? "tint-living" : ""}`}>
              <span className="t-acc">{m.icon}</span><span className="font-bold text-[14px]">{m.label}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </>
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
