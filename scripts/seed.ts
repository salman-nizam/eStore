import "./load-env";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import * as s from "../src/db/schema";
import { attributes, defaultSettings, outdoorChildren, topCategories } from "../src/db/seed-data";

export async function seed(url: string) {
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema: s });
  await db.transaction(async (tx) => {
    const cats = await tx
      .insert(s.categories)
      .values(topCategories.map((c, i) => ({ ...c, sortOrder: i })))
      .onConflictDoNothing()
      .returning();
    const outdoor = (await tx.query.categories.findFirst({ where: (c, { eq }) => eq(c.slug, "outdoor-lighting") }))!;
    await tx
      .insert(s.categories)
      .values(outdoorChildren.map((c, i) => ({ ...c, parentId: outdoor.id, sortOrder: i })))
      .onConflictDoNothing();
    for (const a of attributes) {
      await tx
        .insert(s.attributeDefs)
        .values({ ...a, options: "options" in a ? [...a.options] : null })
        .onConflictDoNothing();
    }
    for (const [key, value] of Object.entries(defaultSettings)) {
      await tx.insert(s.storeSettings).values({ key, value }).onConflictDoNothing();
    }
    void cats;
  });
  await pool.end();
}

if (process.argv[1]?.endsWith("seed.ts")) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  seed(url).then(() => console.log("seeded")).catch((e) => { console.error(e); process.exit(1); });
}
