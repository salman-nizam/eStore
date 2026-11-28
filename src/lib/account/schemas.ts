import { z } from "zod";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";
import { passwordSchema } from "@/lib/auth/service";

import { PROVINCES } from "@/lib/provinces";
export { PROVINCES };

export const profileSchema = z.object({ name: z.string().trim().min(1, "Name is required").max(100) });

export const contactSchema = z
  .object({
    email: z.string().trim().max(254).default(""),
    mobile: z.string().trim().max(30).default(""),
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.mobile) ctx.addIssue({ code: "custom", path: ["email"], message: "Keep at least an email or a mobile number" });
    if (v.email && !normalizeEmail(v.email)) ctx.addIssue({ code: "custom", path: ["email"], message: "Enter a valid email" });
    if (v.mobile && !normalizeMobile(v.mobile)) ctx.addIssue({ code: "custom", path: ["mobile"], message: "Enter a valid Pakistani mobile number, e.g. 0300 1234567" });
  });

export const passwordChangeSchema = z.object({ currentPassword: z.string().min(1, "Enter your current password").max(128), newPassword: passwordSchema });

export const addressSchema = z.object({
  recipientName: z.string().trim().min(1, "Name is required").max(100),
  mobile: z.string().trim().refine((v) => normalizeMobile(v) !== null, "Enter a valid Pakistani mobile number, e.g. 0300 1234567"),
  province: z.enum(PROVINCES, { message: "Choose a province" }),
  city: z.string().trim().min(1, "City is required").max(80),
  area: z.string().trim().min(1, "Area is required").max(120),
  line1: z.string().trim().min(5, "Enter the street address").max(250),
  postalCode: z.string().trim().max(10).nullish().transform((v) => v || null),
  isDefault: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressSchema>;
