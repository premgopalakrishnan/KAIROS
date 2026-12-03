"use client";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "@/lib/sb";
import { StoreProvider } from "@/lib/store";
import { Mark } from "@/ui/kit";
import Login from "./Login";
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
  return (
    <StoreProvider key={session.user.id} uid={session.user.id} email={session.user.email ?? ""}>
      <Shell />
    </StoreProvider>
  );
}

export function Splash({ line }: { line?: string }) {
  return (
    <div className="min-h-dvh grid place-items-center grad-diag">
      <div className="flex flex-col items-center gap-4 rise">
        <Mark size={84} progress={0.72} pulse />
        <div className="serif text-[34px] leading-none">Kairos</div>
        {line && <div className="text-ink2 text-[14px]">{line}</div>}
      </div>
    </div>
  );
}
