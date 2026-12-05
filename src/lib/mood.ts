/*
  Kairos' faces and moods.
  Five drawn expressions (one fixed 1:1 frame, transparent), and a richer set of moods that map onto them.
  While a question is pending, a short script of status lines plays: what Kairos is doing and how he feels about it,
  picked from the question and the household's own facts. The reply then carries the mood Kairos chose.
*/
export type Face = "neutral" | "thinking" | "pleased" | "skeptical" | "reassuring";
export const FACES: Face[] = ["neutral", "thinking", "pleased", "skeptical", "reassuring"];

// each mood has several captions, so the same feeling never reads the same way twice in a row
export const MOODS = {
  matter_of_fact: { face: "neutral", say: ["is matter-of-fact", "states the facts", "keeps it plain"] },
  calculating: { face: "thinking", say: ["is doing the maths", "counts on his fingers", "runs the numbers twice"] },
  curious: { face: "thinking", say: ["is curious", "leans in", "tilts his head"] },
  unimpressed: { face: "skeptical", say: ["looks unimpressed", "is not buying it", "folds his arms"] },
  suspicious: { face: "skeptical", say: ["raises an eyebrow", "smells a rat", "peers over his glasses"] },
  stern: { face: "skeptical", say: ["is not amused", "taps the table", "gives you the look"] },
  disappointed: { face: "skeptical", say: ["sighs", "shakes his head slowly", "expected better"] },
  exasperated: { face: "skeptical", say: ["pinches the bridge of his nose", "throws up his hands", "has had enough"] },
  horrified: { face: "skeptical", say: ["nearly drops his chai", "is horrified", "clutches his calculator"] },
  resigned: { face: "neutral", say: ["has seen this before", "is past being surprised", "shrugs, wearily"] },
  wry: { face: "pleased", say: ["smirks", "has a dry smile", "is enjoying this a little"] },
  smug: { face: "pleased", say: ["told you so", "looks smug", "was right, as usual"] },
  amused: { face: "pleased", say: ["is quietly amused", "chuckles", "hides a grin"] },
  approving: { face: "pleased", say: ["nods, approving", "gives a small nod", "allows himself a smile"] },
  impressed: { face: "pleased", say: ["is impressed, briefly", "is surprised, in a good way", "looks twice"] },
  proud: { face: "pleased", say: ["looks proud", "beams", "is proud, and says so"] },
  delighted: { face: "pleased", say: ["is delighted", "is thrilled, for once", "lights up"] },
  concerned: { face: "reassuring", say: ["looks concerned", "puts his chai down", "is worried for you"] },
  gentle: { face: "reassuring", say: ["softens", "speaks gently", "is on your side"] },
} as const satisfies Record<string, { face: Face; say: readonly string[] }>;
export type Mood = keyof typeof MOODS;
export const moodFace = (m?: string | null): Face => (m && m in MOODS ? MOODS[m as Mood].face : "neutral");
/** A caption for a mood; pass the reply's text (or any stable seed) so each reply keeps its own caption. */
export const moodSay = (m?: string | null, seed = "") => {
  if (!m || !(m in MOODS)) return null;
  const xs = MOODS[m as Mood].say;
  return xs[Math.abs(hash(seed || m)) % xs.length];
};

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
      `${K} puts the chai down. He's listening…`,
      `${K} looks concerned, not cross…`,
      `${K} is gentle today. Looking for room in your budget…`,
      `${K} is calm. You should be too…`,
    ] };

  if (/(buy|purchase|afford|iphone|macbook|ipad|laptop|phone|car\b|bike|scooter|watch|tv\b|television|trip|holiday|vacation|gold|jewel|sofa|ps5|playstation|wish)/.test(s))
    return { face: "skeptical", lines: [
      pick([`${K} raises an eyebrow…`, `${K} peers at you over his glasses…`, `${K} sets down his chai, slowly…`], seed),
      `${K} is not impressed. Not yet…`,
      wish ? `${K} sighs. ${wish.label} is still on your wish list…` : `${K} frowns at your freedom day…`,
      `${K} is suppressing a lecture. Barely…`,
    ] };

  if (/(saved|save more|cut (down|back)?|cancel|extra income|bonus|hike|increment|raise|paid off|cleared)/.test(s))
    return { face: "pleased", lines: [
      `${K} is trying not to look impressed…`,
      `${K} is quietly pleased…`,
      `${K} is almost smiling. Almost…`,
    ] };

  if (/(how did i|how am i|this month|where.*(money|going)|wast|overspen|spent|spend)/.test(s))
    return { face: over ? "skeptical" : "thinking", lines: [
      over ? `${K} frowns at your ledger…` : `${K} squints at your ledger…`,
      store ? `${K} winces at ${store.label}${rs(store.value)}…` : `${K} is suspicious. Habitually…`,
      over ? `${K} is not amused by ${over.label}…` : `${K} is hoping for good news…`,
      `${K} has an opinion. Of course he does…`,
    ] };

  if (/(what if|change|slider|freedom|retire|sooner|later|goal)/.test(s))
    return { face: "thinking", lines: [
      `${K} is curious now…`,
      `${K} leans in…`,
      `${K} is weighing it. Carefully…`,
    ] };

  return { face: "thinking", lines: [
    pick([`${K} strokes his moustache…`, `${K} adjusts his glasses…`, `${K} hums, thoughtfully…`, `${K} flips through your ledger…`, `${K} reaches for his calculator…`], seed),
    pick([`${K} is unconvinced, so far…`, `${K} mutters something about compounding…`, `${K} squints at a number…`, `${K} sips his chai, slowly…`], seed >> 3),
    pick([`${K} has an answer. And an opinion…`, `${K} is trimming it to the point…`, `${K} found the number that matters…`], seed >> 5),
  ] };
}
