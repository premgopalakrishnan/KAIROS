"use client";
import { useInstall } from "@/lib/install";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, KeyRound, LogOut, Settings2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { sb } from "@/lib/sb";
import { ChangePassword } from "./Settings";

/* who is signed in, top right: name, role, change password, sign out — for every login, admin or not */
export function AccountMenu({ toast, onSettings, compact = false }: { toast: (m: string) => void; onSettings: () => void; compact?: boolean }) {
  const inst = useInstall();
  const { data } = useStore();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!data) return null;
  const p = data.profile;
  const login = data.email.replace(/@kairos\.app$/, "");
  const name = p.name || login;
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const role = p.role === "admin" ? "Admin" : "User";
  return (
    <>
      <button className={`acct ${compact ? "acct-sm" : ""}`} onClick={() => setOpen((v) => !v)} aria-label={`Signed in as ${name}`} aria-expanded={open}>
        <span className="acct-av">{initials}</span>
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
                <span className="acct-av acct-av-lg">{initials}</span>
                <span className="min-w-0"><span className="block font-extrabold text-[14.5px] truncate">{name}</span><span className="block text-[12px] text-muted truncate">{login} · {role}</span></span>
              </div>
              <div className="h-px my-1 bg-[color:var(--glass-edge)]" />
              <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); setPw(true); }}><KeyRound size={16} /> Change password</button>
              {inst.state === "ready" && <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); inst.install(); }}><Download size={16} /> Install Kairos as an app</button>}
              <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); onSettings(); }}><Settings2 size={16} /> Settings</button>
              <button role="menuitem" className="menu-item t-bad" onClick={() => sb().auth.signOut()}><LogOut size={16} /> Sign out</button>
            </motion.div>
          </>
        )}
      </AnimatePresence>, document.body)}
      <ChangePassword toast={toast} trigger={false} open={pw} onClose={() => setPw(false)} />
    </>
  );
}
