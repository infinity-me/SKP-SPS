/**
 * Pure browser-safe INR integer-paise formatter & strict parser for client components.
 */
export function formatINR(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

/**
 * F-A: Exact INR string -> integer paise parser (NEVER turns blank/invalid into 0!).
 * Accepts explicit "0" / "0.00" (returns 0), rejects "", "   ", negatives, scientific notation,
 * or more than 2 decimal places (returns null).
 */
export function parseInrInputToPaise(raw: string): number | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/,/g, "").replace(/^₹\s*/, "");
  if (!cleaned || !/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [rupeesPart, paisePart = ""] = cleaned.split(".");
  const total = BigInt(rupeesPart) * 100n + BigInt(paisePart.padEnd(2, "0"));
  if (total < 0n || total > 999999999999n) return null;
  return Number(total);
}
