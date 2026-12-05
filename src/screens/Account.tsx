"use client";
import { useInstall } from "@/lib/install";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Download, KeyRound, LogOut, Settings2, UserRound } from "lucide-react";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { ChangePassword } from "./Settings";
import { callFn } from "@/lib/sb";
import { Pills, Sheet } from "@/ui/kit";

/* who is signed in, top right: name, role, change password, sign out — for every login, admin or not */
export function AccountMenu({ toast, onSettings, compact = false }: { toast: (m: string) => void; onSettings: () => void; compact?: boolean }) {
  const inst = useInstall();
  const { data } = useStore();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const [prof, setProf] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!data) return null;
  const p = data.profile;
  const login = p.username ? `@${p.username}` : data.email.replace(/@kairos\.app$/, "");
  const name = p.name || login;
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const role = p.role === "admin" ? "Admin" : "User";
  return (
    <>
      <button className={`acct ${compact ? "acct-sm" : ""}`} onClick={() => setOpen((v) => !v)} aria-label={`Signed in as ${name}`} aria-expanded={open}>
        <Av src={p.avatar_url} initials={initials} />
        {!compact && <span className="text-left leading-tight hidden lg:block"><span className="block text-[13px] font-bold max-w-[120px] truncate">{name}</span><span className="block text-[11px] opacity-70">{role}</span></span>}
      </button>
      {typeof document !== "undefined" && createPortal(<AnimatePresence>
        {open && (
          <>
            <motion.div key="s" className="fixed inset-0 z-[60]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
            <motion.div key="p" role="menu" className="notif acct-menu fixed z-[61] p-2"
              initial={{ opacity: 0, scale: 0.96, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: -4 }}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }} style={{ transformOrigin: "top right" }}>
              <div className="flex items-center gap-3 px-2.5 py-2.5">
                <Av src={p.avatar_url} initials={initials} lg />
                <span className="min-w-0"><span className="block font-extrabold text-[14.5px] truncate">{name}</span><span className="block text-[12px] text-muted truncate">{login} · {role}</span></span>
              </div>
              <div className="h-px my-1 bg-[color:var(--glass-edge)]" />
              <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); setProf(true); }}><UserRound size={16} /> Your profile</button>
              <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); setPw(true); }}><KeyRound size={16} /> Change password</button>
              {inst.state === "ready" && <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); inst.install(); }}><Download size={16} /> Install Kairos as an app</button>}
              <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); onSettings(); }}><Settings2 size={16} /> Settings</button>
              <button role="menuitem" className="menu-item t-bad" onClick={() => sb().auth.signOut()}><LogOut size={16} /> Sign out</button>
            </motion.div>
          </>
        )}
      </AnimatePresence>, document.body)}
      <ChangePassword toast={toast} trigger={false} open={pw} onClose={() => setPw(false)} />
      <ProfileSheet open={prof} onClose={() => setProf(false)} toast={toast} onPassword={() => { setProf(false); setPw(true); }} />
    </>
  );
}

function Av({ src, initials, lg = false }: { src?: string | null; initials: string; lg?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className={`acct-av ${lg ? "acct-av-lg" : ""} object-cover`} /> : <span className={`acct-av ${lg ? "acct-av-lg" : ""}`}>{initials}</span>;
}

const AGES = ["Under 25", "25-34", "35-44", "45-54", "55+"];

/** a picture shrunk to a small square thumbnail in the browser, so only a few kilobytes are stored */
async function thumb(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const s = 192, c = document.createElement("canvas"); c.width = s; c.height = s;
  const side = Math.min(img.width, img.height);
  c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, s, s);
  return c.toDataURL("image/jpeg", 0.82);
}

/* Your profile: picture, name, email (also where sign-in links go), age group; password from here too */
function ProfileSheet({ open, onClose, toast, onPassword }: { open: boolean; onClose: () => void; toast: (m: string) => void; onPassword: () => void }) {
  const { data, refresh } = useStore();
  const p = data!.profile;
  const realEmail = data!.email.endsWith("@kairos.app") ? "" : data!.email;
  const [name, setName] = useState(p.name ?? "");
  const [email, setEmail] = useState(realEmail || p.contact_email || "");
  const [age, setAge] = useState(p.age_group ?? "");
  const [pic, setPic] = useState<string | null>(p.avatar_url ?? null);
  const [busy, setBusy] = useState(false);
  const initials = (name || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const save = async () => {
    setBusy(true);
    try {
      // only a username login may add or change its email; an email login's address is its identity and stays fixed
      const e = email.trim().toLowerCase();
      const changed = !!p.username && !!e && e !== realEmail;
      await callFn("users", { action: "me", name, age_group: age, avatar_url: pic, ...(changed ? { email: e } : {}) });
      const note = changed ? `Saved. ${e} can now get sign-in links too.` : "Profile saved";
      await refresh(["profile"]);
      toast(note);
      onClose();
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Your profile">
      <form className="space-y-4 pb-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex items-center gap-4">
          <label className="relative cursor-pointer group" aria-label="Change picture">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {pic ? <img src={pic} alt="" className="w-20 h-20 rounded-full object-cover ring-4 ring-white shadow-md" /> : <span className="w-20 h-20 rounded-full grid place-items-center text-white text-[26px] font-bold ring-4 ring-white shadow-md" style={{ background: "#8B456F" }}>{initials}</span>}
            <span className="absolute -right-1 -bottom-1 w-8 h-8 rounded-full grid place-items-center bg-white shadow text-ink transition-transform group-hover:scale-105"><Camera size={15} /></span>
            <input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setPic(await thumb(f)); } catch { toast("That picture couldn't be read"); } } }} />
          </label>
          <div className="min-w-0">
            <div className="font-extrabold text-[16px] truncate">{name || "Your name"}</div>
            <div className="text-[12.5px] text-muted truncate">{p.username ? `@${p.username}` : realEmail} · {p.role === "admin" ? "Admin" : "User"}</div>
            {pic && <button type="button" className="text-[12px] t-acc underline mt-1" onClick={() => setPic(null)}>Remove picture</button>}
          </div>
        </div>
        <label className="block"><span className="label">Name</span><input className="input mt-1" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
        {p.username && <label className="block"><span className="label">Username</span><input className="input mt-1 opacity-70" value={`@${p.username}`} readOnly aria-readonly />
          <span className="text-[11.5px] text-muted">How you sign in. Only an admin can change it.</span></label>}
        {p.username
          ? <label className="block"><span className="label">Email</span><input className="input mt-1" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <span className="text-[11.5px] text-muted">Optional. Add one and you can also sign in with an email link. Your username keeps working.</span></label>
          : <label className="block"><span className="label">Email</span><input className="input mt-1 opacity-70" value={realEmail} readOnly aria-readonly />
              <span className="text-[11.5px] text-muted">Your sign-in email. Your access was given to this address, so it can&apos;t be changed.</span></label>}
        <div><span className="label">Age group</span><div className="mt-1"><Pills size="sm" value={age} onChange={setAge} options={AGES.map((a) => ({ value: a, label: a }))} /></div></div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn btn-primary flex-1" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
          <button type="button" className="btn btn-ghost" onClick={onPassword}><KeyRound size={15} /> Change password</button>
        </div>
        <p className="text-[11.5px] text-muted">Forgot your passkey? An admin resets it from Settings › Logins.</p>
      </form>
    </Sheet>
  );
}
