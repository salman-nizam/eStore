import { z } from "zod";
import { getSetting } from "@/lib/settings";
import { PROVINCES } from "@/lib/provinces";

export const DEFAULT_STORE_NAME = "Lighting Store";

export type ShippingConfig = { flatRate: number; freeThreshold: number | null; provinceRates: Record<string, number>; couriers: string[]; configured: boolean };
export type BankDetails = { bankName: string; accountTitle: string; accountNumber: string; iban: string; instructions: string };
export type PaymentToggles = { cod: boolean; bankTransfer: boolean };
export type ReturnsConfig = { windowDays: number };
export type StoreSettings = { name: string; shipping: ShippingConfig; bank: BankDetails; payments: PaymentToggles; returns: ReturnsConfig };

export const EMPTY_BANK: BankDetails = { bankName: "", accountTitle: "", accountNumber: "", iban: "", instructions: "" };
export const bankComplete = (b: BankDetails) => Boolean(b.bankName.trim() && b.accountTitle.trim() && b.accountNumber.trim());

const rupees = (label: string, max = 1_000_000) => z.number({ message: `${label} must be a number` }).int(`${label} must be a whole number`).min(0, `${label} cannot be negative`).max(max, `${label} is too large`);
const text = (max: number) => z.string().trim().max(max).default("");

/** What the Owner may save. Prices are whole PKR; empty free-shipping threshold means "never free". */
export const storeSettingsSchema = z
  .object({
    name: z.string().trim().min(1, "Store name is required").max(60, "Store name is too long"),
    shipping: z.object({
      flatRate: rupees("Shipping rate", 100_000),
      freeThreshold: rupees("Free shipping threshold").min(1, "Free shipping threshold must be at least 1").nullable(),
      provinceRates: z.partialRecord(z.enum(PROVINCES), rupees("Province rate", 100_000)).default({}),
      couriers: z.array(z.string().trim().min(1).max(40)).max(15, "At most 15 couriers").default([]),
    }),
    bank: z.object({ bankName: text(80), accountTitle: text(100), accountNumber: text(40), iban: text(40), instructions: text(500) }),
    payments: z.object({ cod: z.boolean(), bankTransfer: z.boolean() }),
    returns: z.object({ windowDays: z.number({ message: "Return window must be a number" }).int("Return window must be a whole number of days").min(1, "Return window must be at least 1 day").max(90, "Return window cannot be more than 90 days") }).default({ windowDays: 7 }),
  })
  .superRefine((v, ctx) => {
    if (v.payments.bankTransfer && !bankComplete(v.bank)) ctx.addIssue({ code: "custom", path: ["bank", "bankName"], message: "Enter bank name, account title and account number before turning bank transfer on" });
    if (!v.payments.cod && !v.payments.bankTransfer) ctx.addIssue({ code: "custom", path: ["payments", "cod"], message: "Keep at least one payment method on" });
  });

export const KEYS = { shipping: "shipping.config", bank: "bank.details", payments: "payments.enabled", name: "store.name", returns: "returns.config" } as const;

export async function getStoreName() {
  return getSetting<string>(KEYS.name, DEFAULT_STORE_NAME);
}

export async function getShippingConfig(): Promise<ShippingConfig> {
  const s = await getSetting<Partial<ShippingConfig> | null>(KEYS.shipping, null);
  return s
    ? { flatRate: s.flatRate ?? 0, freeThreshold: s.freeThreshold ?? null, provinceRates: s.provinceRates ?? {}, couriers: s.couriers ?? [], configured: true }
    : { flatRate: 0, freeThreshold: null, provinceRates: {}, couriers: [], configured: false };
}

export async function getBankDetails(): Promise<BankDetails> {
  return { ...EMPTY_BANK, ...(await getSetting<Partial<BankDetails>>(KEYS.bank, {})) };
}

export async function getPaymentToggles(): Promise<PaymentToggles> {
  return { cod: true, bankTransfer: false, ...(await getSetting<Partial<PaymentToggles>>(KEYS.payments, {})) };
}

/** Methods a customer can pick at checkout. Bank transfer needs complete bank details. */
export async function getPaymentOptions(): Promise<("COD" | "BANK_TRANSFER")[]> {
  const [t, bank] = await Promise.all([getPaymentToggles(), getBankDetails()]);
  return [...(t.cod ? (["COD"] as const) : []), ...(t.bankTransfer && bankComplete(bank) ? (["BANK_TRANSFER"] as const) : [])];
}

export async function getReturnsConfig(): Promise<ReturnsConfig> {
  return { windowDays: 7, ...(await getSetting<Partial<ReturnsConfig>>(KEYS.returns, {})) };
}

export async function getStoreSettings(): Promise<StoreSettings> {
  const [name, shipping, bank, payments, returns] = await Promise.all([getStoreName(), getShippingConfig(), getBankDetails(), getPaymentToggles(), getReturnsConfig()]);
  return { name, shipping, bank, payments, returns };
}
