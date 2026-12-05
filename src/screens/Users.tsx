"use client";
import { useCallback, useEffect, useState } from "react";
import { KeyRound, LockKeyhole, Plus, Trash2, Users as UsersIcon } from "lucide-react";
import { callFn, sb } from "@/lib/sb";
import { Pills, Sheet } from "@/ui/kit";

type U = { id: string; email: string; contact_email: string | null; name: string | null; username?: string | null; avatar_url?: string | null; role: "admin" | "user" | "pending"; last_sign_in_at: string | null; me: boolean };
const ROLE_LABEL = { admin: "Admin", user: "User", pending: "Waiting" } as const;

/** Admin only: every login into the one Kairos. Logins share the same data; the role decides what they can change. */
export default function Users({ toast }: { toast: (m: string) => void }) {
  const [list, setList] = useState<U[] | null>(null);
  const [adding, setAdding] = useState(false);
  const blank = { kind: "email" as "email" | "username", name: "", username: "", email: "", password: "", role: "user" };
  const [avail, setAvail] = useState<{ u: string; ok: boolean; why: string } | null>(null);
  const [pins, setPins] = useState<Record<string, { has_pin: boolean; must_change: boolean }>>({});
  const [resetFor, setResetFor] = useState<U | null>(null);
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setList((await callFn<{ users: U[] }>("users", { action: "list" })).users); } catch (e) { toast((e as Error).message); }
    const { data: ps } = await sb().rpc("kairos_pin_admin_list");
    setPins(Object.fromEntries(((ps ?? []) as { user_id: string; has_pin: boolean; must_change: boolean }[]).map((r) => [r.user_id, r])));
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const run = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try { await callFn("users", body); toast(ok); await load(); return true; } catch (e) { toast((e as Error).message); return false; } finally { setBusy(false); }
  };
  // a username is checked as you type (after a short pause), so you know before you press Create
  useEffect(() => {
    if (f.kind !== "username" || f.username.length < 3) return;
    const u = f.username;
    const t = setTimeout(() => { callFn<{ ok: boolean; why: string }>("users", { action: "check", username: u }).then((r) => setAvail({ u, ...r })).catch(() => {}); }, 350);
    return () => clearTimeout(t);
  }, [f.kind, f.username]);
  const free = f.kind === "username" && avail?.u === f.username ? avail : null;
  const create = async () => {
    setBusy(true);
    try {
      const r = await callFn<{ id: string; sent?: boolean }>("users", { action: "create", kind: f.kind, name: f.name, role: f.role, email: f.email, username: f.username, password: f.password, redirect: window.location.origin });
      toast(f.kind === "email"
        ? r.sent ? `Sign-in link sent to ${f.email}. They choose a password, then a passkey.` : `Login made for ${f.email}, but the link couldn't be mailed just now. They can tap "Email link" on the sign-in page.`
        : `${f.username} can sign in now with the temporary password. On first sign-in they choose their own password, then their passkey.`);
      void r; setF(blank); setAvail(null); setAdding(false); await load();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const [pwFor, setPwFor] = useState<U | null>(null);
  const [newPw, setNewPw] = useState("");
  const resetPw = (u: U) => { setNewPw(""); setPwFor(u); };
  const savePw = () => { if (pwFor && newPw.length >= 8) { run({ action: "password", id: pwFor.id, password: newPw }, "Temporary password set. They choose their own at next sign-in"); setPwFor(null); setNewPw(""); } };
  const remove = (u: U) => {
    if (confirm(`Remove the login ${u.email}? Kairos data stays; only this login goes.`)) run({ action: "remove", id: u.id }, "Login removed");
  };

  return (
    <section className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-extrabold flex items-center gap-1.5"><UsersIcon size={15} /> Logins</h2>
          <p className="text-[12.5px] text-muted">Everyone signs into the same Kairos and sees the same money. <b>Admins</b> can also manage logins, switch modules and connect the mailbox. <b>Users</b> use the app. Add someone by email (they get a sign-in link) or by username (you give them a starting password). Each person sets their own passkey; a forgotten one is reset here.</p>
        </div>
        <button className="btn btn-primary h-9 px-3 shrink-0" onClick={() => setAdding((v) => !v)}><Plus size={15} /> Add login</button>
      </div>

      {adding && (
        <div className="card-soft p-3 mt-3 space-y-3">
          <Pills size="sm" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={[{ value: "email", label: "By email" }, { value: "username", label: "By username" }]} />
          <div className="grid gap-2 md:grid-cols-2">
            <input className="input input-sm" placeholder="Their name (e.g. Asha)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            {f.kind === "email" ? (
              <input className="input input-sm" placeholder="Their email address" type="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value.trim() })} />
            ) : (
              <div>
                <input className="input input-sm" placeholder="Username (e.g. judge1)" autoComplete="off" autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.replace(/[^a-zA-Z0-9._-]/g, "").toLowerCase() })} />
                {f.username.length >= 3 && <div className={`text-[11.5px] mt-1 font-semibold ${free ? (free.ok ? "t-ok" : "t-bad") : "text-muted"}`}>{free ? (free.ok ? "✓ Available" : free.why) : "Checking…"}</div>}
              </div>
            )}
            {f.kind === "username" && <>
              <input className="input input-sm" placeholder="Starting password (8+ characters)" type="text" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
              <input className="input input-sm" placeholder="Their email (optional, for sign-in links)" type="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value.trim() })} />
            </>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Pills size="sm" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={[{ value: "user", label: "User" }, { value: "admin", label: "Admin" }]} />
            <button className="btn btn-primary ml-auto" disabled={busy || (f.kind === "email" ? !f.email.includes("@") : !free?.ok || f.password.length < 8)} onClick={create}>{busy ? "Adding…" : f.kind === "email" ? "Send sign-in link" : "Create login"}</button>
          </div>
          <p className="text-[12px] text-muted">{f.kind === "email" ? "They get a link by email. On first sign-in they choose a password, then a 6-digit passkey." : "Tell them the username and starting password. The first time they sign in, they choose their own 6-digit passkey. If you add their email, they can also sign in with a link."}</p>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {!list && <p className="text-[13px] text-muted">Loading…</p>}
        {list?.map((u) => (
          <div key={u.id} className="card-soft p-2.5 flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[14px] truncate">{u.name || u.email.split("@")[0]}{u.me && <span className="text-muted font-normal"> · you</span>}</div>
              <div className="text-[12px] text-muted truncate">{u.username ? `@${u.username}${u.email.endsWith("@kairos.app") ? "" : ` · ${u.email}`}` : u.email}{u.contact_email && u.contact_email !== u.email ? ` · ${u.contact_email}` : ""}{u.last_sign_in_at ? ` · last in ${new Date(u.last_sign_in_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : " · never signed in"}</div>
            </div>
            {u.role === "pending" && <span className="pill p-warn">Waiting</span>}
            {pins[u.id] && <span className={`pill ${!pins[u.id].has_pin ? "p-warn" : pins[u.id].must_change ? "p-mute" : "p-ok"}`}>{!pins[u.id].has_pin ? "No passkey" : pins[u.id].must_change ? "Starting passkey" : "Passkey set"}</span>}
            <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Reset passkey" title="Reset passkey" onClick={() => setResetFor(u)}><LockKeyhole size={14} /></button>
            <Pills size="sm" value={u.role === "pending" ? "" : u.role} onChange={(v) => v !== u.role && run({ action: "update", id: u.id, role: v }, `${u.email} is now ${ROLE_LABEL[v as "admin" | "user"]}`)}
              options={[{ value: "user", label: "User" }, { value: "admin", label: "Admin" }]} />
            {u.me
              ? <span className="w-[80px] text-[11px] text-muted text-center leading-tight">your password:<br />see above</span>
              : <>
                <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Reset password" title="Reset password" onClick={() => resetPw(u)}><KeyRound size={14} /></button>
                <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Remove login" title="Remove login" onClick={() => remove(u)}><Trash2 size={14} /></button>
              </>}
          </div>
        ))}
      </div>
      <ResetPasskey u={resetFor} onClose={() => setResetFor(null)} toast={toast} onDone={load} />
      <Sheet open={!!pwFor} onClose={() => setPwFor(null)} title={`New password for ${pwFor ? pwFor.name || pwFor.email.replace(/@kairos\.app$/, "") : ""}`}>
        <form className="space-y-3 pb-3" onSubmit={(e) => { e.preventDefault(); savePw(); }}>
          <p className="text-[13px] text-ink2">At least 8 characters. Tell them the new password; they can change it after signing in.</p>
          <input className="input" type="text" autoComplete="off" placeholder="New password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          <button className="btn btn-primary w-full" disabled={newPw.length < 8}>Set password</button>
        </form>
      </Sheet>
    </section>
  );
}

function ResetPasskey({ u, onClose, toast, onDone }: { u: U | null; onClose: () => void; toast: (m: string) => void; onDone: () => void }) {
  const [pk, setPk] = useState("");
  const [busy, setBusy] = useState(false);
  const who = u ? u.name || u.email.replace(/@kairos\.app$/, "") : "";
  const save = async () => {
    if (!u) return;
    setBusy(true);
    const { error } = await sb().rpc("kairos_pin_admin_set", { target: u.id, new_pin: pk });
    setBusy(false);
    if (error) return toast(error.message);
    toast(`${who}'s passkey is now ${pk}. They pick their own at the next unlock.`);
    setPk(""); onClose(); onDone();
  };
  return (
    <Sheet open={!!u} onClose={onClose} title={`Reset ${who}'s passkey`}>
      <div className="space-y-3 pb-3">
        <p className="text-[13px] text-ink2">Give a new 6-digit starting passkey. {u?.me ? "You" : "They"} use it once, then must choose a new one.</p>
        <input className="input" inputMode="numeric" autoComplete="off" placeholder="6 digits" value={pk} onChange={(e) => setPk(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        <button className="btn btn-primary w-full" disabled={busy || pk.length !== 6} onClick={save}>{busy ? "Saving…" : "Reset passkey"}</button>
      </div>
    </Sheet>
  );
}
