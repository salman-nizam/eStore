import { z } from "zod";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";
import { PROVINCES } from "@/lib/account/schemas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const checkoutSchema = z.object({
  idempotencyKey: z.string().regex(UUID, "Invalid request"),
  name: z.string().trim().min(1, "Name is required").max(100),
  mobile: z.string().trim().refine((v) => normalizeMobile(v) !== null, "Enter a valid Pakistani mobile number, e.g. 0300 1234567"),
  email: z.string().trim().max(254).default("").refine((v) => !v || normalizeEmail(v) !== null, "Enter a valid email"),
  province: z.enum(PROVINCES, { message: "Choose a province" }),
  city: z.string().trim().min(1, "City is required").max(80),
  area: z.string().trim().min(1, "Area is required").max(120),
  line1: z.string().trim().min(5, "Enter the street address").max(250),
  postalCode: z.string().trim().max(10).default(""),
  deliveryNotes: z.string().trim().max(300).default(""),
  paymentMethod: z.enum(["COD", "BANK_TRANSFER"], { message: "Choose a payment method" }),
  saveAddress: z.boolean().default(false),
  whatsappOptIn: z.boolean().default(false),
  couponCode: z.string().trim().max(40).default(""),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;
