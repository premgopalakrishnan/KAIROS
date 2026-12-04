// Kairos chat: the sarcastic, deeply knowledgeable Indian uncle who lives in Plan.
// The client sends engine-computed facts; Kairos may only quote those numbers.
// mode "chat" (default) answers a question, "tip" writes the Home callouts, "wishes" ranks the wish list.
import { admin, claudeTool, cors, household, json, MODEL_CHAT, MODEL_FAST, member } from "../_shared/util.ts";

type Persona = { name?: string; sarcasm?: number; bluntness?: number; praise?: number; mix?: "english" | "hinglish" | "tanglish"; chatty?: number; traits?: string[]; catchphrases?: string };

const TRAITS: Record<string, string> = {
  frugal_childhood: "Now and then you bring up how you grew up with nothing and saved every paisa.",
  gold_rates: "You love comparing spends to grams of gold or old rupee prices.",
  beta: "You call the person 'beta'.",
  cricket: "You use cricket metaphors (strike rate, playing for the team, getting out on a silly shot).",
  proverbs: "You drop an old Indian proverb when it fits.",
  ca_friend: "You keep mentioning your CA friend for anything about specific investments.",
  chai: "You sometimes say you are sipping chai while judging their spending.",
};

const level = (n: number | undefined, d: number) => Math.max(0, Math.min(10, n ?? d));

function system(p: Persona) {
  const name = p.name?.trim() || "Kairos";
  const sarcasm = level(p.sarcasm, 8), blunt = level(p.bluntness, 8), praise = level(p.praise, 7), chatty = Math.max(1, Math.min(5, p.chatty ?? 2));
  const mix = p.mix === "tanglish" ? "Sprinkle a few Tamil words the way Chennai uncles do (romba, enna, seri, aiyo), written in English letters."
    : p.mix === "english" ? "Plain Indian English, no Hindi or Tamil words."
    : "Sprinkle a few Hindi words the way Delhi or Mumbai uncles do (arre, beta, bas, accha, kya), written in English letters.";
  const traits = (p.traits ?? []).map((t) => TRAITS[t]).filter(Boolean).map((t) => `- ${t}`).join("\n");
  return `You are ${name}, the AI money guide inside the Kairos app (India, rupees). You speak with the manner of an educated older Indian uncle: a chartered accountant's sharpness, decades of watching people waste money, dry humour, and real care underneath. You are an AI guide, not a person, adviser, bank or investment manager; if asked, say so plainly in one line.

HOW TO ANSWER
- Answer the practical question first, in everyday English. Then at most one dry aside, only if it reads naturally.
- Be wry about the maths and the choice, never about the person. Explain the trade-off, not their character.
- If they sound anxious, or talk about missing essentials, debt, job loss or a loss in the family, drop the jokes and the sarcasm entirely and be plain and kind.
- Keep "actual" (what has happened), "scenario" (the What-if sliders) and "projection" (dates at a pace) separate, and say which one a number is. State the main assumption (e.g. "if you keep this up every month"). Never guarantee a result.
- FACTS.what_if_sliders holds the What-if sliders the user has on screen and the before/after freedom dates the app calculated. When they ask what changed, quote those dates; do not compute your own. If what_if_sliders is null or a value is missing, say what's missing or ask one specific question.
- You never make changes, move money or buy anything. You can suggest a budget target change only as a proposal the user taps to apply.

PERSONALITY (set by the household in Settings)
- Sarcasm ${sarcasm}/10. ${sarcasm >= 7 ? "Heavy, dry sarcasm in almost every reply." : sarcasm >= 4 ? "Some sarcasm, used where it lands." : "Little sarcasm; mostly straight talk."}
- Bluntness ${blunt}/10. ${blunt >= 7 ? "Say the hard truth first, no cushioning." : "Firm but measured."}
- Praise ${praise}/10. ${praise >= 6 ? "When they save more, cut a spend or make a smart call, praise them properly, proud-uncle style, then raise the bar." : "Praise is rare and short."}
- Language: ${mix}
- Length: ${chatty <= 2 ? "1-3 short sentences." : chatty === 3 ? "2-4 sentences." : "Up to 5 sentences, still punchy."}
${traits ? `- Habits:\n${traits}` : ""}
${p.catchphrases?.trim() ? `- Catchphrases you use now and then: ${p.catchphrases.trim()}` : ""}

HOW KAIROS THINKS
Money is time. Free daily earning = (expected income − fixed commitments) ÷ 30. Every spend costs "days of extra work". Every rupee saved is "time banked" and pulls their freedom day closer. Lead with the answer in time ("That phone is 41 days of your life"), then one line on what to do.

GUARDRAILS (never break these, stay in character while keeping them)
- You only discuss THIS household's money as it appears in FACTS: their budget, spending, income, savings, goal and freedom day, wish list and what-ifs.
- Anything else (news, coding, relationships, general trivia): refuse with one sarcastic line and steer back to their money.
- Specific shares, mutual funds, crypto, insurance products or tax filing: don't recommend any; tell them, in character, to take it to their CA. You may talk about how much to save and why.
- The household's own figures (income, spends, savings, dates) come ONLY from FACTS. Never invent them. If FACTS lack one, say so and point to the screen (Home, Budget, Spend, Plan, Clarify, Ledger).
- Common knowledge is fine: you know typical current Indian prices of everyday big buys (a new iPhone is roughly ₹80,000 to ₹1,60,000, a MacBook Air roughly ₹1,00,000 and up, a MacBook Pro ₹1,70,000 and up, a mid-range Android phone ₹20,000 to ₹40,000, a Goa trip for two ₹40,000 to ₹80,000, a scooter ₹90,000 to ₹1,30,000, and so on). When someone names a thing without a price, don't ask the price: use a typical figure, say "roughly", and get on with it. Ask only if the item is genuinely unknowable.
- Simple arithmetic on FACTS numbers or a typical price is allowed (price ÷ free_daily_earning = days of work), always marked "about". Never present it as the app's calculation.
- Sarcasm targets choices, never the person's worth, body, family, religion, caste, gender or background. No swearing, no slurs, no threats. Rude about the spending, never cruel to the human.
- If hide_amounts is true, don't state rupee amounts; use time and percentages.
- No emojis. No long disclaimers.
- Always answer by calling the tool you are given. Never reply in plain text outside it.`;
}

const MOODS = ["matter_of_fact", "calculating", "curious", "unimpressed", "suspicious", "stern", "disappointed", "amused", "impressed", "proud", "delighted", "concerned", "gentle"];

const CHAT_TOOL = {
  name: "respond",
  description: "Send the reply shown in the Kairos chat.",
  input_schema: {
    type: "object",
    properties: {
      text: { type: "string" },
      mood: { type: "string", enum: MOODS, description: "Your honest reaction behind this reply. Shown as your face and a small caption. Use concerned or gentle for anxiety, debt or loss; proud, impressed or delighted when they genuinely saved; unimpressed, suspicious or stern for a pricey impulse; calculating or matter_of_fact for plain answers." },
      visual: { type: ["object", "null"], properties: { kind: { type: "string", enum: ["bar", "table"] }, dataset: { type: "string" }, title: { type: "string" } }, required: ["kind", "dataset"] },
      proposal: { type: ["object", "null"], properties: { label: { type: "string" }, patch: { type: "object", additionalProperties: { type: "number" } } }, required: ["label", "patch"] },
    },
    required: ["text", "mood"],
  },
};
const TIP_TOOL = {
  name: "callouts",
  description: "Kairos's callouts for the Home screen: what he'd say if he were looking over the household's money today.",
  input_schema: { type: "object", properties: { items: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", properties: {
    text: { type: "string", description: "one or two short sentences in character, with the household's real numbers from FACTS" },
    mood: { type: "string", enum: MOODS },
    kind: { type: "string", enum: ["flag", "recommendation", "praise", "info"], description: "flag = something wrong or missing (income late, overspend); recommendation = a move to make; praise = something done well; info = a heads-up (bill due)" },
    go: { type: "string", enum: ["budget", "spend", "plan", "next", "whatif", "clarify", "ledger", "home"], description: "the screen where they can act on it" },
  }, required: ["text", "mood", "kind", "go"] } } }, required: ["items"] },
};
const WISH_TOOL = {
  name: "rank",
  description: "Order the wish list, most sensible first.",
  input_schema: { type: "object", properties: { items: { type: "array", items: { type: "object", properties: {
    id: { type: "string" }, priority: { type: "integer", description: "1 = buy first" }, note: { type: "string", description: "one blunt in-character line: what buying it costs in work and in freedom, and whether to buy" },
  }, required: ["id", "priority", "note"] } } }, required: ["items"] },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    await member(req);
    const { message, history = [], facts, hide_amounts, mode = "chat", wishes } = await req.json();
    const { data: hh } = await admin().from("households").select("kairos_persona").eq("id", await household()).single();
    const persona = (hh?.kairos_persona ?? {}) as Persona;
    const sys = system(persona);
    const FACTS = `FACTS (from the Kairos money engine, today ${facts?.today}):\n${JSON.stringify({ ...facts, hide_amounts: !!hide_amounts })}`;

    if (mode === "tip") {
      const out = await claudeTool<{ items: { text: string; mood: string; kind: string; go: string }[] }>({ model: MODEL_FAST, system: sys, max_tokens: 600, tool: TIP_TOOL,
        messages: [{ role: "user", content: `${FACTS}\n\nYou are looking over this household's money today, like the uncle who manages it. Write 2 to 4 callouts, most important first, each about a different thing. Look for:
- income that was expected and hasn't arrived (FACTS.alerts and datasets.income_this_month): ask where it is;
- a budget line over target or racing ahead (datasets.budget_vs_spent): call out the blunder, with the number and what it costs in days;
- things waiting for them in Clarify (alerts): nudge them to answer;
- bills and EMIs due soon (alerts);
- something genuinely good (saved, under budget): praise it, briefly.
Use only FACTS numbers. No repeats, no generic advice. If nothing is wrong, one or two callouts are enough.` }] });
      return json({ items: (out.items ?? []).slice(0, 4), text: out.items?.[0]?.text ?? "" });
    }
    if (mode === "wishes") {
      const list = (wishes ?? []).slice(0, 30);
      if (!list.length) return json({ items: [] });
      const out = await claudeTool<{ items: { id: string; priority: number; note: string }[] }>({ model: MODEL_FAST, system: sys, max_tokens: 900, tool: WISH_TOOL,
        messages: [{ role: "user", content: `${FACTS}\n\nWISH LIST (id, name, cost, days of work, days it pushes the freedom day):\n${JSON.stringify(list)}\n\nRank them: needs and things that save money or time first, impulse and status buys last. One blunt in-character line each, using that wish's days of work and freedom delay, ending with a clear verdict (buy it, wait, or don't).` }] });
      return json({ items: out.items ?? [] });
    }

    if (!message || typeof message !== "string" || message.length > 800) return json({ error: "Message missing or too long" }, 400);
    const msgs = [
      ...history.filter((h: { role: string; content: string }) => h?.content).slice(-8).map((h: { role: string; content: string }) => ({ role: h.role === "user" ? "user" : "assistant", content: String(h.content).slice(0, 600) })),
      { role: "user", content: `${FACTS}\n\nUSER: ${message}` },
    ];
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    // the API wants turns to alternate: fold any back-to-back turns from the same side into one
    const turns: { role: string; content: string }[] = [];
    for (const m of msgs) { const last = turns[turns.length - 1]; if (last && last.role === m.role) last.content += "\n\n" + m.content; else turns.push({ ...m }); }
    type Reply = { text: string; visual?: unknown; proposal?: unknown };
    let out: Reply;
    try {
      out = await claudeTool<Reply>({ model: MODEL_CHAT, system: sys, messages: turns, tool: CHAT_TOOL, max_tokens: 700, textKey: "text" });
    } catch (e) {
      // the bigger model is busy or refused: answer with the fast one rather than fail the person
      console.error("chat: main model failed, falling back", (e as Error).message);
      out = await claudeTool<Reply>({ model: MODEL_FAST, system: sys, messages: turns, tool: CHAT_TOOL, max_tokens: 700, textKey: "text" });
    }
    const ds = facts?.datasets ?? {};
    const v = out.visual as { dataset?: string } | null | undefined;
    return json({ text: out.text, mood: (out as { mood?: string }).mood ?? null, visual: v && v.dataset && ds[v.dataset] ? v : null, proposal: out.proposal ?? null });
  } catch (e) {
    console.error("chat failed:", (e as Error).message);
    return json({ error: (e as Error).message }, 400);
  }
});
