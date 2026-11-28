import type { MetadataRoute } from "next";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { products } from "@/db/schema";
import { getCategoryTree, visibleCategoryIds } from "@/lib/catalog/queries";
import { appUrl } from "@/lib/email/send";

export const dynamic = "force-dynamic";

/** Home, Sale, Return Policy, every visible category and every active product that is in a visible category. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = appUrl();
  const flat = (nodes: Awaited<ReturnType<typeof getCategoryTree>>): { slug: string }[] => nodes.flatMap((n) => [n, ...flat(n.children)]);
  const [tree, ids, rows] = await Promise.all([getCategoryTree(), visibleCategoryIds(), db.select({ slug: products.slug, categoryId: products.categoryId, updatedAt: products.updatedAt }).from(products).where(eq(products.status, "ACTIVE"))]);
  const visible = new Set(ids);
  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/sale`, changeFrequency: "daily", priority: 0.7 },
    { url: `${base}/returns`, changeFrequency: "yearly", priority: 0.2 },
    ...flat(tree).map((c) => ({ url: `${base}/c/${c.slug}`, changeFrequency: "weekly" as const, priority: 0.8 })),
    ...rows.filter((p) => visible.has(p.categoryId)).map((p) => ({ url: `${base}/p/${p.slug}`, lastModified: p.updatedAt, changeFrequency: "weekly" as const, priority: 0.9 })),
  ];
}
