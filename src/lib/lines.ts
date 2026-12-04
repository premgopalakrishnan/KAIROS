/* Maps a keyword category from the local parser to one of the user's own budget lines. */
import type { Category } from "@/engine/types";

const HINTS: [RegExp, RegExp][] = [
  [/^Groceries$/, /grocer|vegetable|food shop/i],
  [/^Food & Dining$/, /eat|dining|food|restaurant/i],
  [/^(Transport|Fuel)$/, /fuel|transport|travel|commute/i],
  [/^Shopping$/, /shop/i],
  [/^Health$/, /health|medical/i],
  [/^(Entertainment|Subscriptions|Travel|Personal care|Gifts)$/, /entertain|fun|other|leisure|subscri/i],
  [/^Household$/, /maid|help|house/i],
  [/^EMI$/, /emi|loan/i],
  [/^Insurance$/, /insur/i],
  [/^Bills & Utilities$/, /bill|utilit|subscri/i],
  [/^Rent$/, /rent/i],
  [/^Savings & SIP$/, /sip|saving|invest/i],
  [/^Education$/, /school|educat|fees/i],
];

export function lineFor(parsed: string | null, lines: Category[]): Category | null {
  if (!parsed) return null;
  const exact = lines.find((l) => l.name.toLowerCase() === parsed.toLowerCase());
  if (exact) return exact;
  for (const [sys, re] of HINTS) if (sys.test(parsed)) { const hit = lines.find((l) => re.test(l.name)); if (hit) return hit; }
  return null;
}
