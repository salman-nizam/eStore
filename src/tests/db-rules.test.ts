import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { seed } from "../../scripts/seed";

const URL = process.env.TEST_DATABASE_URL ?? "postgres://store:store@localhost:5432/store_test";
const pool = new Pool({ connectionString: URL });
const db = drizzle(pool, { schema: s });

let n = 0;
const uniq = () => `${Date.now()}-${++n}`;

async function makeVariant(over: Partial<typeof s.productVariants.$inferInsert> = {}) {
  const [cat] = await db.insert(s.categories).values({ name: "C" + uniq(), slug: "c-" + uniq() }).returning();
  const [p] = await db.insert(s.products).values({ categoryId: cat.id, name: "P", slug: "p-" + uniq() }).returning();
  const [v] = await db
    .insert(s.productVariants)
    .values({ productId: p.id, sku: "SKU-" + uniq(), label: "10W", price: 500, stock: 5, ...over })
    .returning();
  return v;
}

async function makeOrder(over: Partial<typeof s.orders.$inferInsert> = {}) {
  const [o] = await db
    .insert(s.orders)
    .values({
      customerName: "A", customerMobile: "03001234567",
      shipProvince: "Punjab", shipCity: "Lahore", shipArea: "X", shipAddress: "1 Road",
      subtotal: 1000, total: 1000, paymentMethod: "COD", idempotencyKey: "idem-" + uniq(),
      ...over,
    })
    .returning();
  return o;
}

const rejects = async (p: Promise<unknown>) => {
  await expect(p).rejects.toThrow();
};

afterAll(() => pool.end());

describe("database rules", () => {
  it("rejects negative stock", async () => {
    const v = await makeVariant();
    await rejects(db.update(s.productVariants).set({ stock: -1 }).where(eq(s.productVariants.id, v.id)));
  });

  it("rejects duplicate SKU", async () => {
    const v = await makeVariant();
    await rejects(db.insert(s.productVariants).values({ productId: v.productId, sku: v.sku, label: "x", price: 1 }));
  });

  it("rejects sale price not below price", async () => {
    await rejects(makeVariant({ price: 100, salePrice: 100 }));
    await makeVariant({ price: 100, salePrice: 90 });
  });

  it("rejects duplicate price tier for same variant and quantity", async () => {
    const v = await makeVariant();
    await db.insert(s.priceTiers).values({ variantId: v.id, minQty: 10, price: 450 });
    await rejects(db.insert(s.priceTiers).values({ variantId: v.id, minQty: 10, price: 440 }));
  });

  it("generates order numbers in LS-YY-NNNNNN format, increasing", async () => {
    const a = await makeOrder();
    const b = await makeOrder();
    expect(a.orderNumber).toMatch(/^LS-\d{2}-\d{6}$/);
    expect(b.orderNumber > a.orderNumber).toBe(true);
  });

  it("enforces idempotency key uniqueness", async () => {
    const o = await makeOrder();
    await rejects(makeOrder({ idempotencyKey: o.idempotencyKey }));
  });

  it("rejects an order whose total does not match its parts", async () => {
    await rejects(makeOrder({ subtotal: 1000, total: 999 }));
  });

  it("rejects percent coupon outside 1-100", async () => {
    await rejects(db.insert(s.coupons).values({ code: "BAD" + uniq(), name: "x", type: "PERCENT", value: 101 }));
    await db.insert(s.coupons).values({ code: "OK" + uniq(), name: "x", type: "PERCENT", value: 30 });
  });

  it("requires a user to have a mobile or email", async () => {
    await rejects(db.insert(s.users).values({ name: "N", passwordHash: "h" }));
    await db.insert(s.users).values({ name: "N", passwordHash: "h", mobile: "0300" + uniq().replace("-", "") });
  });

  it("enforces unique webhook events per provider", async () => {
    const id = "wamid-" + uniq();
    await db.insert(s.webhookEvents).values({ provider: "whatsapp", externalId: id, payload: {} });
    await rejects(db.insert(s.webhookEvents).values({ provider: "whatsapp", externalId: id, payload: {} }));
  });

  it("makes ledgers append-only", async () => {
    const v = await makeVariant();
    const o = await makeOrder();
    const [tx] = await db.insert(s.inventoryTransactions)
      .values({ variantId: v.id, delta: -1, stockAfter: 4, reason: "ORDER_PLACED", orderId: o.id }).returning();
    await rejects(db.update(s.inventoryTransactions).set({ note: "x" }).where(eq(s.inventoryTransactions.id, tx.id)));
    await rejects(db.delete(s.inventoryTransactions).where(eq(s.inventoryTransactions.id, tx.id)));

    const [h] = await db.insert(s.orderStatusHistory).values({ orderId: o.id, toStatus: "PENDING" }).returning();
    await rejects(db.update(s.orderStatusHistory).set({ note: "x" }).where(eq(s.orderStatusHistory.id, h.id)));
    await rejects(db.delete(s.orderStatusHistory).where(eq(s.orderStatusHistory.id, h.id)));

    const [a] = await db.insert(s.auditLogs).values({ action: "t", entity: "t" }).returning();
    await rejects(db.delete(s.auditLogs).where(eq(s.auditLogs.id, a.id)));
  });

  it("does not let a bank transfer be marked PAID without a verifier", async () => {
    const o = await makeOrder({ paymentMethod: "BANK_TRANSFER" });
    await rejects(db.insert(s.payments).values({ orderId: o.id, method: "BANK_TRANSFER", amount: 1000, status: "PAID" }));
  });

  it("seeds idempotently", async () => {
    await seed(URL);
    const c1 = (await db.select().from(s.categories)).length;
    const a1 = (await db.select().from(s.attributeDefs)).length;
    const st1 = (await db.select().from(s.storeSettings)).length;
    await seed(URL);
    expect((await db.select().from(s.categories)).length).toBe(c1);
    expect((await db.select().from(s.attributeDefs)).length).toBe(a1);
    expect((await db.select().from(s.storeSettings)).length).toBe(st1);
    expect(c1).toBeGreaterThanOrEqual(9);
  });
});
