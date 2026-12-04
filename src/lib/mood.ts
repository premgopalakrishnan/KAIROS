/*
  Kairos' faces and moods.
  Five drawn expressions (one fixed 1:1 frame, transparent), and a richer set of moods that map onto them.
  While a question is pending, a short script of status lines plays: what Kairos is doing and how he feels about it,
  picked from the question and the household's own facts. The reply then carries the mood Kairos chose.
*/
export type Face = "neutral" | "thinking" | "pleased" | "skeptical" | "reassuring";
export const FACES: Face[] = ["neutral", "thinking", "pleased", "skeptical", "reassuring"];

export const MOODS = {
  matter_of_fact: { face: "neutral", say: "is matter-of-fact" },
  calculating: { face: "thinking", say: "is doing the maths" },
  curious: { face: "thinking", say: "is curious" },
  unimpressed: { face: "skeptical", say: "looks unimpressed" },
  suspicious: { face: "skeptical", say: "raises an eyebrow" },
  stern: { face: "skeptical", say: "is not amused" },
  disappointed: { face: "skeptical", say: "sighs" },
  amused: { face: "pleased", say: "is quietly amused" },
  impressed: { face: "pleased", say: "is impressed, briefly" },
  proud: { face: "pleased", say: "looks proud" },
  delighted: { face: "pleased", say: "is delighted" },
  concerned: { face: "reassuring", say: "looks concerned" },
  gentle: { face: "reassuring", say: "softens" },
} as const satisfies Record<string, { face: Face; say: string }>;
export type Mood = keyof typeof MOODS;
export const moodFace = (m?: string | null): Face => (m && m in MOODS ? MOODS[m as Mood].face : "neutral");
export const moodSay = (m?: string | null) => (m && m in MOODS ? MOODS[m as Mood].say : null);

type F = {
  datasets?: Record<string, { label: string; value: number; note?: string }[]>;
  free_daily_earning?: number;
  safe_to_spend_today?: number;
};

const pick = <T,>(xs: T[], seed: number) => xs[Math.abs(seed) % xs.length];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

/** The waiting script: a face and 3–4 short lines, specific to the question and this household's records. */
export function waitingScript(q: string, f: F, name: string, hide: boolean): { face: Face; lines: string[] } {
  const s = q.toLowerCase();
  const seed = hash(s);
  const ds = f.datasets ?? {};
  const store = ds.spend_by_store_this_month?.[0];
  const over = (ds.budget_vs_spent ?? []).filter((l) => /\bover\b/.test(l.note ?? "")).sort((a, b) => b.value - a.value)[0];
  const wish = ds.wish_list?.[0];
  const rs = (n: number) => (hide ? "" : ` (₹${Math.round(n).toLocaleString("en-IN")})`);
  const K = name;

  if (/(worr|scared|stress|anxious|panic|debt|loan|can'?t pay|cannot pay|lost (my )?job|laid off|broke|short of money|struggl|help me)/.test(s))
    return { face: "reassuring", lines: [
      `${K} puts the chai down…`,
      `${K} is looking for room in your budget…`,
      `${K} is checking what's safe to spend this week…`,
      `${K} is working out the next small step…`,
    ] };

  if (/(buy|purchase|afford|iphone|macbook|ipad|laptop|phone|car\b|bike|scooter|watch|tv\b|television|trip|holiday|vacation|gold|jewel|sofa|ps5|playstation|wish)/.test(s))
    return { face: "skeptical", lines: [
      pick([`${K} raises an eyebrow…`, `${K} peers at you over his glasses…`, `${K} sets down his chai, slowly…`], seed),
      `${K} is turning the price into days of your life…`,
      wish ? `${K} remembers ${wish.label} is still on your wish list…` : `${K} is checking what this does to your freedom day…`,
      `${K} is drafting something polite. It isn't working…`,
    ] };

  if (/(saved|save more|cut (down|back)?|cancel|extra income|bonus|hike|increment|raise|paid off|cleared)/.test(s))
    return { face: "pleased", lines: [
      `${K} is trying not to look impressed…`,
      `${K} is counting the days you just won back…`,
      `${K} is checking you'll keep it up…`,
    ] };

  if (/(how did i|how am i|this month|where.*(money|going)|wast|overspen|spent|spend)/.test(s))
    return { face: over ? "skeptical" : "thinking", lines: [
      `${K} is going through your ledger…`,
      store ? `${K} found ${store.label}${rs(store.value)} near the top…` : `${K} is adding up this month, twice…`,
      over ? `${K} is staring at ${over.label}…` : `${K} is looking for a leak. Hopefully none…`,
      `${K} has an opinion. Of course he does…`,
    ] };

  if (/(what if|change|slider|freedom|retire|sooner|later|goal)/.test(s))
    return { face: "thinking", lines: [
      `${K} is moving your freedom day around…`,
      `${K} is comparing before and after…`,
      `${K} is checking the assumption behind it…`,
    ] };

  return { face: "thinking", lines: [
    pick([`${K} is going through your records…`, `${K} is reading your numbers…`, `${K} is flipping through the ledger…`], seed),
    `${K} is adding it up, twice…`,
    `${K} is choosing his words. Mostly…`,
  ] };
}
