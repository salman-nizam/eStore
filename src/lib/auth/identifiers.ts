import { z } from "zod";

/** Lower-cased, trimmed email, or null when it is not a plausible address. */
export function normalizeEmail(input: string): string | null {
  const v = input.trim().toLowerCase();
  if (v.length > 254) return null;
  return z.string().email().safeParse(v).success ? v : null;
}

/**
 * Pakistani mobile numbers are stored as 03XXXXXXXXX (11 digits).
 * Accepts 03xx-xxxxxxx, 03xxxxxxxxx, +923xxxxxxxxx, 00923xxxxxxxxx, 923xxxxxxxxx and 3xxxxxxxxx.
 */
export function normalizeMobile(input: string): string | null {
  let d = input.replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("0092")) d = d.slice(4);
  else if (d.startsWith("92")) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  return /^3\d{9}$/.test(d) ? "0" + d : null;
}

export type Identifier = { kind: "email"; value: string } | { kind: "mobile"; value: string };

/** A login identifier is an email if it contains "@", otherwise a mobile number. */
export function parseIdentifier(input: string): Identifier | null {
  if (input.includes("@")) {
    const value = normalizeEmail(input);
    return value ? { kind: "email", value } : null;
  }
  const value = normalizeMobile(input);
  return value ? { kind: "mobile", value } : null;
}
