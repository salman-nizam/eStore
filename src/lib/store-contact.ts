import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { addresses, users } from "@/db/schema";

export type ReturnContact = {
  name: string; email: string | null; mobile: string | null;
  address: { recipientName: string; line1: string; area: string; city: string; province: string; postalCode: string | null; mobile: string } | null;
};

/**
 * Where returned parcels are sent: the Owner's default saved address, plus the Owner's email and mobile.
 * Change them from the Owner's own Profile page.
 */
export async function getReturnContact(): Promise<ReturnContact | null> {
  const [owner] = await db.select().from(users).where(eq(users.role, "OWNER")).orderBy(asc(users.createdAt)).limit(1);
  if (!owner) return null;
  const [addr] = await db.select().from(addresses).where(eq(addresses.userId, owner.id)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt)).limit(1);
  return {
    name: owner.name, email: owner.email, mobile: owner.mobile,
    address: addr ? { recipientName: addr.recipientName, line1: addr.line1, area: addr.area, city: addr.city, province: addr.province, postalCode: addr.postalCode, mobile: addr.mobile } : null,
  };
}
