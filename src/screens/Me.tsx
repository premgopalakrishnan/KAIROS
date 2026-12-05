"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Bell, Database, Download, FileUp, Mail, RefreshCw, RotateCcw, Share, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { useStore, type Mailbox } from "@/lib/store";
import { callFn, sb } from "@/lib/sb";
import { loadDummy, resetKairos } from "@/demo/load";
import { ACCEPT, importRows, readFile } from "@/lib/statement";
import { useInstall } from "@/lib/install";
import { Pills, Section } from "@/ui/kit";
import { ChangePasskey } from "./Lock";
import { disablePush, enablePush, isSubscribed, pushSupported } from "@/lib/push";


const COOLDOWN = 120;

export default function Me({ toast, part = "settings" }: { toast: (m: string) => void; part?: "connections" | "settings" }) {
  const { data, refresh } = useStore();
  const p = data!.profile;
  const off = new Set((data!.modules ?? []).filter((x) => !x.enabled).map((x) => x.key));
  const on = (key: string) => !off.has(key);
  const isAdmin = p.role === "admin";
  const snapHour = Number((p as unknown as { snapshot_hour?: number }).snapshot_hour ?? 22);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canConnect = isAdmin;

  const [pushOn, setPushOn] = useState(false);
  useEffect(() => { isSubscribed().then(setPushOn); }, [p.id]);
  const flipPush = async (v: boolean) => {
    setBusy("push");
    try {
      if (v) { await enablePush(); toast("Phone notifications are on. A test one is on its way."); }
      else { await disablePush(); toast("Phone notifications are off on this device."); }
      setPushOn(v);
    } catch (e) { toast((e as Error).message); }
    setBusy(null);
  };

  const connect = async (provider: "gmail" | "outlook") => {
    const count = data!.mailboxes.filter((x) => x.provider === provider).length;
    if (count >= 3) return toast(`Up to 3 ${provider === "gmail" ? "Gmail" : "Outlook"} mailboxes for now.`);
    setBusy("connect");
    try {
      const r = await callFn<{ url: string }>("mail-connect", { action: "start", provider, return_to: location.origin });
      location.href = r.url;
    } catch (e) { toast((e as Error).message); setBusy(null); }
  };

  // one or several files: statements (PDF, CSV, Excel) or screenshots of single payments, picked or dropped
  const [drag, setDrag] = useState(false);
  const [lastRead, setLastRead] = useState<string | null>(null);
  const upload = async (files: File[]) => {
    if (!files.length || busy === "statement") return;
    setBusy("statement");
    let found = 0, added = 0, matched = 0, cleared = 0; const failed: string[] = [];
    let txns = data!.transactions;
    for (const f of files) {
      try {
        if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} is larger than 10 MB`);
        const rows = await readFile(f);
        const r = await importRows(rows, txns, data!.merchants, data!.categories, f.name, data!.incomes);
        found += r.found; added += r.added; matched += r.matched; cleared += r.cleared ?? 0;
        // later files in the same drop must see the rows this one added, or a screenshot of the same payment would be added twice
        if (r.added) txns = [...txns, ...r.addedRows.map((x, i) => ({ id: `new:${f.name}:${i}`, txn_date: x.date, amount: x.amount, direction: x.direction, needs_sort: false }) as unknown as (typeof txns)[number])];
      } catch (e) { failed.push((e as Error).message); }
    }
    // the statement is proof: every clarification waiting on it is checked again now (the same check runs every morning)
    let settled = 0, asked = 0;
    if (found) { const { data: pr } = await sb().rpc("kairos_match_proofs"); settled = (pr as { settled?: number } | null)?.settled ?? 0; asked = (pr as { asked?: number } | null)?.asked ?? 0; }
    const line = `${files.length > 1 ? `${files.length} files · ` : ""}${found} ${found === 1 ? "payment" : "rows"} read · ${added} added · ${matched} already there${cleared + settled ? ` · ${cleared + settled} settled in Clarify` : ""}${asked ? ` · ${asked} need you to pick the match` : ""}`;
    setLastRead(failed.length ? `${line}. ${failed.join(" ")}` : line);
    toast(failed.length && !found ? failed[0] : line);
    if (found) refresh(["transactions", "wishes", "upcoming", "mailItems"]);
    setBusy(null);
  };

  const update = async (patch: Record<string, unknown>) => { await sb().from("profiles").update(patch).eq("id", p.id); refresh(["profile"]); };
  const updateHh = async (patch: Record<string, unknown>) => { await sb().from("households").update(patch).eq("id", data!.hh.id); refresh(["profile"]); };

  const loaded = !!(data!.hh as unknown as { demo_loaded?: boolean }).demo_loaded;
  const setUp = data!.categories.some((c) => c.user_id && ["fixed", "savings", "planned", "living"].includes(c.bucket)) && (data!.incomes ?? []).length > 0;
  const resetDemo = async () => {
    if (loaded) return;
    if (!confirm(setUp ? "Load dummy data around your settings? Kairos keeps your income streams, budget and goal, and writes six months of sample payments that fit them. It can be loaded once; Start over to load it again." : "Load dummy data? Nothing is set up yet, so Kairos loads a made-up person, Arjun, with six months of history. It can be loaded once; Start over to load it again.")) return;
    setBusy("reset");
    try { const r = await loadDummy(sb(), (s) => toast(s)); await refresh(); toast(r.mode === "fitted" ? `${r.rows} sample payments added around your settings` : "Dummy data loaded: Arjun, six months of history"); } catch (e) { toast((e as Error).message); }
    setBusy(null);
  };
  const startOver = async () => {
    if (!confirm("Start over? Every budget line, income stream, transaction, wish, reminder and Clarify question is deleted, and the next admin to open Kairos goes through setup again. Logins and the connected mailbox stay (it is read afresh on the next scan). Load dummy data becomes available again.")) return;
    setBusy("reset");
    try { await resetKairos(sb()); await refresh(); toast("Kairos is blank again. Setup opens next."); } catch (e) { toast((e as Error).message); }
    setBusy(null);
  };
  const removeSample = async () => {
    if (!confirm("Remove all sample transactions? Real ones from mail and statements stay.")) return;
    await sb().from("transactions").delete().eq("is_demo", true).eq("user_id", data!.hh.id);
    await sb().from("upcoming").delete().like("source_ref", "demo:%").eq("user_id", data!.hh.id);
    // the three sample wishes too (a wish someone bought is kept)
    await sb().from("wishes").delete().in("name", ["Noise-cancelling headphones", "Weekend trip", "New phone"]).is("bought_at", null).eq("user_id", data!.hh.id);
    toast("Sample data removed"); refresh(["transactions", "wishes", "upcoming"]);
  };

  return (
    <div className="space-y-4">
      {part === "connections" && on("mailboxes") && <Section title={<span className="flex items-center gap-1.5"><Mail size={14} /> Mailboxes</span>}>
        {data!.mailboxes.length === 0 && <p className="text-[14px] text-ink2 mb-3">{isAdmin ? "Connect the Kairos mailbox and Kairos rebuilds the spending from bank, card and UPI alerts. Read-only, money mails only. Every login sees the same data." : "No mailbox yet. An admin connects it."}</p>}
        <div className="space-y-3">
          {data!.mailboxes.map((mb) => <MailboxRow key={mb.id} mb={mb} lastManual={p.last_manual_scan_at} interval={p.scan_interval_minutes} toast={toast} />)}
        </div>
        {canConnect && (
          <div className="flex flex-wrap gap-2 mt-4">
            <button className="btn btn-ghost" disabled={busy === "connect"} onClick={() => connect("gmail")}>+ Gmail</button>
            <button className="btn btn-ghost" disabled={busy === "connect"} onClick={() => connect("outlook")}>+ Outlook</button>
          </div>
        )}
        {canConnect && <p className="text-[12px] text-muted mt-2">On Google&apos;s screen, <b className="text-ink2">tick the box</b> beside &ldquo;Read your email messages and settings&rdquo; before you press Continue. Without it Kairos can&apos;t see the inbox. Once a mailbox is connected, its <b className="text-ink2">Scan now</b> button and the next scheduled scan show here.</p>}
        {isAdmin && <div className="mt-4">
          <div className="label mb-2">Scheduled scan</div>
          <Pills size="sm" value={String(p.scan_interval_minutes)} onChange={(v) => updateHh({ scan_interval_minutes: Number(v) })}
            options={[{ value: "60", label: "Hourly" }, { value: "360", label: "Every 6 h" }, { value: "720", label: "Twice a day" }, { value: "1440", label: "Daily" }]} />
        </div>}
      </Section>}

      {part === "connections" && on("statement") && <Section title={<span className="flex items-center gap-1.5"><FileUp size={14} /> Bank statement</span>}>
        <p className="text-[14px] text-ink2 mb-3">Missing alerts? Add a bank statement (PDF, CSV or Excel) or a screenshot of a payment (PNG or JPG). Kairos adds what&apos;s missing, skips duplicates (same amount, within 2 days) and clears matching items from Clarify.</p>
        <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; upload(fs); }} />
        <div role="button" tabIndex={0} aria-label="Drop a statement or payment screenshot here, or press to choose files"
          className={`drop ${drag ? "drop-on" : ""} ${busy === "statement" ? "drop-busy" : ""}`}
          onClick={() => busy !== "statement" && fileRef.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileRef.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (!drag) setDrag(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
          onDrop={(e) => { e.preventDefault(); setDrag(false); upload(Array.from(e.dataTransfer.files ?? [])); }}>
          <FileUp size={22} className="t-acc" />
          <div className="font-bold text-[14.5px] mt-1.5">{busy === "statement" ? "Kairos is reading it…" : drag ? "Drop it here" : "Drop files here, or tap to choose"}</div>
          <div className="text-[12px] text-muted mt-0.5">Statements: PDF, CSV, Excel · Payment screenshots: PNG, JPG · several at once is fine · up to 10 MB each</div>
        </div>
        {lastRead && <p className="text-[12.5px] text-ink2 mt-2">Last upload: {lastRead}</p>}
      </Section>}

      {part === "settings" && <>
      <InstallCard toast={toast} />
      {on("push") && (
        <Section title={<span className="flex items-center gap-1.5"><Bell size={14} /> Notifications</span>}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[14px]">Send them to this device as well</span>
            <Toggle label="Notifications on this device" on={pushOn} onChange={(v) => busy !== "push" && flipPush(v)} />
          </div>
          <p className="text-[12px] text-muted mt-1">{pushSupported() ? "Works in desktop browsers and on Android. On iPhone, add Kairos to the Home Screen first and open it from there." : "This browser can't show them. On iPhone: Share → Add to Home Screen, open Kairos from there, then turn this on."} Everything is also kept under the bell at the top, with its time.</p>
          <div className="mt-4"><div className="label mb-2">Daily snapshot arrives at</div>
            <Pills size="sm" value={String(snapHour)} onChange={(v) => isAdmin ? updateHh({ snapshot_hour: Number(v) }) : toast("An admin sets this for the household")} options={[19, 20, 21, 22, 23].map((h) => ({ value: String(h), label: `${h - 12} PM` }))} />
          </div>
          <div className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2 text-[13px]">
            {[
              [`Daily snapshot · ${snapHour - 12}:00 PM`, "What you spent today, the month so far against Daily living, and anything over."],
              ["Bill due · 9:00 AM, three days ahead", "A fixed commitment or saving with a due day that hasn't gone out yet."],
              ["Expected income missing · 9:00 AM", "A stream that should have arrived by its day and hasn't."],
              ["Income arrived · when the mail scan sees it", "Salary or any stream landing, with this month's budget beside it."],
            ].map(([t, d]) => <div key={t} className="card-soft p-3"><div className="font-bold text-ink">{t}</div><div className="text-[12px] text-muted mt-0.5">{d}</div></div>)}
          </div>
        </Section>
      )}

      <Section title={<span className="flex items-center gap-1.5"><ShieldCheck size={14} /> Security</span>}>
        <div className="label mb-2">Lock after</div>
        <Pills size="sm" value={String(p.idle_lock_minutes)} onChange={(v) => update({ idle_lock_minutes: Number(v) })} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} min` }))} />
        <ChangePasskey toast={toast} />
        <p className="text-[12px] text-muted mt-2">Kairos locks when you leave it idle or open it fresh, and opens again with your 6-digit passkey. Forgot it? An admin can reset it.</p>
      </Section>

      {isAdmin && (
        <Section title="Sample data and reset">
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" disabled={busy === "reset" || loaded} onClick={resetDemo} title={loaded ? "Already loaded. Start over to load it again." : undefined}><Database size={16} /> {busy === "reset" ? "Loading…" : loaded ? "Dummy data loaded" : setUp ? "Load dummy data around my settings" : "Load dummy data"}</button>
            <button className="btn btn-ghost" onClick={removeSample}><Trash2 size={16} /> Remove sample transactions</button>
            <button className="btn btn-ghost t-bad" disabled={busy === "reset"} onClick={startOver}><RotateCcw size={16} /> Start over (run setup again)</button>
          </div>
          <p className="text-[12px] text-muted mt-2"><b>Load dummy data</b> works once after each reset. If you&apos;ve already set up income and a budget, it keeps them and writes six months of sample payments that fit them: salary on your payday, EMIs and SIPs on their days, daily living around your targets at real Indian shops, a wish list sized to your income, a few things to Clarify and the reminders that history would raise. With nothing set up, it loads a made-up person, Arjun, instead. <b>Start over</b> wipes everything (money, wishes, reminders, Clarify) and runs setup again; after that you can load dummy data again. Sample rows are tagged, so they can also be removed in one go.</p>
        </Section>
      )}
      </>}
    </div>
  );
}

function MailboxRow({ mb, lastManual, interval, toast }: { mb: Mailbox; lastManual: string | null; interval: number; toast: (m: string) => void }) {
  const { refresh, data } = useStore();
  const [now, setNow] = useState(() => Date.now());
  const [scanning, setScanning] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const since = lastManual ? (now - new Date(lastManual).getTime()) / 1000 : COOLDOWN;
  const remaining = Math.max(0, Math.ceil(COOLDOWN - since));
  const last = data!.scans.find((s) => s.mailbox_id === mb.id);
  const next = mb.last_scan_at ? new Date(new Date(mb.last_scan_at).getTime() + interval * 60000) : null;
  // a live check when the page opens (no mail is read, no AI used): can Kairos still get in, and can it read?
  const [check, setCheck] = useState<{ ok: boolean; stage?: string; error?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const test = useCallback(async (say = false) => {
    setTesting(true);
    try { const r = await callFn<{ ok: boolean; stage?: string; error?: string }>("mail-scan", { mailbox_id: mb.id, test: true }); setCheck(r); if (say) toast(r.ok ? "Connected, and Kairos can read the mailbox." : r.error ?? "Not working"); }
    catch (e) { setCheck({ ok: false, stage: "connect", error: (e as Error).message }); }
    setTesting(false);
  }, [mb.id, toast]);
  useEffect(() => { const t = setTimeout(() => test(), 0); return () => clearTimeout(t); }, [test]);
  const state: "ok" | "warn" | "off" | "wait" = check ? (check.ok ? (last?.error ? "warn" : "ok") : check.stage === "read" ? "warn" : "off") : mb.status !== "active" ? "off" : "wait";
  const STATE = { ok: ["#2E9A68", "Connected · reading every folder"], warn: ["#D99A1E", check?.ok ? `Connected · last scan failed: ${last?.error ?? ""}` : check?.error ?? "Connected, but can't read"], off: ["#D0543F", check?.error ?? "Not connected · access expired"], wait: ["#BDB3BC", "Checking the connection…"] } as const;

  const scan = async () => {
    setScanning(true);
    try {
      const r = await callFn<{ found: number; fresh?: number; added: number; skipped: number; money?: number; not_bank?: number; wait?: number }>("mail-scan", { mailbox_id: mb.id, trigger: "manual" });
      if (r.wait) toast(`Next manual scan in ${r.wait}s`);
      else { const fresh = r.fresh ?? r.found; toast(fresh ? `${fresh} new email${fresh === 1 ? "" : "s"} read · ${r.added} transaction${r.added === 1 ? "" : "s"} added${fresh - r.added > 0 ? ` · ${fresh - r.added} not counted or linked (see Clarify)` : ""}` : `Nothing new in the mailbox (${r.found} recent emails already read)`); }
      await refresh(["transactions", "mailboxes", "scans", "profile", "merchants", "mailItems"]);
    } catch (e) { toast((e as Error).message); }
    setScanning(false);
  };
  const remove = async () => {
    if (!confirm(`Disconnect ${mb.email}? Transactions already found stay.`)) return;
    await sb().from("mailbox_connections").delete().eq("id", mb.id); refresh(["mailboxes"]);
  };

  return (
    <div className="card-soft p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-[14px] truncate flex items-center gap-2"><span className="relative inline-flex w-2.5 h-2.5 shrink-0" aria-hidden>{state === "ok" && <span className="absolute inset-0 rounded-full animate-ping opacity-40" style={{ background: STATE.ok[0] }} />}<span className="relative w-2.5 h-2.5 rounded-full" style={{ background: STATE[state][0] }} /></span>{mb.email}</div>
          <div className="text-[12.5px] font-semibold mt-0.5" style={{ color: STATE[state][0] }}>{STATE[state][1]}</div>
          <div className="text-[12px] text-muted">{mb.provider === "gmail" ? "Gmail" : "Outlook"} · inbox, sent, spam and bin · last {mb.scan_window_months} months{mb.last_scan_at ? ` · scanned ${new Date(mb.last_scan_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}</div>
          {last && <div className="text-[12px] text-ink2">Last run: {last.found} found · {last.added} added{last.error ? ` · ${last.error}` : ""}</div>}
          {next && <div className="text-[12px] text-muted">Next scheduled: {next.toLocaleString("en-IN", { timeStyle: "short", dateStyle: next.toDateString() === new Date().toDateString() ? undefined : "medium" })}</div>}
        </div>
        <div className="flex gap-2 shrink-0">
          <button className="btn btn-ghost h-10" disabled={testing} onClick={() => test(true)}>{testing ? "Testing…" : "Test"}</button>
          <button className="btn btn-primary h-10" disabled={scanning || remaining > 0} onClick={scan}>
            <motion.span animate={{ rotate: scanning ? 360 : 0 }} transition={scanning ? { repeat: Infinity, duration: 0.9, ease: "linear" } : {}}><RefreshCw size={15} /></motion.span>
            {scanning ? "Scanning" : remaining > 0 ? `${remaining}s` : "Scan now"}
          </button>
          {data!.profile.role === "admin" && <button className="btn btn-ghost h-10 w-10 p-0" aria-label="Disconnect" onClick={remove}><Trash2 size={15} /></button>}
        </div>
      </div>
      {/* cooldown: a thin bar that empties as the timer runs */}
      <div className="h-1 rounded-full bg-line mt-3 overflow-hidden">
        <div className="h-full rounded-full" style={{ background: "linear-gradient(90deg,#FBD873,#D99A1E)", width: `${(remaining / COOLDOWN) * 100}%`, transition: "width 1s linear" }} />
      </div>
      {state === "off" && <p className="text-[12px] t-bad mt-2">Kairos can&apos;t get into this mailbox. Remove it and connect again.</p>}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 ${on ? "bg-accent" : "bg-line"}`}>
      <span className="block w-6 h-6 rounded-full bg-white shadow" style={{ transform: `translateX(${on ? 20 : 0}px)`, transition: "transform 200ms var(--ease-out)" }} />
    </button>
  );
}

/* Install Kairos on this device: the browser's own prompt where there is one, the Share steps on iPhone */
function InstallCard({ toast }: { toast: (m: string) => void }) {
  const { state, install } = useInstall();
  return (
    <Section title={<span className="flex items-center gap-1.5"><Smartphone size={14} /> Kairos as an app</span>}>
      {state === "installed" ? <p className="text-[14px] text-ink2">Kairos is installed on this device. It opens from its own icon, full screen, and keeps you signed in.</p>
      : state === "ready" ? <>
        <p className="text-[14px] text-ink2 mb-3">Put Kairos on your home screen or desktop. It opens in its own window, full screen, like any other app, and phone notifications work from there.</p>
        <button className="btn btn-primary" onClick={async () => { if (await install()) toast("Kairos is installed. Open it from its icon."); }}><Download size={15} /> Install Kairos</button>
      </> : state === "ios" ? <>
        <p className="text-[14px] text-ink2">On iPhone or iPad, Safari installs it:</p>
        <ol className="mt-2 space-y-1.5 text-[14px] list-decimal pl-5">
          <li>Open Kairos in <b>Safari</b> (not Chrome or Gmail&apos;s browser).</li>
          <li>Tap the <b>Share</b> button <Share size={13} className="inline -mt-0.5" /> at the bottom of the screen.</li>
          <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        </ol>
        <p className="text-[12px] text-muted mt-2">Open Kairos from the new icon. Phone notifications on iPhone only work from there.</p>
      </> : <p className="text-[14px] text-ink2">Open Kairos in Chrome or Edge, on a phone or a computer, and an <b>Install</b> button appears here. You can also use the browser menu: <b>Install Kairos</b> or <b>Add to Home screen</b>.</p>}
    </Section>
  );
}
