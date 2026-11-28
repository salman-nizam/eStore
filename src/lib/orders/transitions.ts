// Browser-safe order status rules.
import type { Permission } from "@/lib/permissions";

export type OrderStatus = "PENDING" | "CONFIRMED" | "PROCESSING" | "PACKED" | "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "RETURNED" | "REFUNDED";

/** Where an order may go next. REFUNDED is only for orders that were actually paid. */
export const NEXT: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["PACKED", "CANCELLED"],
  PACKED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["OUT_FOR_DELIVERY", "DELIVERED", "RETURNED"], // RETURNED here = the courier brought it back undelivered
  OUT_FOR_DELIVERY: ["DELIVERED", "RETURNED"],
  DELIVERED: [], // returns after delivery go through return requests
  CANCELLED: ["REFUNDED"],
  RETURNED: ["REFUNDED"],
  REFUNDED: [],
};

export const ACTION_LABEL: Record<OrderStatus, string> = {
  PENDING: "Pending", CONFIRMED: "Confirm order", PROCESSING: "Start processing", PACKED: "Mark as packed", SHIPPED: "Ship order",
  OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Mark delivered", CANCELLED: "Cancel order", RETURNED: "Courier returned it", REFUNDED: "Record refund",
};

/** Cancelling, returns and refunds need their own permission; everything else is "process". */
export const permissionFor = (to: OrderStatus): Permission => (to === "CANCELLED" || to === "RETURNED" || to === "REFUNDED" ? "orders.cancel" : "orders.process");

export const nextFor = (o: { status: OrderStatus; paymentStatus: string }): OrderStatus[] =>
  NEXT[o.status].filter((to) => to !== "REFUNDED" || o.paymentStatus === "PAID");
