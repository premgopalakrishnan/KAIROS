// Reads a PDF bank statement, or a photo/screenshot of a payment, with Claude and returns plain rows.
// Matching and dedupe happen in the app.
import { claudeTool, cors, json, MODEL_FAST, member, useHouseholdKey } from "../_shared/util.ts";

const TOOL = {
  name: "rows",
  description: "Every completed transaction shown.",
  input_schema: {
    type: "object",
    properties: {
      bank: { type: "string" },
      rows: { type: "array", items: { type: "object", properties: {
        date: { type: "string", description: "YYYY-MM-DD" },
        description: { type: "string", description: "who was paid or who paid, as shown (payee name, UPI id or merchant)" },
        amount: { type: "number", description: "positive rupees" },
        direction: { type: "string", enum: ["debit", "credit"] },
        channel: { type: "string", enum: ["upi", "card", "netbanking", "cash", "other"] },
      }, required: ["date", "description", "amount", "direction"] } },
    },
    required: ["rows"],
  },
};
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    await member(req);
    await useHouseholdKey();
    const { pdf_base64, image_base64, media_type, today } = await req.json();
    const day = typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
    let content: unknown[];
    let system: string;
    if (image_base64) {
      if (image_base64.length > 14_000_000) return json({ error: "Image larger than 10 MB" }, 400);
      if (!IMAGE_TYPES.includes(media_type)) return json({ error: "Use a PNG, JPG or WEBP image" }, 400);
      system = `You read photos and screenshots of payments for an Indian household money app: UPI apps (GPay, PhonePe, Paytm, BHIM), bank app receipts, card slips, shop bills, or a photo of a statement page. Today is ${day}.
- List only completed payments. Skip anything marked failed, pending, declined or reversed.
- A single payment screenshot gives exactly one row: the payee (or payer) as description, the amount paid, and the date shown.
- "Paid to", "Sent to", a shop bill or a card slip is a debit. "Received from" or a credit alert is a credit.
- If the screenshot shows no year, use the most recent date on or before today. If it shows no date at all, use today.
- Dates as YYYY-MM-DD; Indian dates are day first. Amounts in rupees, positive.
- channel: upi for UPI apps or UPI ids, card for card slips, cash for a paper bill paid in cash, otherwise other.
- If the image shows no payment at all, return an empty rows list.`;
      content = [
        { type: "image", source: { type: "base64", media_type, data: image_base64 } },
        { type: "text", text: "List the payment(s) in this image." },
      ];
    } else {
      if (!pdf_base64 || pdf_base64.length > 14_000_000) return json({ error: "PDF missing or larger than 10 MB" }, 400);
      system = "Extract bank statement transactions exactly as printed. Dates as YYYY-MM-DD (statements are Indian, day first). Skip opening/closing balance lines and totals. Withdrawals are debit, deposits are credit.";
      content = [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf_base64 } },
        { type: "text", text: "List every transaction row." },
      ];
    }
    const out = await claudeTool<{ rows: { date: string; description: string; amount: number; direction: "debit" | "credit"; channel?: string }[]; bank?: string }>({
      model: MODEL_FAST, max_tokens: image_base64 ? 1200 : 8000, system, messages: [{ role: "user", content }], tool: TOOL, feature: image_base64 ? "Payment screenshot" : "Bank statement (PDF)",
    });
    const rows = (out.rows ?? []).filter((r) => r.amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= day)
      .map((r) => ({ ...r, channel: ["upi", "card", "netbanking", "cash", "other"].includes(r.channel ?? "") ? r.channel : undefined }));
    return json({ rows, bank: out.bank ?? null });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
