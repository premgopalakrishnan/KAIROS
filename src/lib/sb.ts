"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function sb(): SupabaseClient {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    );
  }
  return client;
}

export const FUNCTIONS_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1`;

/** Call a Supabase Edge Function as the signed-in user. */
export async function callFn<T = unknown>(name: string, body: unknown): Promise<T> {
  const { data, error } = await sb().functions.invoke(name, { body: body as Record<string, unknown> });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx) msg = (await ctx.json()).error ?? msg;
    } catch {}
    // the library's own wording for "the server could not be reached" means nothing to a person
    if (/Failed to send a request|Failed to fetch|NetworkError|Load failed/i.test(msg)) msg = "Couldn't reach the Kairos server. Check your connection and try again.";
    else if (/non-2xx status code/i.test(msg)) msg = "The Kairos server couldn't finish that. Try again in a moment.";
    throw new Error(msg);
  }
  return data as T;
}
