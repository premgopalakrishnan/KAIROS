"use client";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "@/lib/sb";
import { StoreProvider } from "@/lib/store";
import { CoKindleCredit, Mark } from "@/ui/kit";
import Login, { SetPassword } from "./Login";
import Shell from "./Shell";

export default function Root() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    const c = sb();
    c.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = c.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <Splash />;
  if (!session) return <Login />;
  // a login made from an email: the first sign-in comes through the link, so a password is chosen before anything else
  if (session.user.user_metadata?.must_set_password) return <SetPassword email={(session.user.email ?? "").replace(/@kairos\.app$/, "")} temp={!!session.user.user_metadata?.temp_password} />;
  return (
    <StoreProvider key={session.user.id} uid={session.user.id} email={session.user.email ?? ""}>
      <Shell />
    </StoreProvider>
  );
}

export function Splash({ line }: { line?: string }) {
  return (
    <div className="min-h-dvh grid place-items-center">
      <div className="flex flex-col items-center gap-4 rise">
        <Mark size={84} pulse />
        <div className="text-[28px] font-extrabold tracking-tight leading-none">Kairos</div>
        {line && <div className="text-ink2 text-[14px]">{line}</div>}
      </div>
      <CoKindleCredit className="fixed inset-x-0 bottom-[calc(24px+env(safe-area-inset-bottom))] rise" />
    </div>
  );
}
