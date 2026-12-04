// Reads a PDF bank statement with Claude and returns plain rows. Matching/dedupe happens in the app.
import { claudeTool, cors, json, MODEL_FAST, member } from "../_shared/util.ts";

const TOOL = {
  name: "rows",
  description: "Every transaction row in the statement.",
  input_schema: {
    type: "object",
    properties: {
      bank: { type: "string" },
      rows: { type: "array", items: { type: "object", properties: {
        date: { type: "string", description: "YYYY-MM-DD" }, description: { type: "string" },
        amount: { type: "number", description: "positive rupees" }, direction: { type: "string", enum: ["debit", "credit"] },
      }, required: ["date", "description", "amount", "direction"] } },
    },
    required: ["rows"],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    await member(req);
    const { pdf_base64 } = await req.json();
    if (!pdf_base64 || pdf_base64.length > 14_000_000) return json({ error: "PDF missing or larger than 10 MB" }, 400);
    const out = await claudeTool<{ rows: { date: string; description: string; amount: number; direction: "debit" | "credit" }[]; bank?: string }>({
      model: MODEL_FAST, max_tokens: 8000,
      system: "Extract bank statement transactions exactly as printed. Dates as YYYY-MM-DD (statements are Indian, day first). Skip opening/closing balance lines and totals. Withdrawals are debit, deposits are credit.",
      messages: [{ role: "user", content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf_base64 } },
        { type: "text", text: "List every transaction row." },
      ] }],
      tool: TOOL,
    });
    return json({ rows: (out.rows ?? []).filter((r) => r.amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.date)), bank: out.bank ?? null });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
