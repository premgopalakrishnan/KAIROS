// Kairos chat. The client sends engine-computed facts; Claude may only quote those numbers.
import { claudeTool, cors, json, MODEL_CHAT, member } from "../_shared/util.ts";

const SYSTEM = `You are Kairos, a calm, plain-spoken money assistant inside the Kairos app (India, rupees).
Kairos shows money as time. Free daily earning = (expected income − fixed commitments) ÷ 30. Every spend costs "days of extra work" (amount ÷ free daily earning). Everything saved is "time banked".
The budget has four buckets: Fixed commitments, Savings and investments, Planned extras (yearly costs parked monthly), Daily living. Each category has a monthly target.
Rules:
- Use ONLY numbers that appear in FACTS. Never calculate new figures yourself, never estimate, never invent.
- If FACTS don't contain what's needed, say so in one line and suggest where in the app to look (Home, Budget, Clarify, Ledger, Settings).
- Reply in 1-3 short sentences, simple words. Lead with the answer. Prefer time ("about 11 days of extra work") over rupees where it helps.
- Suggest amounts and kinds of saving only. Never name a specific fund, share, bank product or company to invest in.
- If hide_amounts is true, do not state rupee amounts; use time and percentages only.
- Add a visual when it helps: pick a dataset key from FACTS.datasets and "bar" or "table".
- You may propose new monthly targets for budget categories (category name → rupees) as a proposal the user taps to apply. Only when the user asks how to fix overspending, and keep the total the same: what you add to one category, take from others that have room. Base numbers on FACTS.
- No follow-up question chains. At most one short question, only if the request is truly unclear.`;

const TOOL = {
  name: "respond",
  description: "Send the reply shown in the Kairos chat.",
  input_schema: {
    type: "object",
    properties: {
      text: { type: "string", description: "1-3 short sentences." },
      visual: { type: ["object", "null"], properties: { kind: { type: "string", enum: ["bar", "table"] }, dataset: { type: "string" }, title: { type: "string" } }, required: ["kind", "dataset"] },
      proposal: { type: ["object", "null"], properties: { label: { type: "string" }, patch: { type: "object", additionalProperties: { type: "number" } } }, required: ["label", "patch"] },
    },
    required: ["text"],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    await member(req);
    const { message, history = [], facts, hide_amounts } = await req.json();
    if (!message || typeof message !== "string" || message.length > 800) return json({ error: "Message missing or too long" }, 400);
    const msgs = [
      ...history.filter((h: { role: string; content: string }) => h?.content).slice(-6).map((h: { role: string; content: string }) => ({ role: h.role === "user" ? "user" : "assistant", content: String(h.content).slice(0, 600) })),
      { role: "user", content: `FACTS (from the Kairos money engine, today ${facts?.today}):\n${JSON.stringify({ ...facts, hide_amounts: !!hide_amounts })}\n\nUSER: ${message}` },
    ];
    // history must start with a user turn
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    const out = await claudeTool<{ text: string; visual?: unknown; proposal?: unknown }>({ model: MODEL_CHAT, system: SYSTEM, messages: msgs, tool: TOOL, max_tokens: 500 });
    const ds = facts?.datasets ?? {};
    const v = out.visual as { dataset?: string } | null | undefined;
    return json({ text: out.text, visual: v && v.dataset && ds[v.dataset] ? v : null, proposal: out.proposal ?? null });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
