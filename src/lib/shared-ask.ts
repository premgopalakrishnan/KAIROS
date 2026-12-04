"use client";
/*
 * One AI request per question, shared by every screen that wants it.
 * The answer is saved the moment it arrives, whether or not the screen that asked is still open,
 * so leaving a page, locking the screen or resizing never throws a paid answer away or asks twice.
 */
const pending = new Map<string, Promise<unknown>>();

export function sharedAsk<T>(key: string, run: () => Promise<T>, save: (v: T) => void): Promise<T> {
  const live = pending.get(key) as Promise<T> | undefined;
  if (live) return live;
  const p = run()
    .then((v) => { try { save(v); } catch {} return v; })
    .finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

export const isAsking = (key: string) => pending.has(key);
