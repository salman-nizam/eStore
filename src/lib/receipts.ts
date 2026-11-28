import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { orders, payments, returnRequests } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import { NAME_RE, uploadDir } from "@/lib/uploads";
import { stat } from "fs/promises";
import path from "path";

/** Receipts are kept in their own private folder and are only served to staff and to the customer who owns the order. */
export const RECEIPT_DIR = "receipts";

/** A receipt name sent by the browser is accepted only if it looks like one of ours and the file exists. */
export async function checkReceiptName(name: string | null | undefined): Promise<string | null> {
  if (!name) return null;
  if (!NAME_RE.test(name)) throw new ServiceError(400, "Invalid receipt file", { receipt: "Invalid file" });
  try { await stat(path.join(uploadDir(), RECEIPT_DIR, name)); } catch { throw new ServiceError(400, "Upload the receipt again", { receipt: "File not found" }); }
  return name;
}

/** The order a receipt belongs to, or null if no payment or refund uses it (an unattached upload is never served). */
export async function orderOfReceipt(name: string) {
  const [p] = await db.select({ o: payments.orderId }).from(payments).where(eq(payments.receiptFile, name));
  const [r] = p ? [] : await db.select({ o: returnRequests.orderId }).from(returnRequests).where(eq(returnRequests.refundReceiptFile, name));
  const id = p?.o ?? r?.o;
  if (!id) return null;
  return (await db.select().from(orders).where(eq(orders.id, id)))[0] ?? null;
}
