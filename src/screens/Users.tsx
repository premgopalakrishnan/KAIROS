"use client";
import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, Trash2, Users as UsersIcon } from "lucide-react";
import { callFn } from "@/lib/sb";
import { Pills } from "@/ui/kit";

type U = { id: string; email: string; name: string | null; role: "admin" | "user" | "pending"; last_sign_in_at: string | null; me: boolean };
const ROLE_LABEL = { admin: "Admin", user: "User", pending: "Waiting" } as const;

/** Admin only: every login into the one Kairos. Logins share the same data; the role decides what they can change. */
export default function Users({ toast }: { toast: (m: string) => void }) {
  const [list, setList] = useState<U[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "", role: "user" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setList((await callFn<{ users: U[] }>("users", { action: "list" })).users); } catch (e) { toast((e as Error).message); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const run = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try { await callFn("users", body); toast(ok); await load(); return true; } catch (e) { toast((e as Error).message); return false; } finally { setBusy(false); }
  };
  const create = async () => {
    if (await run({ action: "create", ...f }, `${f.email} can now sign in`)) { setF({ name: "", email: "", password: "", role: "user" }); setAdding(false); }
  };
  const resetPw = (u: U) => {
    const pw = prompt(`New password for ${u.email} (at least 8 characters)`);
    if (pw) run({ action: "password", id: u.id, password: pw }, "Password changed");
  };
  const remove = (u: U) => {
    if (confirm(`Remove the login ${u.email}? Kairos data stays; only this login goes.`)) run({ action: "remove", id: u.id }, "Login removed");
  };

  return (
    <section className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-extrabold flex items-center gap-1.5"><UsersIcon size={15} /> Logins</h2>
          <p className="text-[12.5px] text-muted">Everyone signs into the same Kairos and sees the same money. <b>Admins</b> can also manage logins, switch modules and connect the mailbox. <b>Users</b> use the app. A login can be a plain username like judge1. No email is sent.</p>
        </div>
        <button className="btn btn-primary h-9 px-3 shrink-0" onClick={() => setAdding((v) => !v)}><Plus size={15} /> Add login</button>
      </div>

      {adding && (
        <div className="card-soft p-3 mt-3 grid gap-2 md:grid-cols-2">
          <input className="input input-sm" placeholder="Name (e.g. Judge 1)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className="input input-sm" placeholder="Username (e.g. judge1) or email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <input className="input input-sm" placeholder="Password (8+ characters)" type="text" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <Pills size="sm" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={[{ value: "user", label: "User" }, { value: "admin", label: "Admin" }]} />
          <button className="btn btn-primary md:col-span-2" disabled={busy || !f.email || f.password.length < 8} onClick={create}>{busy ? "Adding…" : "Create login"}</button>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {!list && <p className="text-[13px] text-muted">Loading…</p>}
        {list?.map((u) => (
          <div key={u.id} className="card-soft p-2.5 flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[14px] truncate">{u.name || u.email.split("@")[0]}{u.me && <span className="text-muted font-normal"> · you</span>}</div>
              <div className="text-[12px] text-muted truncate">{u.email.replace(/@kairos\.app$/, "")}{u.last_sign_in_at ? ` · last in ${new Date(u.last_sign_in_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : " · never signed in"}</div>
            </div>
            {u.role === "pending" && <span className="pill p-warn">Waiting</span>}
            <Pills size="sm" value={u.role === "pending" ? "" : u.role} onChange={(v) => v !== u.role && run({ action: "update", id: u.id, role: v }, `${u.email} is now ${ROLE_LABEL[v as "admin" | "user"]}`)}
              options={[{ value: "user", label: "User" }, { value: "admin", label: "Admin" }]} />
            <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Change password" title="Change password" onClick={() => resetPw(u)}><KeyRound size={14} /></button>
            {!u.me && <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Remove login" title="Remove login" onClick={() => remove(u)}><Trash2 size={14} /></button>}
          </div>
        ))}
      </div>
    </section>
  );
}
