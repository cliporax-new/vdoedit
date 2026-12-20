import { topupSchema } from "./oxapay";

/** Parse decimal USD without accepting exponents or fractional cents. */
export function topupAmountCents(value: string): number | null {
  const cleaned = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [dollars = "0", fraction = ""] = cleaned.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  const parsed = topupSchema.safeParse({ amountCents: cents });
  return parsed.success ? parsed.data.amountCents : null;
}