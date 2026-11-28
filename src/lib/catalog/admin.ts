import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  attributeDefs, attributeValues, auditLogs, brands, categories, inventoryTransactions,
  priceTiers, productImages, products, productVariants,
} from "@/db/schema";
import { ServiceError, isUniqueViolation } from "@/lib/errors";
import { slugify } from "@/lib/slug";
import type { ProductInput, VariantInput } from "./schemas";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Actor = { id: string; ip?: string | null };

async function audit(tx: Tx, actor: Actor, action: string, entity: string, entityId: string, before: unknown, after: unknown) {
  await tx.insert(auditLogs).values({ actorUserId: actor.id, action, entity, entityId, before: before ?? null, after: after ?? null, ip: actor.ip ?? null });
}

async function uniqueSlug(tx: Tx, table: typeof products | typeof categories | typeof brands, base: string, ignoreId?: string) {
  let slug = base;
  for (let n = 2; ; n++) {
    const [hit] = await tx.select({ id: table.id }).from(table).where(eq(table.slug, slug));
    if (!hit || hit.id === ignoreId) return slug;
    slug = `${base}-${n}`;
  }
}

async function upsertBrand(tx: Tx, name: string | null) {
  if (!name) return null;
  const [existing] = await tx.select().from(brands).where(sql`lower(${brands.name}) = lower(${name})`);
  if (existing) return existing.id;
  const [b] = await tx.insert(brands).values({ name, slug: await uniqueSlug(tx, brands, slugify(name)) }).returning({ id: brands.id });
  return b.id;
}

async function writeAttributes(tx: Tx, productId: string, categoryId: string, attrs: Record<string, string>) {
  await tx.delete(attributeValues).where(eq(attributeValues.productId, productId));
  const entries = Object.entries(attrs).filter(([, v]) => v !== "");
  if (!entries.length) return;
  const defs = await tx.select().from(attributeDefs).where(and(inArray(attributeDefs.key, entries.map(([k]) => k)), or(isNull(attributeDefs.categoryId), eq(attributeDefs.categoryId, categoryId))));
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const unknown = entries.filter(([k]) => !byKey.has(k)).map(([k]) => k);
  if (unknown.length) throw new ServiceError(400, `Unknown attribute: ${unknown.join(", ")}`);
  for (const [k, v] of entries) {
    const def = byKey.get(k)!;
    if (def.type === "SELECT" && def.options && !def.options.includes(v)) throw new ServiceError(400, `"${v}" is not a valid option for ${def.label}`);
  }
  await tx.insert(attributeValues).values(entries.map(([k, v]) => {
    const n = Number(v);
    return { productId, attributeId: byKey.get(k)!.id, value: v, valueNum: byKey.get(k)!.type === "NUMBER" && Number.isFinite(n) ? n : null };
  }));
}

async function writeImages(tx: Tx, productId: string, images: ProductInput["images"]) {
  await tx.delete(productImages).where(eq(productImages.productId, productId));
  if (images.length) await tx.insert(productImages).values(images.map((im, i) => ({ productId, url: im.url, alt: im.alt, sortOrder: i })));
}

async function writeTiers(tx: Tx, variantId: string, tiers: VariantInput["tiers"]) {
  await tx.delete(priceTiers).where(eq(priceTiers.variantId, variantId));
  if (tiers.length) await tx.insert(priceTiers).values(tiers.map((t) => ({ variantId, minQty: t.minQty, price: t.price })));
}

async function insertVariant(tx: Tx, productId: string, v: VariantInput, actor: Actor) {
  const { id: _ignored, stock, tiers, ...rest } = v;
  const initial = stock ?? 0;
  const [row] = await tx.insert(productVariants).values({ ...rest, productId, stock: initial }).returning();
  if (initial > 0) {
    await tx.insert(inventoryTransactions).values({ variantId: row.id, delta: initial, stockAfter: initial, reason: "INITIAL_STOCK", actorUserId: actor.id, note: "Initial stock" });
  }
  await writeTiers(tx, row.id, tiers);
  return row;
}

async function assertCategory(tx: Tx, id: string) {
  const [c] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.id, id));
  if (!c) throw new ServiceError(400, "Category not found", { categoryId: "Choose a valid category" });
}

function mapUnique(e: unknown): never {
  if (isUniqueViolation(e)) throw new ServiceError(409, "That SKU is already used by another variant", { variants: "Duplicate SKU" });
  throw e;
}

export async function createProduct(input: ProductInput, actor: Actor) {
  try {
    return await db.transaction(async (tx) => {
      await assertCategory(tx, input.categoryId);
      const brandId = await upsertBrand(tx, input.brand);
      const slug = await uniqueSlug(tx, products, slugify(input.name));
      const { brand: _b, attributes, images, variants, ...fields } = input;
      const [p] = await tx.insert(products).values({ ...fields, slug, brandId }).returning();
      for (const [i, v] of variants.entries()) await insertVariant(tx, p.id, { ...v, sortOrder: v.sortOrder || i }, actor);
      await writeAttributes(tx, p.id, p.categoryId, attributes);
      await writeImages(tx, p.id, images);
      await audit(tx, actor, "product.create", "product", p.id, null, { name: p.name, status: p.status, skus: variants.map((v) => v.sku) });
      return { id: p.id, slug: p.slug };
    });
  } catch (e) {
    return mapUnique(e);
  }
}

export async function updateProduct(id: string, input: ProductInput, actor: Actor) {
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!before) throw new ServiceError(404, "Product not found");
      await assertCategory(tx, input.categoryId);
      const brandId = await upsertBrand(tx, input.brand);
      const { brand: _b, attributes, images, variants, ...fields } = input;
      await tx.update(products).set({ ...fields, brandId }).where(eq(products.id, id));

      const existing = await tx.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.productId, id));
      const owned = new Set(existing.map((e) => e.id));
      for (const [i, v] of variants.entries()) {
        if (v.id) {
          if (!owned.has(v.id)) throw new ServiceError(400, "Variant does not belong to this product");
          const { id: vid, stock: _s, tiers, ...rest } = v;
          await tx.update(productVariants).set({ ...rest, sortOrder: v.sortOrder || i }).where(eq(productVariants.id, vid));
          await writeTiers(tx, vid, tiers);
        } else {
          await insertVariant(tx, id, { ...v, sortOrder: v.sortOrder || i }, actor);
        }
      }
      await writeAttributes(tx, id, input.categoryId, attributes);
      await writeImages(tx, id, images);
      await audit(tx, actor, "product.update", "product", id, { name: before.name, status: before.status, categoryId: before.categoryId }, { name: input.name, status: input.status, categoryId: input.categoryId });
      return { id, slug: before.slug };
    });
  } catch (e) {
    return mapUnique(e);
  }
}

export async function archiveProduct(id: string, actor: Actor) {
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(eq(products.id, id)).for("update");
    if (!p) throw new ServiceError(404, "Product not found");
    await tx.update(products).set({ status: "ARCHIVED" }).where(eq(products.id, id));
    await audit(tx, actor, "product.archive", "product", id, { status: p.status }, { status: "ARCHIVED" });
  });
}

/** Transactional stock change: locks the variant, refuses to go below zero, writes the ledger. */
export async function adjustStock(variantId: string, delta: number, reason: "MANUAL_ADJUSTMENT" | "CORRECTION" | "RETURN_RESTOCK", note: string | null, actor: Actor) {
  return db.transaction(async (tx) => {
    const [v] = await tx.select().from(productVariants).where(eq(productVariants.id, variantId)).for("update");
    if (!v) throw new ServiceError(404, "Variant not found");
    const next = v.stock + delta;
    if (next < 0) throw new ServiceError(409, `Stock cannot go below zero (current stock: ${v.stock})`);
    await tx.update(productVariants).set({ stock: next }).where(eq(productVariants.id, variantId));
    await tx.insert(inventoryTransactions).values({ variantId, delta, stockAfter: next, reason, actorUserId: actor.id, note });
    await audit(tx, actor, "stock.adjust", "variant", variantId, { stock: v.stock }, { stock: next, reason });
    return { stock: next };
  });
}

export async function getProductForAdmin(id: string) {
  return db.query.products.findFirst({
    where: eq(products.id, id),
    with: {
      brand: true,
      variants: { orderBy: (v, { asc }) => [asc(v.sortOrder)], with: { tiers: { orderBy: (t, { asc }) => [asc(t.minQty)] } } },
      images: { orderBy: (i, { asc }) => [asc(i.sortOrder)] },
      attributeValues: { with: { attribute: true } },
    },
  });
}

export async function listProductsForAdmin() {
  return db.execute<{ id: string; name: string; slug: string; status: string; category: string; variants: number; stock: number; low: number }>(sql`
    SELECT p.id, p.name, p.slug, p.status, c.name AS category,
           count(v.id)::int AS variants, coalesce(sum(v.stock),0)::int AS stock,
           count(*) FILTER (WHERE v.is_active AND v.stock <= v.reorder_level)::int AS low
    FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN product_variants v ON v.product_id = p.id
    GROUP BY p.id, c.name ORDER BY p.created_at DESC`).then((r) => r.rows);
}

export async function createCategory(input: { name: string; parentId: string | null; imageUrl: string | null; sortOrder: number; isActive: boolean }, actor: Actor) {
  return db.transaction(async (tx) => {
    if (input.parentId) await assertCategory(tx, input.parentId);
    const slug = await uniqueSlug(tx, categories, slugify(input.name));
    const [c] = await tx.insert(categories).values({ ...input, slug }).returning();
    await audit(tx, actor, "category.create", "category", c.id, null, { name: c.name });
    return c;
  });
}

export async function updateCategory(id: string, input: { name: string; parentId: string | null; imageUrl: string | null; sortOrder: number; isActive: boolean }, actor: Actor) {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(categories).where(eq(categories.id, id)).for("update");
    if (!before) throw new ServiceError(404, "Category not found");
    if (input.parentId === id) throw new ServiceError(400, "A category cannot be its own parent");
    if (input.parentId) await assertCategory(tx, input.parentId);
    const [c] = await tx.update(categories).set(input).where(eq(categories.id, id)).returning();
    await audit(tx, actor, "category.update", "category", id, { name: before.name, isActive: before.isActive }, { name: c.name, isActive: c.isActive });
    return c;
  });
}

import type { AdminCategoryRow } from "./row";
export type { AdminCategoryRow };

/** Every category with whether customers can see it and, if not, why. */
export async function listCategoriesForAdmin(): Promise<AdminCategoryRow[]> {
  const rows = await db.execute<{ id: string; name: string; slug: string; parent_id: string | null; image_url: string | null; is_active: boolean; sort_order: number; own: number }>(sql`
    SELECT c.id, c.name, c.slug, c.parent_id, c.image_url, c.is_active, c.sort_order,
           (SELECT count(*)::int FROM products p WHERE p.category_id = c.id AND p.status = 'ACTIVE') AS own
    FROM categories c ORDER BY c.sort_order, c.name`).then((r) => r.rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const total = (id: string): number => (byId.get(id)?.own ?? 0) + rows.filter((r) => r.parent_id === id).reduce((a, r) => a + total(r.id), 0);
  const activeChain = (id: string | null): boolean => (id === null ? true : (byId.get(id)?.is_active ?? false) && activeChain(byId.get(id)!.parent_id));
  return rows.map((r) => {
    const activeProducts = total(r.id);
    const chain = r.is_active && activeChain(r.parent_id);
    const hiddenReason = !r.is_active ? "Switched off" : !chain ? "Parent category is switched off" : activeProducts === 0 ? "No active products" : null;
    return { id: r.id, name: r.name, slug: r.slug, parentId: r.parent_id, imageUrl: r.image_url, parentName: r.parent_id ? byId.get(r.parent_id)?.name ?? null : null, isActive: r.is_active, sortOrder: r.sort_order, activeProducts, visible: hiddenReason === null, hiddenReason };
  });
}
