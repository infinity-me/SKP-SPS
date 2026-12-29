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
  const rupees = Number(rupeesPart);
  const paise = Number(paisePart.padEnd(2, "0"));
  if (!Number.isSafeInteger(rupees) || !Number.isSafeInteger(paise)) return null;
  const total = rupees * 100 + paise;
  if (!Number.isSafeInteger(total) || total < 0 || total > 999999999999) return null;
  return total;
}
