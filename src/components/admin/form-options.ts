import { asc } from "drizzle-orm";
import { db } from "@/lib/db";
import { attributeDefs, categories } from "@/db/schema";

export type FormOptions = {
  categories: { id: string; name: string }[];
  attributes: { key: string; label: string; type: string; unit: string | null; options: string[] | null; categoryId: string | null }[];
};

export async function loadFormOptions(): Promise<FormOptions> {
  const [cats, attrs] = await Promise.all([
    db.select({ id: categories.id, name: categories.name, parentId: categories.parentId }).from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
    db.select().from(attributeDefs).orderBy(asc(attributeDefs.sortOrder), asc(attributeDefs.label)),
  ]);
  const name = new Map(cats.map((c) => [c.id, c.name]));
  return {
    categories: cats.map((c) => ({ id: c.id, name: c.parentId ? `${name.get(c.parentId)} › ${c.name}` : c.name })),
    attributes: attrs.map((a) => ({ key: a.key, label: a.label, type: a.type, unit: a.unit, options: a.options, categoryId: a.categoryId })),
  };
}
