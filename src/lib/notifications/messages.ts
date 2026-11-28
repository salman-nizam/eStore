import type { EventKey } from "./events";

export type Payload = {
  storeName: string; name?: string; orderNumber?: string; orderUrl?: string; total?: string; courier?: string; tracking?: string;
  returnCode?: string; amount?: string; customerName?: string; note?: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function body(e: EventKey, p: Payload): { subject: string; lines: string[]; link?: string } {
  const hi = `Hello ${p.name ?? "there"},`;
  const link = p.orderUrl;
  switch (e) {
    case "order.placed": return { subject: `We received your order ${p.orderNumber}`, lines: [hi, `Thank you for your order ${p.orderNumber}. The total is ${p.total}. We will confirm it shortly.`], link };
    case "order.confirmed": return { subject: `Order ${p.orderNumber} is confirmed`, lines: [hi, `Your order ${p.orderNumber} has been confirmed and is being prepared.`], link };
    case "order.shipped": return { subject: `Order ${p.orderNumber} has been shipped`, lines: [hi, `Your order ${p.orderNumber} is on its way with ${p.courier}. Tracking number: ${p.tracking}.`], link };
    case "order.delivered": return { subject: `Order ${p.orderNumber} was delivered`, lines: [hi, `Your order ${p.orderNumber} has been delivered. If something is wrong you can ask for a return from your order page.`], link };
    case "order.cancelled": return { subject: `Order ${p.orderNumber} was cancelled`, lines: [hi, `Your order ${p.orderNumber} has been cancelled.`], link };
    case "payment.verified": return { subject: `Payment received for order ${p.orderNumber}`, lines: [hi, `We have received your bank transfer for order ${p.orderNumber}. Thank you.`], link };
    case "payment.rejected": return { subject: `We could not verify the payment for order ${p.orderNumber}`, lines: [hi, `We could not verify your bank transfer for order ${p.orderNumber}. Please contact us.`], link };
    case "return.approved": return { subject: `Return ${p.returnCode} approved`, lines: [hi, `Your return ${p.returnCode} for order ${p.orderNumber} is approved. Please send the items back at your own cost, using the address on your order page, and quote ${p.returnCode} on the parcel. Your payment is returned within 7 working days after we receive and verify the items.`], link };
    case "return.rejected": return { subject: `Return ${p.returnCode} was not approved`, lines: [hi, `We could not approve your return ${p.returnCode} for order ${p.orderNumber}.${p.note ? ` Reason: ${p.note}` : ""}`], link };
    case "return.received": return { subject: `We received your return ${p.returnCode}`, lines: [hi, `We received the items for return ${p.returnCode}. After verification your payment is returned within 7 working days.`], link };
    case "return.refunded": return { subject: `Refund paid for return ${p.returnCode}`, lines: [hi, `We have paid your refund of ${p.amount} for return ${p.returnCode}.`], link };
    case "owner.new_order": return { subject: `New order ${p.orderNumber} (${p.total})`, lines: [`New order ${p.orderNumber} from ${p.customerName}, total ${p.total}.`], link };
    case "owner.return_requested": return { subject: `Return ${p.returnCode} requested`, lines: [`A return ${p.returnCode} was requested for order ${p.orderNumber}.`], link };
  }
}

export function renderEmail(e: EventKey, p: Payload) {
  const b = body(e, p);
  const text = `${b.lines.join("\n\n")}${b.link ? `\n\nView your order: ${b.link}` : ""}\n\n${p.storeName}`;
  const html = `${b.lines.map((l) => `<p>${esc(l)}</p>`).join("")}${b.link ? `<p><a href="${esc(b.link)}">View your order</a></p>` : ""}<p>${esc(p.storeName)}</p>`;
  return { subject: `${b.subject} | ${p.storeName}`, text, html };
}

/** Values for the WhatsApp template placeholders, in the order listed in EVENTS[e].params. */
export function whatsappParams(e: EventKey, p: Payload): string[] {
  const v = (s?: string) => s ?? "-";
  switch (e) {
    case "order.placed": return [v(p.name), v(p.orderNumber), v(p.total)];
    case "order.shipped": return [v(p.name), v(p.orderNumber), v(p.courier), v(p.tracking)];
    case "return.approved": case "return.rejected": case "return.received": return [v(p.name), v(p.returnCode), v(p.orderNumber)];
    case "return.refunded": return [v(p.name), v(p.returnCode), v(p.amount)];
    case "owner.new_order": return [v(p.orderNumber), v(p.customerName), v(p.total)];
    case "owner.return_requested": return [v(p.returnCode), v(p.orderNumber)];
    default: return [v(p.name), v(p.orderNumber)];
  }
}
