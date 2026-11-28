import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { storeSettings } from "@/db/schema";

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(storeSettings).where(eq(storeSettings.key, key));
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.insert(storeSettings).values({ key, value }).onConflictDoUpdate({ target: storeSettings.key, set: { value, updatedAt: new Date() } });
}
