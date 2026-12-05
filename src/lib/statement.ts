"use client";
/*
 * Bank statement import. CSV and Excel are read in the browser (no AI, no tokens).
 * PDF goes to the `statement` Edge Function, which asks Claude for the rows.
 * Then: duplicates (same amount and direction, date within 2 days) are skipped,
 * rows that match an item waiting in Sort clear it ("cleared by statement"), the rest are added.
 */
import { daysBetween } from "@/engine/engine";
import type { Category, IncomeSource, Transaction } from "@/engine/types";
import { parseLine } from "./parse";
import { lineFor } from "./lines";
import type { Merchant } from "./store";
import { callFn, sb } from "./sb";

export interface Row { date: string; description: string; amount: number; direction: "debit" | "credit"; channel?: "upi" | "card" | "netbanking" | "cash" | "other"; from_image?: boolean }

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function parseDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(+v)) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 30000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10); // Excel serial
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2,4})/); // Indian: dd/mm/yyyy
  if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[a-z]*[\s\-,]+(\d{2,4})/);
  if (m && MONTHS[m[2].toLowerCase()]) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return null;
}
const num = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = String(v ?? "").replace(/[₹,\s]|INR|Rs\.?/gi, "");
  if (!s || s === "-") return 0;
  const n = parseFloat(s.replace(/(cr|dr)$/i, ""));
  return isNaN(n) ? 0 : n;
};

/** Finds the header row and the date / narration / debit / credit / amount columns. */
export function rowsFromTable(table: unknown[][]): Row[] {
  let h = -1, cols = { date: -1, desc: -1, debit: -1, credit: -1, amount: -1, type: -1 };
  for (let i = 0; i < Math.min(40, table.length); i++) {
    const r = (table[i] || []).map((c) => String(c ?? "").toLowerCase());
    const find = (re: RegExp) => r.findIndex((c) => re.test(c));
    const date = find(/(txn|transaction|value)?\s*date/);
    const desc = find(/narration|description|particulars|details|remarks/);
    if (date >= 0 && desc >= 0) {
      h = i;
      cols = { date, desc, debit: find(/withdrawal|debit|dr\b/), credit: find(/deposit|credit|cr\b/), amount: find(/^amount|amount \(|txn amount/), type: find(/^type|dr\/cr|cr\/dr/) };
      break;
    }
  }
  if (h < 0) throw new Error("Couldn't find the date and description columns in this file.");
  const out: Row[] = [];
  for (const r of table.slice(h + 1)) {
    const date = parseDate(r[cols.date]);
    if (!date) continue;
    const description = String(r[cols.desc] ?? "").trim();
    let debit = cols.debit >= 0 ? num(r[cols.debit]) : 0;
    let credit = cols.credit >= 0 ? num(r[cols.credit]) : 0;
    if (!debit && !credit && cols.amount >= 0) {
      const a = num(r[cols.amount]);
      const t = String(r[cols.type] ?? r[cols.amount] ?? "").toLowerCase();
      if (/cr/.test(t) && !/dr/.test(t)) credit = Math.abs(a); else debit = Math.abs(a);
    }
    if (debit > 0) out.push({ date, description, amount: debit, direction: "debit" });
    else if (credit > 0) out.push({ date, description, amount: credit, direction: "credit" });
  }
  return out;
}

/** A photo or screenshot, shrunk in the browser to at most 1600 px on the long side so it uploads fast and costs fewer tokens. */
async function shrinkImage(file: File): Promise<{ data: string; media: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("This image couldn't be opened. Try a PNG or JPG.")); i.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL("image/jpeg", 0.85).split(",")[1], media: "image/jpeg" };
  } finally { URL.revokeObjectURL(url); }
}
export const isImage = (f: File) => /^image\/(png|jpe?g|webp|gif)$/i.test(f.type) || /\.(png|jpe?g|webp|gif)$/i.test(f.name);
export const ACCEPT = ".pdf,.csv,.xlsx,.xls,.png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif";

export async function readFile(file: File): Promise<Row[]> {
  const name = file.name.toLowerCase();
  if (/\.(heic|heif)$/.test(name)) throw new Error("iPhone HEIC photos can't be read. Take a screenshot instead, or share it as JPG.");
  if (isImage(file)) {
    const { data, media } = await shrinkImage(file);
    const today = new Date().toISOString().slice(0, 10);
    const r = await callFn<{ rows: Row[] }>("statement", { image_base64: data, media_type: media, filename: file.name, today });
    if (!r.rows?.length) throw new Error(`No payment could be read from ${file.name}.`);
    return r.rows.map((x) => ({ ...x, from_image: true }));
  }
  if (name.endsWith(".pdf")) {
    const b64 = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(file); });
    const r = await callFn<{ rows: Row[] }>("statement", { pdf_base64: b64, filename: file.name });
    return r.rows;
  }
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return rowsFromTable(XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true }));
}

export async function importRows(rows: Row[], existing: Transaction[], merchants: Merchant[], categories: Category[], filename: string, streams: IncomeSource[] = []) {
  const lines = categories.filter((c) => c.user_id && ["fixed", "savings", "planned", "living"].includes(c.bucket));
  const sysId = (n: string) => categories.find((c) => !c.user_id && c.name === n)?.id ?? null;
  const streamFor = (desc: string, amount: number) => {
    const d = desc.toLowerCase();
    const hit = streams.find((s) => (s.match_hint && d.includes(s.match_hint.toLowerCase())) || (s.kind === "salary" && /salary|\bsal\b|payroll/.test(d)) || (s.kind === "rent" && /\brent\b/.test(d)));
    if (hit) return hit;
    const near = streams.filter((s) => s.amount_monthly > 0 && Math.abs(amount - s.amount_monthly) / s.amount_monthly <= 0.1);
    return near.length === 1 ? near[0] : null;
  };
  const used = new Set<string>();
  let matched = 0, cleared = 0;
  const toAdd: Row[] = [];
  const clearIds: string[] = [];
  const proofIds: string[] = []; // every row the statement confirms: a Quick Add entry stops "waiting for proof"
  for (const r of rows) {
    const hit = existing.find((t) => !used.has(t.id) && t.direction === r.direction && Math.abs(t.amount - r.amount) < 0.5 && Math.abs(daysBetween(t.txn_date, r.date)) <= 2);
    if (hit) {
      used.add(hit.id); matched++;
      if (!hit.id.startsWith("new:")) proofIds.push(hit.id);
      if (hit.needs_sort) { clearIds.push(hit.id); cleared++; }
    } else toAdd.push(r);
  }
  const { data: st } = await sb().from("statements").insert({ file_path: filename, rows_found: rows.length, rows_added: toAdd.length, rows_matched: matched, period_start: rows.map((r) => r.date).sort()[0] ?? null, period_end: rows.map((r) => r.date).sort().slice(-1)[0] ?? null }).select("id").single();
  if (proofIds.length) await sb().from("transactions").update({ cleared_by_statement: true, statement_id: st?.id }).in("id", proofIds);
  const low = (s: string) => s.toLowerCase();
  const inserts = toAdd.map((r) => {
    const m = merchants.find((mm) => low(r.description).includes(low(mm.clean_name)) || mm.aliases.some((a) => a && low(r.description).includes(low(a))));
    const stream = r.direction === "credit" ? streamFor(r.description, r.amount) : null;
    const guess = r.direction === "debit" ? lineFor(parseLine(r.description, r.date).category, lines)?.id ?? null : null;
    const cat = stream ? sysId(stream.kind === "salary" ? "Salary" : "Other income") : m?.default_category_id ?? guess;
    return {
      txn_date: r.date, amount: r.amount, direction: r.direction, merchant_raw: r.description.slice(0, 140), merchant_id: m?.id ?? null,
      category_id: cat, channel: r.channel ?? (/upi/i.test(r.description) ? "upi" : /nach|ecs/i.test(r.description) ? "nach" : /atm/i.test(r.description) ? "atm" : r.from_image ? "other" : "netbanking"),
      income_source_id: stream?.id ?? null,
      source: r.from_image ? "receipt" : "statement", statement_id: st?.id, needs_sort: !cat, confidence: cat ? 0.85 : 0.4,
      source_ref: `st:${r.date}:${r.amount}:${r.description.slice(0, 40)}`,
    };
  });
  for (let i = 0; i < inserts.length; i += 200) {
    const { error } = await sb().from("transactions").upsert(inserts.slice(i, i + 200), { onConflict: "user_id,source_ref", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return { found: rows.length, added: inserts.length, matched, cleared, addedRows: toAdd };
}
