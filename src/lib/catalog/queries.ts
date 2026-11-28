import { and, asc, desc, eq, getTableColumns, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { categories, productImages, productVariants, products } from "@/db/schema";
import type { Filters, Sort } from "./filters";
import { ratingSummaries } from "@/lib/reviews/service";

export type { Sort };

export type CategoryNode = typeof categories.$inferSelect & { children: CategoryNode[]; productCount: number };

/**
 * Categories customers can see: switched on, every ancestor switched on, and holding at least one
 * ACTIVE product (directly or in a visible sub-category).
 */
export async function getCategoryTree(): Promise<CategoryNode[]> {
  const [rows, counts] = await Promise.all([
    db.select().from(categories).where(eq(categories.isActive, true)).orderBy(asc(categories.sortOrder), asc(categories.name)),
    db.select({ categoryId: products.categoryId, n: sql<number>`count(*)::int` }).from(products).where(eq(products.status, "ACTIVE")).groupBy(products.categoryId),
  ]);
  const own = new Map(counts.map((c) => [c.categoryId, c.n]));
  const kids = new Map<string | null, typeof rows>();
  for (const r of rows) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r]);

  const build = (parentId: string | null): CategoryNode[] =>
    (kids.get(parentId) ?? []).flatMap((r) => {
      const children = build(r.id);
      const productCount = (own.get(r.id) ?? 0) + children.reduce((a, c) => a + c.productCount, 0);
      return productCount > 0 ? [{ ...r, children, productCount }] : [];
    });
  return build(null);
}

const flatten = (nodes: CategoryNode[]): CategoryNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

/** A visible category with its parent and the ids of itself plus all visible descendants; null if hidden or unknown. */
export async function getCategoryBySlug(slug: string) {
  const tree = await getCategoryTree();
  const all = flatten(tree);
  const node = all.find((n) => n.slug === slug);
  if (!node) return null;
  const parent = node.parentId ? all.find((n) => n.id === node.parentId) ?? null : null;
  return { ...node, parent, descendantIds: flatten([node]).map((n) => n.id) };
}

const minPriceExpr = sql<number | null>`(select min(coalesce(v.sale_price, v.price)) from product_variants v where v.product_id = products.id and v.is_active)`;
const inStockExpr = sql<boolean>`coalesce((select bool_or(v.stock > 0) from product_variants v where v.product_id = products.id and v.is_active), false)`;
const onSaleExpr = sql<boolean>`coalesce((select bool_or(v.sale_price is not null) from product_variants v where v.product_id = products.id and v.is_active), false)`;

export type ProductCardData = {
  id: string; name: string; slug: string; shortDescription: string | null;
  minPrice: number | null; inStock: boolean; onSale: boolean; imageUrl: string | null; imageAlt: string | null;
  variants: { id: string; label: string; price: number; salePrice: number | null; stock: number; minOrderQty: number }[];
  rating: { avg: number; count: number } | null;
};

export type ListOptions = Partial<Pick<Filters, "q" | "brands" | "attrs" | "inStock" | "minPrice" | "maxPrice">> & {
  categoryIds?: string[]; productIds?: string[]; onSale?: boolean; page?: number; pageSize?: number; sort?: Sort;
};

const list = (items: string[]) => sql.join(items.map((i) => sql`${i}`), sql`, `);
const escapeLike = (t: string) => t.replace(/[\\%_]/g, "\\$&");

/** Ids of categories customers can see (switched on, ancestors on, holding active products). */
export async function visibleCategoryIds(): Promise<string[]> {
  return flatten(await getCategoryTree()).map((n) => n.id);
}

type Skip = { attr?: string; brand?: boolean; price?: boolean };

/** WHERE clause for the storefront listing. `skip` leaves one filter out, for facet counts. All values are bound parameters. */
function buildWhere(o: ListOptions & { visibleIds: string[] }, skip: Skip = {}): SQL {
  const c: SQL[] = [sql`products.status = 'ACTIVE'`];
  const ids = o.categoryIds ?? o.visibleIds;
  c.push(sql`products.category_id in (${list(ids)})`);
  if (o.productIds) c.push(o.productIds.length ? sql`products.id in (${list(o.productIds)})` : sql`false`);

  const terms = (o.q ?? "").split(/\s+/).filter(Boolean).slice(0, 6);
  for (const t of terms) {
    const p = `%${escapeLike(t.slice(0, 50))}%`;
    c.push(sql`(products.name ilike ${p}
      or coalesce(products.short_description, '') ilike ${p}
      or exists (select 1 from brands b where b.id = products.brand_id and b.name ilike ${p})
      or exists (select 1 from categories cat where cat.id = products.category_id and cat.name ilike ${p})
      or exists (select 1 from product_variants v where v.product_id = products.id and v.is_active and (v.sku ilike ${p} or v.label ilike ${p})))`);
  }
  if (!skip.brand && o.brands?.length) c.push(sql`products.brand_id in (select id from brands where slug in (${list(o.brands)}))`);
  for (const [key, values] of Object.entries(o.attrs ?? {})) {
    if (key === skip.attr || !values.length) continue;
    c.push(sql`exists (select 1 from attribute_values av join attribute_defs ad on ad.id = av.attribute_id
      where av.product_id = products.id and ad.key = ${key} and ad.is_filterable and av.value in (${list(values)}))`);
  }
  if (o.onSale) c.push(sql`exists (select 1 from product_variants v where v.product_id = products.id and v.is_active and v.sale_price is not null)`);
  if (o.inStock) c.push(sql`exists (select 1 from product_variants v where v.product_id = products.id and v.is_active and v.stock > 0)`);
  if (!skip.price && (o.minPrice != null || o.maxPrice != null)) {
    const lo = o.minPrice ?? 0;
    const hi = o.maxPrice ?? 2_000_000_000;
    c.push(sql`exists (select 1 from product_variants v where v.product_id = products.id and v.is_active and coalesce(v.sale_price, v.price) between ${lo} and ${hi})`);
  }
  return sql.join(c, sql` and `);
}

export async function listProducts(opts: ListOptions = {}) {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(60, Math.max(1, opts.pageSize ?? 24));
  const visibleIds = await visibleCategoryIds();
  if (visibleIds.length === 0 || opts.categoryIds?.length === 0) return { items: [] as ProductCardData[], total: 0, page, pageSize, pages: 1 };
  const where = buildWhere({ ...opts, visibleIds });

  const q = (opts.q ?? "").trim();
  const like = escapeLike(q);
  const relevance = sql`case when lower(products.name) = lower(${q}) then 0 when products.name ilike ${like + "%"} then 1 when products.name ilike ${"%" + like + "%"} then 2 else 3 end`;
  const sort = opts.sort ?? (q ? "relevance" : "newest");
  const order = {
    relevance: q ? [relevance, desc(products.soldCount), desc(products.createdAt)] : [desc(products.createdAt)],
    newest: [desc(products.createdAt)],
    popular: [desc(products.soldCount), desc(products.createdAt)],
    price_asc: [sql`${minPriceExpr} asc nulls last`, desc(products.createdAt)],
    price_desc: [sql`${minPriceExpr} desc nulls last`, desc(products.createdAt)],
  }[sort];

  const [rows, [{ total }]] = await Promise.all([
    db.select({ ...getTableColumns(products), minPrice: minPriceExpr, inStock: inStockExpr, onSale: onSaleExpr })
      .from(products).where(where).orderBy(...order).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(products).where(where),
  ]);

  const imgs = rows.length
    ? await db.select().from(productImages).where(inArray(productImages.productId, rows.map((r) => r.id))).orderBy(asc(productImages.sortOrder))
    : [];
  const firstImg = new Map<string, (typeof imgs)[number]>();
  for (const i of imgs) if (!firstImg.has(i.productId)) firstImg.set(i.productId, i);

  const [vars, ratings] = await Promise.all([
    rows.length ? db.select({ productId: productVariants.productId, id: productVariants.id, label: productVariants.label, price: productVariants.price, salePrice: productVariants.salePrice, stock: productVariants.stock, minOrderQty: productVariants.minOrderQty })
      .from(productVariants).where(and(inArray(productVariants.productId, rows.map((r) => r.id)), eq(productVariants.isActive, true))).orderBy(asc(productVariants.sortOrder), asc(productVariants.price)) : [],
    ratingSummaries(rows.map((r) => r.id)),
  ]);
  const items: ProductCardData[] = rows.map((r) => ({
    variants: vars.filter((v) => v.productId === r.id).map(({ productId: _p, ...v }) => v), rating: ratings.get(r.id) ?? null,
    id: r.id, name: r.name, slug: r.slug, shortDescription: r.shortDescription,
    minPrice: r.minPrice, inStock: r.inStock, onSale: r.onSale,
    imageUrl: firstImg.get(r.id)?.url ?? null, imageAlt: firstImg.get(r.id)?.alt ?? null,
  }));
  return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export type Facets = {
  attributes: { key: string; label: string; unit: string | null; values: { value: string; count: number }[] }[];
  brands: { slug: string; name: string; count: number }[];
  price: { min: number; max: number } | null;
};

/**
 * Filter options for the current listing. Each group is counted with the OTHER filters applied
 * but not its own, so choosing "9" under Wattage still shows the other wattages you could switch to.
 */
export async function getFacets(opts: ListOptions = {}): Promise<Facets> {
  const visibleIds = await visibleCategoryIds();
  if (visibleIds.length === 0 || opts.categoryIds?.length === 0) return { attributes: [], brands: [], price: null };
  const base = { ...opts, visibleIds };

  const defs = await db.execute<{ key: string; label: string; unit: string | null; type: string; options: string[] | null }>(
    sql`select key, label, unit, type, options from attribute_defs where is_filterable order by sort_order, label`,
  ).then((r) => r.rows);

  const attributes = (
    await Promise.all(
      defs.map(async (d) => {
        const rows = await db.execute<{ value: string; value_num: number | null; n: number }>(sql`
          select av.value, min(av.value_num) as value_num, count(distinct av.product_id)::int as n
          from attribute_values av join attribute_defs ad on ad.id = av.attribute_id join products on products.id = av.product_id
          where ad.key = ${d.key} and ${buildWhere(base, { attr: d.key })}
          group by av.value`).then((r) => r.rows);
        const sorted = [...rows].sort((a, b) =>
          d.type === "NUMBER" && a.value_num !== null && b.value_num !== null ? a.value_num - b.value_num
          : d.options ? d.options.indexOf(a.value) - d.options.indexOf(b.value) : a.value.localeCompare(b.value));
        return { key: d.key, label: d.label, unit: d.unit, values: sorted.map((r) => ({ value: r.value, count: r.n })) };
      }),
    )
  ).filter((a) => a.values.length > 0);

  const brands = await db.execute<{ slug: string; name: string; n: number }>(sql`
    select b.slug, b.name, count(*)::int as n from products join brands b on b.id = products.brand_id
    where ${buildWhere(base, { brand: true })} group by b.slug, b.name order by b.name`).then((r) => r.rows);

  const [pr] = await db.execute<{ lo: number | null; hi: number | null }>(sql`
    select min(coalesce(v.sale_price, v.price)) as lo, max(coalesce(v.sale_price, v.price)) as hi
    from product_variants v join products on products.id = v.product_id
    where v.is_active and ${buildWhere(base, { price: true })}`).then((r) => r.rows);

  return {
    attributes,
    brands: brands.map((b) => ({ slug: b.slug, name: b.name, count: b.n })),
    price: pr && pr.lo !== null && pr.hi !== null ? { min: pr.lo, max: pr.hi } : null,
  };
}

export async function getProductBySlug(slug: string) {
  const product = await db.query.products.findFirst({
    where: and(eq(products.slug, slug), eq(products.status, "ACTIVE")),
    with: {
      category: true,
      brand: true,
      variants: { where: (v, { eq }) => eq(v.isActive, true), orderBy: (v, { asc }) => [asc(v.sortOrder), asc(v.price)], with: { tiers: { orderBy: (t, { asc }) => [asc(t.minQty)] } } },
      images: { orderBy: (i, { asc }) => [asc(i.sortOrder)] },
      attributeValues: { with: { attribute: true } },
    },
  });
  if (!product) return null;
  // A product in a switched-off or empty category is hidden along with it.
  return (await visibleCategoryIds()).includes(product.categoryId) ? product : null;
}
