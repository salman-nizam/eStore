import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

const TZ = "Asia/Karachi";
const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];

/** "YYYY-MM-DD" in Pakistan time. */
export const pkDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
export const isDay = (s: string | null | undefined): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)));

/** Inclusive Pakistan-time day range -> timestamps for SQL. `to` is exclusive internally (next midnight). */
function range(from: string, to: string) {
  const a = new Date(`${from}T00:00:00+05:00`);
  const b = new Date(new Date(`${to}T00:00:00+05:00`).getTime() + 86_400_000);
  return { a, b };
}
export function normalizeRange(from?: string | null, to?: string | null) {
  const today = pkDate(new Date());
  let t = isDay(to) ? to : today;
  let f = isDay(from) ? from : pkDate(new Date(Date.now() - 29 * 86_400_000));
  if (f > t) [f, t] = [t, f];
  const days = Math.round((Date.parse(t) - Date.parse(f)) / 86_400_000) + 1;
  if (days > 366) f = pkDate(new Date(Date.parse(t) - 365 * 86_400_000));
  return { from: f, to: t };
}

/**
 * Sales figures for a period. "Orders" excludes cancelled ones. "Collected" is money from orders marked paid;
 * refunds are what was recorded as paid back in that period.
 */
export async function salesSummary(from: string, to: string) {
  const { a, b } = range(from, to);
  const [s] = await rows<{ orders: number; value: number; collected: number; discounts: number; shipping: number; avg: number }>(sql`
    SELECT count(*)::int AS orders, coalesce(sum(total),0)::int AS value,
           coalesce(sum(total) FILTER (WHERE payment_status IN ('PAID','REFUNDED')),0)::int AS collected,
           coalesce(sum(discount_total),0)::int AS discounts, coalesce(sum(shipping_total),0)::int AS shipping,
           coalesce(round(avg(total)),0)::int AS avg
    FROM orders WHERE status <> 'CANCELLED' AND created_at >= ${a} AND created_at < ${b}`);
  const [r] = await rows<{ refunded: number; returns: number }>(sql`
    SELECT coalesce(sum(refund_amount) FILTER (WHERE refunded_at >= ${a} AND refunded_at < ${b}),0)::int AS refunded,
           count(*) FILTER (WHERE created_at >= ${a} AND created_at < ${b})::int AS returns
    FROM return_requests`);
  const [c] = await rows<{ cancelled: number }>(sql`SELECT count(*)::int AS cancelled FROM orders WHERE status = 'CANCELLED' AND created_at >= ${a} AND created_at < ${b}`);
  return { ...s, ...r, ...c, net: s.collected - r.refunded };
}

export async function dailySales(from: string, to: string) {
  const { a, b } = range(from, to);
  const found = await rows<{ day: string; orders: number; value: number }>(sql`
    SELECT to_char((created_at AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD') AS day, count(*)::int AS orders, sum(total)::int AS value
    FROM orders WHERE status <> 'CANCELLED' AND created_at >= ${a} AND created_at < ${b} GROUP BY 1`);
  const by = new Map(found.map((r) => [r.day, r]));
  const out: { day: string; orders: number; value: number }[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, orders: by.get(day)?.orders ?? 0, value: by.get(day)?.value ?? 0 });
  }
  return out;
}

export const ordersByStatus = () => rows<{ status: string; n: number }>(sql`SELECT status::text AS status, count(*)::int AS n FROM orders GROUP BY 1 ORDER BY 2 DESC`);

export async function topProducts(from: string, to: string, limit = 10) {
  const { a, b } = range(from, to);
  return rows<{ name: string; units: number; revenue: number }>(sql`
    SELECT oi.product_name AS name, sum(oi.quantity)::int AS units, sum(oi.line_total)::int AS revenue
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.status <> 'CANCELLED' AND o.created_at >= ${a} AND o.created_at < ${b}
    GROUP BY oi.product_name ORDER BY revenue DESC, units DESC LIMIT ${limit}`);
}

/** Things that need a person right now. */
export async function pendingActions() {
  const [r] = await rows<{ pending: number; bank: number; returnsNew: number; returnsReceive: number; refundsDue: number }>(sql`
    SELECT
      (SELECT count(*) FROM orders WHERE status = 'PENDING')::int AS pending,
      (SELECT count(*) FROM orders WHERE payment_method = 'BANK_TRANSFER' AND payment_status = 'PENDING' AND status <> 'CANCELLED')::int AS bank,
      (SELECT count(*) FROM return_requests WHERE status = 'REQUESTED')::int AS "returnsNew",
      (SELECT count(*) FROM return_requests WHERE status = 'APPROVED')::int AS "returnsReceive",
      (SELECT count(*) FROM return_requests WHERE status = 'RECEIVED')::int AS "refundsDue"`);
  return r;
}

export async function lowStock(limit = 20) {
  return rows<{ product: string; label: string; sku: string; stock: number; level: number }>(sql`
    SELECT p.name AS product, v.label, v.sku, v.stock, (CASE WHEN v.reorder_level > 0 THEN v.reorder_level ELSE 5 END)::int AS level
    FROM product_variants v JOIN products p ON p.id = v.product_id
    WHERE p.status = 'ACTIVE' AND v.stock <= (CASE WHEN v.reorder_level > 0 THEN v.reorder_level ELSE 5 END)
    ORDER BY v.stock ASC, p.name LIMIT ${limit}`);
}

// ───────────── CSV ─────────────

/** Spreadsheet programs run cells that start with = + - @ as formulas, so those are defused. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function ordersCsv(from: string, to: string) {
  const { a, b } = range(from, to);
  const data = await rows<Record<string, unknown>>(sql`
    SELECT to_char(o.created_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD HH24:MI') AS placed, o.order_number, o.status::text, o.payment_method::text AS payment_method, o.payment_status::text AS payment_status,
           o.customer_name, o.customer_mobile, o.ship_province, o.ship_city, o.subtotal, o.discount_total, o.shipping_total, o.total,
           (SELECT string_agg(oi.product_name || ' (' || oi.variant_label || ') x' || oi.quantity, '; ' ORDER BY oi.product_name) FROM order_items oi WHERE oi.order_id = o.id) AS items
    FROM orders o WHERE o.created_at >= ${a} AND o.created_at < ${b} ORDER BY o.created_at`);
  const cols = ["placed", "order_number", "status", "payment_method", "payment_status", "customer_name", "customer_mobile", "ship_province", "ship_city", "subtotal", "discount_total", "shipping_total", "total", "items"];
  const head = ["Placed (PKT)", "Order", "Status", "Payment method", "Payment status", "Customer", "Mobile", "Province", "City", "Subtotal", "Discount", "Delivery", "Total", "Items"];
  return "﻿" + [head.join(","), ...data.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n") + "\r\n";
}
