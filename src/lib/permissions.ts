// Browser-safe: no database imports. The Owner decides, per staff member, which of these they may do.
export const PERMISSIONS = {
  "products.view": { label: "See products", help: "Open the product list and product pages in Admin." },
  "products.create": { label: "Add products", help: "Create new products and upload their images." },
  "products.edit": { label: "Edit products", help: "Change names, descriptions, prices, variants and images." },
  "products.archive": { label: "Archive products", help: "Remove a product from the store (it can be restored by editing)." },
  "stock.adjust": { label: "Adjust stock", help: "Add or remove stock for a variant. Every change is recorded." },
  "orders.view": { label: "See orders", help: "Open the order list and order details, including customer contact details." },
  "orders.process": { label: "Process orders", help: "Confirm, process, pack, ship and mark orders delivered." },
  "orders.cancel": { label: "Cancel orders", help: "Cancel orders before they ship, and record failed deliveries. Stock goes back." },
  "returns.review": { label: "Handle customer returns", help: "Approve or reject return requests, record received parcels, start a return for a customer." },
  "refunds.record": { label: "Record refunds", help: "Record that a refund was paid to the customer. This does not send money." },
  "reviews.moderate": { label: "Moderate reviews", help: "Hide customer reviews from the store, or show them again." },
  "payments.verify": { label: "Verify bank payments", help: "Mark a bank transfer as received or rejected." },
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const isPermission = (p: string): p is Permission => p in PERMISSIONS;

type Who = { role: "OWNER" | "STAFF" | "CUSTOMER"; permissions?: string[] };

/** Owner may do everything; staff only what they were given; customers nothing. */
export function can(user: Who | null | undefined, perm: Permission): boolean {
  if (!user) return false;
  if (user.role === "OWNER") return true;
  return user.role === "STAFF" && (user.permissions ?? []).includes(perm);
}
export const canAny = (user: Who | null | undefined, perms: Permission[]) => perms.some((p) => can(user, p));

/** Anything that changes a product needs to see products too. Unknown values are dropped. */
export function normalizePermissions(input: string[]): Permission[] {
  const set = new Set(input.filter(isPermission));
  if (["products.create", "products.edit", "products.archive", "stock.adjust"].some((p) => set.has(p as Permission))) set.add("products.view");
  if (["orders.process", "orders.cancel", "payments.verify", "returns.review", "refunds.record"].some((p) => set.has(p as Permission))) set.add("orders.view");
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}
