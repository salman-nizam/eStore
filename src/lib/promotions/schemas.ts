import { z } from "zod";
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date").nullable();
const intOrNull = z.number().int().min(1).max(100_000_000).nullable();
export const promoSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  code: z.string().trim().max(40).regex(/^[A-Za-z0-9_-]*$/, "Letters, numbers, - and _ only").nullable().transform((v) => v || null),
  type: z.enum(["PERCENT", "FIXED", "FREE_SHIPPING"]),
  value: z.number().int().min(0).max(100_000_000),
  minOrderAmount: z.number().int().min(0).max(100_000_000).default(0),
  maxDiscount: intOrNull.default(null),
  freeShipping: z.boolean().default(false),
  autoApply: z.boolean().default(false),
  usageLimit: intOrNull.default(null),
  startsAt: date.default(null),
  endsAt: date.default(null),
  isActive: z.boolean().default(true),
}).superRefine((v, ctx) => {
  const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (!v.autoApply && !v.code) bad("code", "Enter a code, or tick “Apply automatically”");
  if (v.type === "PERCENT" && (v.value < 1 || v.value > 100)) bad("value", "Percent must be 1 to 100");
  if (v.type === "FIXED" && v.value < 1) bad("value", "Enter an amount in rupees");
  if (v.startsAt && v.endsAt && v.startsAt > v.endsAt) bad("endsAt", "End date must be after the start date");
});
const link = z.string().trim().max(200).refine((v) => v === "" || (v.startsWith("/") && !v.startsWith("//")) || /^https:\/\//.test(v), "Use a page like /search or an https:// link");
export const bannerItemSchema = z.object({ text: z.string().trim().min(1, "Enter the message").max(160), linkUrl: link.default(""), active: z.boolean().default(true) });
export const bannerSchema = z.object({ enabled: z.boolean(), items: z.array(bannerItemSchema).max(10, "At most 10 messages") })
  .refine((v) => !v.enabled || v.items.some((i) => i.active), { path: ["items"], message: "Add at least one message that is switched on" });
