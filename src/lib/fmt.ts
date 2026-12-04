export function fmtDate(isoDate: string | null) {
  if (!isoDate) return "—";
  return new Date(isoDate + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
export function fmtDay(isoDate: string) {
  return new Date(isoDate + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}
export function greeting() {
  const h = new Date(Date.now() + 330 * 60_000).getUTCHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** "Arjun Mehta" → "Arjun" */
export const firstName = (full?: string | null) => (full ?? "").trim().split(/\s+/)[0] ?? "";
