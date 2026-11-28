// Browser-safe return constants.
export const RETURN_REASONS = {
  DEFECTIVE: "Defective or not working",
  WRONG_ITEM: "Wrong item received",
  NOT_AS_DESCRIBED: "Not as described",
  DAMAGED_IN_TRANSIT: "Damaged in delivery",
  CHANGED_MIND: "Changed my mind",
  OTHER: "Other",
} as const;
export type ReturnReason = keyof typeof RETURN_REASONS;
export const reasonKeys = Object.keys(RETURN_REASONS) as ReturnReason[];

export type ReturnStatus = "REQUESTED" | "APPROVED" | "REJECTED" | "RECEIVED" | "REFUNDED" | "CANCELLED" | "CLOSED";
export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = {
  REQUESTED: "Waiting for review", APPROVED: "Approved: send the items back", REJECTED: "Rejected", RECEIVED: "Items received, refund pending",
  REFUNDED: "Refunded", CANCELLED: "Cancelled", CLOSED: "Closed without refund",
};
/** Statuses that still hold the items (they cannot be requested again). */
export const ACTIVE_RETURN: ReturnStatus[] = ["REQUESTED", "APPROVED", "RECEIVED", "REFUNDED", "CLOSED"];
export const returnCode = (n: number) => `RT-${n}`;

/** Store policy: the customer pays to send items back; the refund is paid within 7 working days of the store receiving and verifying them. */
export const REFUND_WORKING_DAYS = 7;

/** Adds working days (Monday to Friday; public holidays are not considered). */
export function addWorkingDays(from: Date, days: number): Date {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const w = d.getDay();
    if (w !== 0 && w !== 6) left--;
  }
  return d;
}
