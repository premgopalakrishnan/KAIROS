"use client";
import { useState } from "react";
import { KeyRound, LogOut, UserRound } from "lucide-react";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { Sheet } from "@/ui/kit";
import Me, { Toggle } from "./Me";
import Users from "./Users";

export default function Settings({ toast }: { toast: (m: string) => void }) {
  const { data } = useStore();
  const p = data!.profile;
  const login = data!.email.replace(/@kairos\.app$/, "");
  return (
    <div className="space-y-4">
      <header className="rise">
        <div className="kicker">Your account, logins and security</div>
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight">Settings</h1>
      </header>

      <section className="card p-4 flex flex-wrap items-center gap-4">
        <div className="w-12 h-12 rounded-2xl grid place-items-center text-white" style={{ background: "var(--plum)" }}><UserRound size={22} /></div>
        <div className="min-w-0 flex-1">
          <div className="font-extrabold text-[16px]">{p.name || login}</div>
          <div className="text-[13px] text-muted">{login} · {p.role === "admin" ? "Admin" : "User"}</div>
        </div>
        <div className="flex gap-2">
          <ChangePassword toast={toast} />
          <button className="btn btn-ghost h-10" onClick={() => sb().auth.signOut()}><LogOut size={16} /> Sign out</button>
        </div>
      </section>

      {p.role === "admin" && <Users toast={toast} />}
      {p.role === "admin" && <AdminModules toast={toast} />}
      <Me toast={toast} part="settings" />
    </div>
  );
}

export function ChangePassword({ toast, trigger = true, open: o, onClose }: { toast: (m: string) => void; trigger?: boolean; open?: boolean; onClose?: () => void }) {
  const [own, setOwn] = useState(false);
  const open = o ?? own;
  const setOpen = (v: boolean) => { if (!v) onClose?.(); setOwn(v); };
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (pw.length < 8) return toast("At least 8 characters");
    if (pw !== again) return toast("The two passwords don't match");
    setBusy(true);
    const { error } = await sb().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) toast(error.message); else { toast("Password changed"); setOpen(false); setPw(""); setAgain(""); }
  };
  return (
    <>
      {trigger && <button className="btn btn-primary h-10" onClick={() => setOpen(true)}><KeyRound size={16} /> Change password</button>}
      <Sheet open={open} onClose={() => setOpen(false)} title="Change your password">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input className="input" type="password" autoComplete="new-password" placeholder="Type it again" value={again} onChange={(e) => setAgain(e.target.value)} />
          <button className="btn btn-primary w-full" disabled={busy || !pw || !again}>{busy ? "Saving…" : "Save new password"}</button>
          <p className="text-[12px] text-muted">You stay signed in. Use the new password next time.</p>
        </form>
      </Sheet>
    </>
  );
}

/* Admin only: switch any module off for everyone, e.g. one that isn't finished. */
function AdminModules({ toast }: { toast: (m: string) => void }) {
  const { data, patch } = useStore();
  const flip = async (key: string, enabled: boolean) => {
    patch((d) => ({ ...d, modules: d.modules.map((m) => (m.key === key ? { ...m, enabled } : m)) }));
    const { error } = await sb().from("app_modules").update({ enabled, updated_at: new Date().toISOString() }).eq("key", key);
    if (error) toast(error.message); else toast(`${enabled ? "On" : "Off"} for everyone: ${data!.modules.find((m) => m.key === key)?.label}`);
  };
  return (
    <section className="card p-4 tile tint-gold">
      <h2 className="text-[15px] font-extrabold">Admin: modules</h2>
      <p className="text-[12.5px] text-muted">Turn a module off and it disappears for every login, judges included. Turn it back on any time.</p>
      <div className="grid sm:grid-cols-2 gap-x-6 mt-3 divide-y divide-[color:var(--glass-edge)] sm:divide-y-0">
        {(data!.modules ?? []).map((m) => (
          <div key={m.key} className="flex items-center justify-between gap-3 py-2">
            <span className={`text-[13.5px] ${m.enabled ? "" : "text-muted line-through"}`}>{m.label}</span>
            <Toggle on={m.enabled} onChange={(v) => flip(m.key, v)} />
          </div>
        ))}
      </div>
    </section>
  );
}
