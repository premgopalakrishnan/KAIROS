"use client";
import { useGuideName } from "@/lib/guide";
import { useEffect, useRef, useState } from "react";
import { useScreenTime } from "@/lib/screenTime";
import { Bell, Eye, EyeOff, Home as HomeIcon, ListChecks, PieChart, Plus, ReceiptText, Settings2, SlidersHorizontal, Sparkles, Wallet } from "lucide-react";
import { useStore } from "@/lib/store";
import { useKairos } from "@/lib/kairos";
import { loadDummy } from "@/demo/load";
import { callFn, sb } from "@/lib/sb";
import { registerSW } from "@/lib/push";
import { Mark, Pills, Sheet, soft, Toast, useFollow, useToast } from "@/ui/kit";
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
import Lock, { useLockGate } from "./Lock";
import { useIsPhone } from "@/lib/phone";
import Setup from "./Setup";
import Notifications from "./Notifications";
import { AccountMenu } from "./Account";

export type Route = "home" | "budget" | "spend" | "trends" | "online" | "plan" | "next" | "whatif" | "wish" | "chat" | "clarify" | "ledger" | "configure" | "settings";

/* the menu: seven places; three of them hold a small centred sub-menu */
type Group = "home" | "budget" | "spend" | "plan" | "whatif" | "clarify" | "ledger" | "setup";
const SUBS: Partial<Record<Group, { r: Route; label: string }[]>> = {
  spend: [{ r: "spend", label: "Expenses" }, { r: "trends", label: "Trends" }, { r: "online", label: "Online shopping" }],
  plan: [{ r: "plan", label: "This month" }, { r: "next", label: "Next month" }],
  setup: [{ r: "configure", label: "Configure" }, { r: "settings", label: "Settings" }],
};
// What if is its own menu. On a wide screen it is one page; on a phone its three parts each get a tab
const WHATIF_PHONE: { r: Route; label: string }[] = [{ r: "whatif", label: "What if" }, { r: "wish", label: "Wish list" }, { r: "chat", label: "Talk to Kairos" }];
// phone bottom bar: these five, the rest under ⋮ (Quick add lives in the top bar)
const groupOf = (r: Route): Group => (["spend", "trends", "online"].includes(r) ? "spend" : ["plan", "next"].includes(r) ? "plan" : ["whatif", "wish", "chat"].includes(r) ? "whatif" : ["configure", "settings"].includes(r) ? "setup" : (r as Group));

export default function Shell() {
  const { data, loading, error, refresh, eye, setEye } = useStore();
  const k = useKairos();
  const guide = useGuideName();
  const [route, setRoute] = useState<Route>("home");
  const [add, setAdd] = useState(false);
  const [bell, setBell] = useState(false);
  const [skipSetup, setSkipSetup] = useState(false);
  const [seeding, setSeeding] = useState<string | null>(null);
  const [mailErr, setMailErr] = useState<string | null>(null);
  const toast = useToast();
  const phone = useIsPhone();
  const lock = useLockGate(data?.profile.idle_lock_minutes ?? 2, data?.profile.id);
  // screen time for the admin report: counts only while unlocked, visible and in use
  useScreenTime(!phone && (route === "wish" || route === "chat") ? "whatif" : route, lock.mode === "open" && !!data && !seeding, phone ? "phone" : "desktop");

  // his name is fixed: an older saved name (set before it was locked) is put back to Kairos once, by an admin's session
  useEffect(() => {
    const hh = data?.hh as unknown as { id: string; kairos_persona?: Record<string, unknown> } | undefined;
    const nm = hh?.kairos_persona?.name;
    if (!hh || data?.profile.role !== "admin" || !nm || nm === "Kairos") return;
    sb().from("households").update({ kairos_persona: { ...hh.kairos_persona, name: "Kairos" } }).eq("id", hh.id).then(() => {});
  }, [data?.hh, data?.profile.role]);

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
    if (err) { setRoute("configure"); setMailErr(err); return; }
    setRoute("configure");
    toast.show("Mailbox connected. Rebuilding your last months from the inbox…");
    callFn<{ found: number; added: number }>("mail-scan", { mailbox_id: id, trigger: "manual" })
      .then((r) => { toast.show(`Inbox rebuilt · ${r.found} money mails · ${r.added} transactions`); refresh(); })
      .catch((e) => toast.show(e.message));
  }, [data, refresh, toast]);

  const lastIn = useRef<Partial<Record<Group, Route>>>({});
  const go = (r: Route) => soft(() => { lastIn.current[groupOf(r)] = r; setRoute(r); setBell(false); window.scrollTo({ top: 0 }); });
  useEffect(() => { const h = () => go(window.matchMedia("(max-width: 767px)").matches ? "chat" : "whatif"); window.addEventListener("kairos:ask", h); return () => window.removeEventListener("kairos:ask", h); }); // eslint-disable-line react-hooks/exhaustive-deps

  if (error === "PENDING") return <Waiting />;
  if (error) return <Splash line={`Couldn't load: ${error}`} />;
  if (loading || !data || !k) return <Splash />;
  if (seeding) return <Splash line={seeding + "…"} />;
  if (!data.hh.onboarded && !skipSetup) {
    if (data.profile.role !== "admin") return <Waiting line="Kairos isn't set up yet. An admin finishes the first setup, then you're in." />;
    const sample = async () => {
      if (!confirm("Load the sample persona (Arjun, six months of history)? You can replace it later.")) return;
      setSeeding("Loading sample data");
      try { await loadDummy(sb(), setSeeding); await refresh(); } catch (e) { toast.show((e as Error).message); }
      setSeeding(null);
    };
    return <Setup onDone={() => refresh()} onSample={sample} onSkip={() => { setSkipSetup(true); setRoute("configure"); }} />;
  }

  const nav = ([
    { g: "home", r: "home", label: "Home", icon: <HomeIcon size={19} /> },
    { g: "budget", r: "budget", label: "Budget", icon: <Wallet size={19} />, mod: "budget" },
    { g: "spend", r: "spend", label: "Expenses", icon: <PieChart size={19} /> },
    { g: "plan", r: "plan", label: "Plan", icon: <SlidersHorizontal size={19} />, mod: "plan" },
    { g: "whatif", r: "whatif", label: "What if", icon: <Sparkles size={19} />, mod: "plan" },
    { g: "clarify", r: "clarify", label: "Clarify", icon: <ListChecks size={19} />, badge: k.clarify.length + k.dupes.length + (data.mailItems ?? []).filter((m) => m.verdict === "ask").length, mod: "clarify" },
    { g: "ledger", r: "ledger", label: "Ledger", icon: <ReceiptText size={19} />, mod: "ledger" },
    { g: "setup", r: "configure", label: "Settings", icon: <Settings2 size={19} /> },
  ] as { g: Group; r: Route; label: string; icon: React.ReactNode; badge?: number; mod?: string }[]).filter((n) => !n.mod || k.on(n.mod));
  const subs = (g: Group) => (g === "whatif" ? (phone ? WHATIF_PHONE : []) : SUBS[g] ?? []).map((x) => (x.r === "chat" ? { ...x, label: `Talk to ${guide}` } : x)).filter((x) => (x.r !== "trends" || k.on("trends")) && (x.r !== "online" || k.on("online")) && (x.r !== "wish" || k.on("wishlist")));
  const bellOn = k.on("notifications");
  const addOn = k.on("quick_add");
  const alertsN = k.alerts.length + k.unread.length;
  const allowed = (r: Route) => nav.some((n) => n.g === groupOf(r));
  // the phone-only tabs open the shared What if screen on a wider screen
  const view: Route = !allowed(route) ? "home" : !phone && (route === "wish" || route === "chat") ? "whatif" : route;
  const group = groupOf(view);

  // while locked (or still checking) the app underneath is not painted at all: nothing can show through the lock,
  // not even for a frame in a screen share, and it appears only as the lock starts to fade away
  const hidden = lock.mode !== "open" && !lock.reveal;
  return (
    <div className="min-h-dvh" style={hidden ? { visibility: "hidden" } : undefined} aria-hidden={hidden || undefined}>
      {/* desktop: Nidhi-style dark plum masthead with the menu as pills */}
      <header className="masthead hidden md:block sticky top-0 z-30">
        <div className="mx-auto max-w-[1360px] px-5 py-2.5 flex flex-wrap min-[1100px]:flex-nowrap items-center gap-x-3 gap-y-2">
          <button onClick={() => go("home")} aria-label="Kairos home" className="press flex items-center gap-2.5 min-w-0 shrink-0 text-left">
            <Mark size={34} />
            <div className="min-w-0 leading-none">
              <div><span className="font-extrabold text-[20px] tracking-tight">Kairos</span> <span className="serif text-[18px] opacity-90">time desk</span></div>
              <div className="text-[11px] font-semibold tracking-[.04em] mt-1 opacity-70">Money is time</div>
            </div>
          </button>
          <div className="order-3 min-[1100px]:order-2 w-full min-[1100px]:w-auto min-[1100px]:flex-1 flex justify-center min-w-0">
            <MastNav items={nav} group={group} onGo={(g, r) => go(lastIn.current[g] ?? r)} />
          </div>
          <div className="order-2 min-[1100px]:order-3 ml-auto flex items-center gap-1.5 shrink-0">
            {addOn && <button className="mast-add" onClick={() => setAdd(true)}><Plus size={15} strokeWidth={2.5} /> Add</button>}
            {bellOn && <IconBtn label="Notifications" onClick={() => setBell(true)} dot={alertsN}><Bell size={16} /></IconBtn>}
            <IconBtn label={eye ? "Show amounts" : "Hide amounts"} onClick={() => setEye(!eye)}>{eye ? <EyeOff size={16} /> : <Eye size={16} />}</IconBtn>
            <AccountMenu toast={toast.show} onSettings={() => go("settings")} />
          </div>
        </div>
      </header>

      <div className="min-w-0">
        {/* phone: glass top bar */}
        <header className="md:hidden sticky top-0 z-30 px-3" style={{ paddingTop: "calc(8px + env(safe-area-inset-top, 0px))" }}>
          <div className="glass flex items-center justify-between px-3 h-14 rounded-[18px]">
            <button onClick={() => go("home")} aria-label="Kairos home" className="flex items-center gap-2 text-left"><Mark size={30} /><span className="leading-none"><span className="block"><span className="font-extrabold tracking-tight">Kairos</span> <span className="serif text-[15px] opacity-90">time desk</span></span><span className="block text-[10px] font-semibold text-muted mt-0.5">Money is time</span></span></button>
            <div className="flex items-center gap-1.5">
              {addOn && <button aria-label="Quick add" onClick={() => setAdd(true)} className="phone-add"><Plus size={18} strokeWidth={2.6} /></button>}
              {bellOn && <IconBtn label="Notifications" onClick={() => setBell(true)} dot={alertsN}><Bell size={18} /></IconBtn>}
              <IconBtn label="Hide amounts" onClick={() => setEye(!eye)}>{eye ? <EyeOff size={18} /> : <Eye size={18} />}</IconBtn>
              <AccountMenu compact toast={toast.show} onSettings={() => go("settings")} />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1360px] px-4 md:px-7 pt-4 md:pt-6" style={{ paddingBottom: "calc(116px + var(--safe-b))" }}>
          {subs(group).length > 1 && (
            <div className="flex justify-center mb-4 md:mb-5">
              <Pills size="sm" value={view} onChange={(r) => go(r as Route)} options={subs(group).map((x) => ({ value: x.r, label: x.label }))} />
            </div>
          )}
          {view === "home" && <Home onGo={go} toast={toast.show} />}
          {view === "budget" && <Budget onGo={go} toast={toast.show} />}
          {(view === "plan" || view === "next" || view === "whatif" || view === "wish" || view === "chat") && <Plan tab={view === "plan" ? "upcoming" : view} toast={toast.show} onGo={go} />}
          {view === "clarify" && <Clarify toast={toast.show} />}
          {view === "ledger" && <Ledger toast={toast.show} />}
          {view === "spend" && <SpendView />}
          {view === "trends" && <TrendsPage />}
          {view === "online" && <OnlinePage />}
          {view === "configure" && <Configure toast={toast.show} />}
          {view === "settings" && <Settings toast={toast.show} />}
        </main>
      </div>

      <BottomNav items={nav} group={group} onGo={(g, r) => go(lastIn.current[g] ?? r)} />

      <QuickAdd open={add} onClose={() => setAdd(false)} toast={toast.show} />
      <Notifications open={bell} onClose={() => setBell(false)} onGo={go} />
      <Sheet open={!!mailErr} onClose={() => setMailErr(null)} title="The mailbox was not connected">
        <div className="space-y-3 pb-3 text-[14px] text-ink2">
          <p className="font-semibold text-ink">{mailErr}</p>
          {/permission to read|tick/i.test(mailErr ?? "") && <ol className="list-decimal pl-5 space-y-1">
            <li>Open <b>Settings › Configure › Mailboxes</b> and press <b>+ Gmail</b> again.</li>
            <li>Choose the mailbox. On Google&apos;s screen titled &ldquo;Kairos wants access&rdquo;, <b>tick the box</b> beside &ldquo;Read your email messages and settings&rdquo;. It is not ticked for you.</li>
            <li>Press <b>Continue</b>. Kairos comes back here and reads the inbox straight away.</li>
          </ol>}
          <button className="btn btn-primary w-full" onClick={() => setMailErr(null)}>Got it</button>
        </div>
      </Sheet>
      <Toast msg={toast.msg} />
      {lock.mode !== "open" && (lock.mode === "checking" ? <div className="scene-dark fixed inset-0 z-[80]" style={{ visibility: "visible" }} /> : <Lock mode={lock.mode} onOpen={lock.open} onReveal={lock.startReveal} onChange={lock.setMode} />)}
    </div>
  );
}

function IconBtn({ label, onClick, children, dot }: { label: string; onClick: () => void; children: React.ReactNode; dot?: number }) {
  return (
    <button aria-label={label} onClick={onClick} className="press icon-btn relative w-9 h-9 grid place-items-center rounded-full">
      {children}
      {!!dot && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 grid place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: "var(--bad)" }}>{dot}</span>}
    </button>
  );
}

type NavItem = { g: Group; r: Route; label: string; icon: React.ReactNode; badge?: number };

/* The menu as one glass pill bar in the masthead (Nidhi): the solid pill stays on the open place and slides only when you click; a faint pill follows the pointer */
function MastNav({ items, group, onGo }: { items: NavItem[]; group: Group; onGo: (g: Group, r: Route) => void }) {
  const f = useFollow<HTMLDivElement>(group, "x");
  return (
    <div ref={f.ref} onPointerLeave={f.leave} className="relative flex items-center gap-0.5 p-1 rounded-full max-w-full overflow-x-auto no-scrollbar" style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.12)" }}>
      {f.hov && <span className="ind-hover-mast" style={{ top: 4, bottom: 4, left: 0, width: f.hov.s, transform: `translateX(${f.hov.p}px)` }} />}
      {f.hl && <span className="ind-mast absolute rounded-full" style={{ top: 4, bottom: 4, left: 0, width: f.hl.s, transform: `translateX(${f.hl.p}px)` }} />}
      {items.map((i) => (
        <button key={i.g} data-k={i.g} onPointerEnter={f.enter} onClick={() => onGo(i.g, i.r)}
          className={`relative z-10 flex items-center gap-1.5 h-8 px-2.5 min-[1300px]:px-3.5 rounded-full text-[13px] min-[1300px]:text-[13.5px] font-semibold whitespace-nowrap transition-colors ${group === i.g ? "text-white" : "text-[#D9C8D7] hover:text-white"}`}>
          {i.label}
          {!!i.badge && <span className="min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full text-[10.5px] font-bold" style={{ background: "#E9C3DD", color: "#3A2340" }}>{i.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/* Phone: Home, Budget, Expenses, Plan, Clarify, and a slim ⋮ for the rest; Quick add is in the top bar */
function BottomNav({ items, group, onGo }: { items: NavItem[]; group: Group; onGo: (g: Group, r: Route) => void }) {
  // phone menu, same items and order as the desktop bar: Home stays pinned on the left, the rest scroll sideways
  const home = items[0], rest = items.slice(1);
  const f = useFollow<HTMLDivElement>(group, "x");
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // bring the open section into view without moving the page
    const sc = scroller.current, el = sc?.querySelector<HTMLElement>(`[data-k="${CSS.escape(group)}"]`);
    if (!sc || !el) return;
    const l = el.offsetLeft, r = l + el.offsetWidth;
    if (l < sc.scrollLeft + 8 || r > sc.scrollLeft + sc.clientWidth - 8) sc.scrollTo({ left: Math.max(0, l - (sc.clientWidth - el.offsetWidth) / 2), behavior: "smooth" });
  }, [group]);
  const cell = "relative z-10 shrink-0 flex flex-col items-center justify-center gap-0.5 h-14 text-[10.5px] font-bold";
  const Inner = (i: NavItem) => (
    <>
      <span className="relative">{i.icon}{!!i.badge && <span className="absolute -top-1.5 -right-2.5 text-[10px] min-w-4 h-4 px-1 grid place-items-center rounded-full text-white font-bold" style={{ background: "var(--bad)" }}>{i.badge}</span>}</span>
      <span className="whitespace-nowrap">{i.label}</span>
    </>
  );
  return (
    <nav className="md:hidden fixed left-3 right-3 z-40 glass rounded-[22px] flex items-center" style={{ bottom: "calc(10px + var(--safe-b))" }}>
      <div className="relative shrink-0 pl-1 pr-1">
        {group === home.g && <span className="ind" style={{ top: 6, height: 52, left: 4, width: 64, borderRadius: 16 }} />}
        <button onClick={() => onGo(home.g, home.r)} className={`${cell} w-16 ${group === home.g ? "nav-on" : "text-muted"}`}>{Inner(home)}</button>
      </div>
      <span aria-hidden className="w-px h-8 shrink-0" style={{ background: "var(--line)" }} />
      <div ref={scroller} className="flex-1 min-w-0 overflow-x-auto no-scrollbar overscroll-x-contain" style={{ WebkitMaskImage: "linear-gradient(90deg, #000 88%, transparent)", maskImage: "linear-gradient(90deg, #000 88%, transparent)" }}>
        <div ref={f.ref} className="relative flex items-center px-1 w-max">
          {f.hl && rest.some((i) => i.g === group) && <span className="ind" style={{ top: 6, height: 52, left: 0, width: f.hl.s, transform: `translateX(${f.hl.p}px)`, borderRadius: 16 }} />}
          {rest.map((i) => <button key={i.g} data-k={i.g} onClick={() => onGo(i.g, i.r)} className={`${cell} w-[68px] ${group === i.g ? "nav-on" : "text-muted"}`}>{Inner(i)}</button>)}
          <span aria-hidden className="w-4 shrink-0" />
        </div>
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
