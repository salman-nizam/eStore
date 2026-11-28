// Browser-safe registry of notification events.
export type EventKey =
  | "order.placed" | "order.confirmed" | "order.shipped" | "order.delivered" | "order.cancelled"
  | "payment.verified" | "payment.rejected"
  | "return.approved" | "return.rejected" | "return.received" | "return.refunded"
  | "owner.new_order" | "owner.return_requested";

export type EventDef = { label: string; audience: "customer" | "owner"; params: string[] };

/** `params` are the WhatsApp template placeholders in order: {{1}}, {{2}}, ... The Owner creates matching templates in Meta. */
export const EVENTS: Record<EventKey, EventDef> = {
  "order.placed": { label: "Order received", audience: "customer", params: ["Customer name", "Order number", "Order total (e.g. Rs. 1,500)"] },
  "order.confirmed": { label: "Order confirmed", audience: "customer", params: ["Customer name", "Order number"] },
  "order.shipped": { label: "Order shipped (with tracking)", audience: "customer", params: ["Customer name", "Order number", "Courier", "Tracking number"] },
  "order.delivered": { label: "Order delivered", audience: "customer", params: ["Customer name", "Order number"] },
  "order.cancelled": { label: "Order cancelled", audience: "customer", params: ["Customer name", "Order number"] },
  "payment.verified": { label: "Bank payment received", audience: "customer", params: ["Customer name", "Order number"] },
  "payment.rejected": { label: "Bank payment could not be verified", audience: "customer", params: ["Customer name", "Order number"] },
  "return.approved": { label: "Return approved", audience: "customer", params: ["Customer name", "Return number", "Order number"] },
  "return.rejected": { label: "Return rejected", audience: "customer", params: ["Customer name", "Return number", "Order number"] },
  "return.received": { label: "Returned items received", audience: "customer", params: ["Customer name", "Return number", "Order number"] },
  "return.refunded": { label: "Refund paid", audience: "customer", params: ["Customer name", "Return number", "Refund amount (e.g. Rs. 450)"] },
  "owner.new_order": { label: "New order (alert to you)", audience: "owner", params: ["Order number", "Customer name", "Order total"] },
  "owner.return_requested": { label: "Return requested (alert to you)", audience: "owner", params: ["Return number", "Order number"] },
};
export const EVENT_KEYS = Object.keys(EVENTS) as EventKey[];

/** 03001234567 -> 923001234567 (the form WhatsApp expects, digits only). */
export const toWhatsAppNumber = (mobile: string) => (/^03\d{9}$/.test(mobile) ? "92" + mobile.slice(1) : mobile.replace(/\D/g, ""));
