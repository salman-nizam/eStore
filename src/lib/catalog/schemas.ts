import { z } from "zod";

const intNonNeg = z.number().int().min(0);
const optText = z.string().trim().max(5000).nullish().transform((v) => (v ? v : null));

export const variantInput = z
  .object({
    id: z.string().uuid().optional(),
    sku: z.string().trim().min(1, "SKU is required").max(64),
    barcode: z.string().trim().max(64).nullish().transform((v) => v || null),
    label: z.string().trim().min(1, "Label is required").max(100),
    options: z.record(z.string(), z.string()).default({}),
    price: intNonNeg,
    salePrice: intNonNeg.nullish().transform((v) => v ?? null),
    stock: intNonNeg.optional(), // initial stock for NEW variants only; later changes go through stock adjustments
    reorderLevel: intNonNeg.default(0),
    minOrderQty: z.number().int().min(1).default(1),
    weightGrams: intNonNeg.nullish().transform((v) => v ?? null),
    taxRateBps: z.number().int().min(0).max(10000).nullish().transform((v) => v ?? null),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().default(0),
    tiers: z.array(z.object({ minQty: z.number().int().min(2), price: intNonNeg })).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.salePrice !== null && v.salePrice >= v.price) ctx.addIssue({ code: "custom", path: ["salePrice"], message: "Sale price must be lower than the price" });
    const qs = v.tiers.map((t) => t.minQty);
    if (new Set(qs).size !== qs.length) ctx.addIssue({ code: "custom", path: ["tiers"], message: "Each bulk tier needs a different quantity" });
  });

export const productInput = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(200),
    categoryId: z.string().uuid("Choose a category"),
    brand: z.string().trim().max(100).nullish().transform((v) => v || null),
    shortDescription: optText,
    description: optText,
    warrantyMonths: intNonNeg.nullish().transform((v) => v ?? null),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).default("DRAFT"),
    seoTitle: z.string().trim().max(120).nullish().transform((v) => v || null),
    seoDescription: z.string().trim().max(300).nullish().transform((v) => v || null),
    attributes: z.record(z.string(), z.string().trim().max(200)).default({}),
    images: z
      .array(z.object({ url: z.string().trim().refine((u) => /^https?:\/\//.test(u) || u.startsWith("/"), "Use a full http(s) URL or a /path"), alt: z.string().trim().max(200).nullish().transform((v) => v || null) }))
      .max(12)
      .default([]),
    variants: z.array(variantInput).min(1, "Add at least one variant").max(50),
  })
  .superRefine((p, ctx) => {
    const skus = p.variants.map((v) => v.sku.toLowerCase());
    if (new Set(skus).size !== skus.length) ctx.addIssue({ code: "custom", path: ["variants"], message: "SKUs must be unique within a product" });
    if (p.status === "ACTIVE" && !p.variants.some((v) => v.isActive)) ctx.addIssue({ code: "custom", path: ["status"], message: "An active product needs at least one active variant" });
  });

export const stockAdjustInput = z.object({
  delta: z.number().int().refine((n) => n !== 0, "Change cannot be zero"),
  reason: z.enum(["MANUAL_ADJUSTMENT", "CORRECTION", "RETURN_RESTOCK"]).default("MANUAL_ADJUSTMENT"),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
});

export const categoryInput = z.object({
  name: z.string().trim().min(1).max(100),
  parentId: z.string().uuid().nullish().transform((v) => v ?? null),
  imageUrl: z.string().trim().max(500).nullish().transform((v) => v || null),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

export type ProductInput = z.infer<typeof productInput>;
export type VariantInput = z.infer<typeof variantInput>;
