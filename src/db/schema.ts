/**
 * Database schema for the lighting store.
 *
 * - Money is stored as whole PKR rupees (integer).
 * - Business rules are enforced in the database: CHECK constraints below, plus
 *   triggers and search indexes in the hand-written SQL migrations.
 */
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ───────────── Enums ─────────────

export const roleEnum = pgEnum("role", ["OWNER", "STAFF", "CUSTOMER"]);
export const userStatusEnum = pgEnum("user_status", ["ACTIVE", "DISABLED"]);
export const productStatusEnum = pgEnum("product_status", ["DRAFT", "ACTIVE", "ARCHIVED"]);
export const attributeTypeEnum = pgEnum("attribute_type", ["TEXT", "NUMBER", "SELECT", "BOOLEAN"]);
export const paymentMethodEnum = pgEnum("payment_method", [
  "COD",
  "BANK_TRANSFER",
  "CARD",
  "JAZZCASH",
  "EASYPAISA",
]);
export const paymentStatusEnum = pgEnum("payment_status", ["PENDING", "PAID", "FAILED", "REFUNDED"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "PACKED",
  "SHIPPED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
  "RETURNED",
  "REFUNDED",
]);
export const whatsappStateEnum = pgEnum("whatsapp_state", [
  "NOT_APPLICABLE",
  "REQUEST_PENDING",
  "REQUEST_SENT",
  "CONFIRMED_BY_CUSTOMER",
  "CANCELLED_BY_CUSTOMER",
  "SEND_FAILED",
]);
export const returnStatusEnum = pgEnum("return_status", ["REQUESTED", "APPROVED", "REJECTED", "RECEIVED", "REFUNDED", "CANCELLED", "CLOSED"]);
export const couponTypeEnum = pgEnum("coupon_type", ["PERCENT", "FIXED", "FREE_SHIPPING"]);
export const inventoryReasonEnum = pgEnum("inventory_reason", [
  "INITIAL_STOCK",
  "ORDER_PLACED",
  "ORDER_CANCELLED",
  "RETURN_RESTOCK",
  "MANUAL_ADJUSTMENT",
  "CORRECTION",
]);
export const notificationChannelEnum = pgEnum("notification_channel", ["EMAIL", "WHATSAPP"]);
export const notificationStatusEnum = pgEnum("notification_status", [
  "PENDING",
  "SENT",
  "FAILED",
  "SKIPPED",
]);

// ───────────── Identity ─────────────

export const users = pgTable(
  "users",
  {
    id: id(),
    role: roleEnum("role").notNull().default("CUSTOMER"),
    name: text("name").notNull(),
    mobile: text("mobile"),
    email: text("email"),
    passwordHash: text("password_hash").notNull(),
    status: userStatusEnum("status").notNull().default("ACTIVE"),
    /** What a STAFF member may do (see src/lib/permissions.ts). The Owner always has everything. */
    permissions: text("permissions").array().notNull().default(sql`ARRAY[]::text[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_mobile_key").on(t.mobile),
    uniqueIndex("users_email_key").on(t.email),
    index("users_role_idx").on(t.role),
    check("users_contact_present", sql`${t.mobile} IS NOT NULL OR ${t.email} IS NOT NULL`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(), // SHA-256 of the random session token
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("password_reset_token_hash_key").on(t.tokenHash), index("password_reset_user_idx").on(t.userId)],
);

export const addresses = pgTable(
  "addresses",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    recipientName: text("recipient_name").notNull(),
    mobile: text("mobile").notNull(),
    province: text("province").notNull(),
    city: text("city").notNull(),
    area: text("area").notNull(),
    line1: text("line1").notNull(),
    postalCode: text("postal_code"),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("addresses_user_idx").on(t.userId),
    // At most one default address per customer.
    uniqueIndex("addresses_one_default_per_user").on(t.userId).where(sql`${t.isDefault}`),
  ],
);

// ───────────── Catalog ─────────────

export const categories = pgTable(
  "categories",
  {
    id: id(),
    parentId: uuid("parent_id").references((): any => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    imageUrl: text("image_url"),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("categories_slug_key").on(t.slug), index("categories_parent_idx").on(t.parentId)],
);

export const brands = pgTable(
  "brands",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("brands_name_key").on(t.name), uniqueIndex("brands_slug_key").on(t.slug)],
);

export const attributeDefs = pgTable(
  "attribute_defs",
  {
    id: id(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: attributeTypeEnum("type").notNull().default("TEXT"),
    unit: text("unit"),
    options: jsonb("options").$type<string[] | null>(),
    isFilterable: boolean("is_filterable").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    // A key is unique per category; NULLS NOT DISTINCT also keeps global keys unique.
    uniqueIndex("attribute_defs_category_key").on(t.categoryId, t.key).where(sql`${t.categoryId} IS NOT NULL`),
    uniqueIndex("attribute_defs_global_key").on(t.key).where(sql`${t.categoryId} IS NULL`),
    index("attribute_defs_category_idx").on(t.categoryId),
  ],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    categoryId: uuid("category_id").notNull().references(() => categories.id, { onDelete: "restrict" }),
    brandId: uuid("brand_id").references(() => brands.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    shortDescription: text("short_description"),
    description: text("description"),
    warrantyMonths: integer("warranty_months"),
    status: productStatusEnum("status").notNull().default("DRAFT"),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    soldCount: integer("sold_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("products_slug_key").on(t.slug),
    index("products_category_status_idx").on(t.categoryId, t.status),
    index("products_brand_idx").on(t.brandId),
    index("products_status_created_idx").on(t.status, t.createdAt),
    index("products_status_sold_idx").on(t.status, t.soldCount),
    check("products_warranty_nonneg", sql`${t.warrantyMonths} IS NULL OR ${t.warrantyMonths} >= 0`),
  ],
);

export const attributeValues = pgTable(
  "attribute_values",
  {
    id: id(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    attributeId: uuid("attribute_id").notNull().references(() => attributeDefs.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    valueNum: real("value_num"),
  },
  (t) => [
    uniqueIndex("attribute_values_product_attr_key").on(t.productId, t.attributeId),
    index("attribute_values_attr_value_idx").on(t.attributeId, t.value),
  ],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: id(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    label: text("label").notNull(),
    options: jsonb("options").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    price: integer("price").notNull(),
    salePrice: integer("sale_price"),
    stock: integer("stock").notNull().default(0),
    reorderLevel: integer("reorder_level").notNull().default(0),
    minOrderQty: integer("min_order_qty").notNull().default(1),
    weightGrams: integer("weight_grams"),
    taxRateBps: integer("tax_rate_bps"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("product_variants_sku_key").on(t.sku),
    index("product_variants_product_idx").on(t.productId),
    index("product_variants_stock_idx").on(t.stock),
    check("variants_stock_nonneg", sql`${t.stock} >= 0`),
    check("variants_price_nonneg", sql`${t.price} >= 0`),
    check("variants_sale_below_price", sql`${t.salePrice} IS NULL OR (${t.salePrice} >= 0 AND ${t.salePrice} < ${t.price})`),
    check("variants_min_qty_positive", sql`${t.minOrderQty} >= 1`),
    check("variants_reorder_nonneg", sql`${t.reorderLevel} >= 0`),
    check("variants_tax_range", sql`${t.taxRateBps} IS NULL OR (${t.taxRateBps} >= 0 AND ${t.taxRateBps} <= 10000)`),
  ],
);

export const priceTiers = pgTable(
  "price_tiers",
  {
    id: id(),
    variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
    minQty: integer("min_qty").notNull(),
    price: integer("price").notNull(),
  },
  (t) => [
    uniqueIndex("price_tiers_variant_qty_key").on(t.variantId, t.minQty),
    check("price_tiers_qty_min", sql`${t.minQty} >= 2`),
    check("price_tiers_price_nonneg", sql`${t.price} >= 0`),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: id(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    alt: text("alt"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("product_images_product_sort_idx").on(t.productId, t.sortOrder)],
);

// ───────────── Cart and wishlist ─────────────

export const carts = pgTable(
  "carts",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestToken: text("guest_token"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("carts_guest_token_key").on(t.guestToken),
    index("carts_user_idx").on(t.userId),
    // One cart per signed-in customer.
    uniqueIndex("carts_one_per_user").on(t.userId).where(sql`${t.userId} IS NOT NULL`),
    index("carts_updated_idx").on(t.updatedAt),
    check("carts_owner_present", sql`${t.userId} IS NOT NULL OR ${t.guestToken} IS NOT NULL`),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: id(),
    cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("cart_items_cart_variant_key").on(t.cartId, t.variantId),
    check("cart_items_qty_positive", sql`${t.quantity} > 0`),
  ],
);

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("wishlist_user_product_key").on(t.userId, t.productId)],
);

export const productReviews = pgTable(
  "product_reviews",
  {
    id: id(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body").notNull(),
    isHidden: boolean("is_hidden").notNull().default(false),
    hiddenById: uuid("hidden_by_id").references(() => users.id, { onDelete: "set null" }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    hiddenReason: text("hidden_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("product_reviews_user_product_key").on(t.userId, t.productId),
    index("product_reviews_product_idx").on(t.productId, t.isHidden, t.createdAt),
    check("product_reviews_rating_range", sql`${t.rating} BETWEEN 1 AND 5`),
  ],
);

// ───────────── Promotions ─────────────

/** Typed coupon codes (code set) and automatic promotions (autoApply, code null). */
export const coupons = pgTable(
  "coupons",
  {
    id: id(),
    code: text("code"),
    name: text("name").notNull(),
    type: couponTypeEnum("type").notNull(),
    value: integer("value").notNull().default(0),
    minOrderAmount: integer("min_order_amount").notNull().default(0),
    maxDiscount: integer("max_discount"),
    freeShipping: boolean("free_shipping").notNull().default(false),
    autoApply: boolean("auto_apply").notNull().default(false),
    usageLimit: integer("usage_limit"),
    usedCount: integer("used_count").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("coupons_code_key").on(t.code),
    index("coupons_auto_idx").on(t.autoApply, t.isActive),
    check("coupons_percent_range", sql`${t.type} <> 'PERCENT' OR (${t.value} BETWEEN 1 AND 100)`),
    check("coupons_fixed_positive", sql`${t.type} <> 'FIXED' OR ${t.value} > 0`),
    check("coupons_min_nonneg", sql`${t.minOrderAmount} >= 0`),
    check("coupons_used_nonneg", sql`${t.usedCount} >= 0`),
    check("coupons_code_or_auto", sql`${t.code} IS NOT NULL OR ${t.autoApply}`),
    check("coupons_dates_order", sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.startsAt} < ${t.endsAt}`),
  ],
);

// ───────────── Orders ─────────────

export const orders = pgTable(
  "orders",
  {
    id: id(),
    orderNumber: text("order_number").notNull().default(sql`next_order_number()`),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    customerName: text("customer_name").notNull(),
    customerMobile: text("customer_mobile").notNull(),
    customerEmail: text("customer_email"),
    shipProvince: text("ship_province").notNull(),
    shipCity: text("ship_city").notNull(),
    shipArea: text("ship_area").notNull(),
    shipAddress: text("ship_address").notNull(),
    shipPostalCode: text("ship_postal_code"),
    deliveryNotes: text("delivery_notes"),
    internalNotes: text("internal_notes"),
    subtotal: integer("subtotal").notNull(),
    discountTotal: integer("discount_total").notNull().default(0),
    shippingTotal: integer("shipping_total").notNull().default(0),
    taxTotal: integer("tax_total").notNull().default(0),
    total: integer("total").notNull(),
    couponId: uuid("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    paymentStatus: paymentStatusEnum("payment_status").notNull().default("PENDING"),
    status: orderStatusEnum("status").notNull().default("PENDING"),
    idempotencyKey: text("idempotency_key").notNull(),
    whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(false),
    whatsappState: whatsappStateEnum("whatsapp_state").notNull().default("NOT_APPLICABLE"),
    whatsappSentAt: timestamp("whatsapp_sent_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("orders_number_key").on(t.orderNumber),
    uniqueIndex("orders_idempotency_key").on(t.idempotencyKey),
    index("orders_user_idx").on(t.userId),
    index("orders_status_created_idx").on(t.status, t.createdAt),
    index("orders_payment_status_idx").on(t.paymentStatus),
    index("orders_mobile_idx").on(t.customerMobile),
    index("orders_created_idx").on(t.createdAt),
    index("orders_whatsapp_idx").on(t.whatsappState, t.createdAt),
    check("orders_amounts_nonneg", sql`${t.subtotal} >= 0 AND ${t.discountTotal} >= 0 AND ${t.shippingTotal} >= 0 AND ${t.taxTotal} >= 0 AND ${t.total} >= 0`),
    check("orders_total_matches", sql`${t.total} = ${t.subtotal} - ${t.discountTotal} + ${t.shippingTotal} + ${t.taxTotal}`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull(),
    sku: text("sku").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    taxAmount: integer("tax_amount").notNull().default(0),
    lineTotal: integer("line_total").notNull(),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    index("order_items_variant_idx").on(t.variantId),
    check("order_items_qty_positive", sql`${t.quantity} > 0`),
    check("order_items_amounts_nonneg", sql`${t.unitPrice} >= 0 AND ${t.taxAmount} >= 0 AND ${t.lineTotal} >= 0`),
  ],
);

export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatusEnum("from_status"),
    toStatus: orderStatusEnum("to_status").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId, t.createdAt)],
);

export const returnRequests = pgTable(
  "return_requests",
  {
    id: id(),
    number: integer("number").notNull().default(sql`nextval('return_number_seq')`),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    initiatedBy: text("initiated_by").notNull().default("CUSTOMER"),
    requestedById: uuid("requested_by_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    details: text("details"),
    status: returnStatusEnum("status").notNull().default("REQUESTED"),
    staffNote: text("staff_note"),
    decidedById: uuid("decided_by_id").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    receivedById: uuid("received_by_id").references(() => users.id, { onDelete: "set null" }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    restocked: boolean("restocked").notNull().default(false),
    refundAmount: integer("refund_amount"),
    refundMethod: text("refund_method"),
    refundReference: text("refund_reference"),
    refundReceiptFile: text("refund_receipt_file"),
    refundedById: uuid("refunded_by_id").references(() => users.id, { onDelete: "set null" }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("return_requests_number_key").on(t.number),
    index("return_requests_order_idx").on(t.orderId),
    index("return_requests_status_idx").on(t.status, t.createdAt),
    check("return_refund_nonneg", sql`${t.refundAmount} IS NULL OR ${t.refundAmount} >= 0`),
    check("return_refunded_has_amount", sql`${t.status} <> 'REFUNDED' OR ${t.refundAmount} IS NOT NULL`),
  ],
);

export const returnItems = pgTable(
  "return_items",
  {
    id: id(),
    returnId: uuid("return_id").notNull().references(() => returnRequests.id, { onDelete: "cascade" }),
    orderItemId: uuid("order_item_id").notNull().references(() => orderItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    uniqueIndex("return_items_unique").on(t.returnId, t.orderItemId),
    check("return_items_qty_positive", sql`${t.quantity} > 0`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    method: paymentMethodEnum("method").notNull(),
    amount: integer("amount").notNull(),
    status: paymentStatusEnum("status").notNull().default("PENDING"),
    providerRef: text("provider_ref"),
    bankReference: text("bank_reference"),
    receiptFile: text("receipt_file"),
    verifiedById: uuid("verified_by_id").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_provider_ref_key").on(t.providerRef),
    index("payments_order_idx").on(t.orderId),
    check("payments_amount_nonneg", sql`${t.amount} >= 0`),
    // A manual payment may only be PAID once someone has verified it.
    check("payments_paid_needs_verifier", sql`${t.status} <> 'PAID' OR ${t.method} NOT IN ('BANK_TRANSFER') OR ${t.verifiedById} IS NOT NULL`),
  ],
);

export const shipments = pgTable(
  "shipments",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    courier: text("courier").notNull(),
    trackingNumber: text("tracking_number").notNull(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("shipments_order_idx").on(t.orderId), index("shipments_tracking_idx").on(t.trackingNumber)],
);

// ───────────── Stock ledger ─────────────

export const inventoryTransactions = pgTable(
  "inventory_transactions",
  {
    id: id(),
    variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "restrict" }),
    delta: integer("delta").notNull(),
    stockAfter: integer("stock_after").notNull(),
    reason: inventoryReasonEnum("reason").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("inventory_tx_variant_idx").on(t.variantId, t.createdAt),
    index("inventory_tx_order_idx").on(t.orderId),
    check("inventory_tx_after_nonneg", sql`${t.stockAfter} >= 0`),
    check("inventory_tx_delta_nonzero", sql`${t.delta} <> 0`),
  ],
);

// ───────────── Notifications, settings, audit ─────────────

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    channel: notificationChannelEnum("channel").notNull(),
    recipient: text("recipient").notNull(),
    template: text("template").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: notificationStatusEnum("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    providerMessageId: text("provider_message_id"),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_status_run_idx").on(t.status, t.runAfter),
    index("notifications_order_idx").on(t.orderId),
    index("notifications_provider_msg_idx").on(t.providerMessageId),
  ],
);

export const storeSettings = pgTable("store_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: updatedAt(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_entity_idx").on(t.entity, t.entityId),
    index("audit_logs_actor_idx").on(t.actorUserId, t.createdAt),
    index("audit_logs_created_idx").on(t.createdAt),
  ],
);

// ───────────── Platform tables ─────────────

export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});

/** One row per distinct error (same place, same kind). Each time it happens again the count goes up; the full stream is in the server log. */
export const errorLogs = pgTable(
  "error_logs",
  {
    id: id(),
    fingerprint: text("fingerprint").notNull(),
    source: text("source").notNull(), // api | page | job | webhook | client | process
    route: text("route"),
    method: text("method"),
    name: text("name").notNull(),
    message: text("message").notNull(),
    stack: text("stack"),
    count: integer("count").notNull().default(1),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastAlertedAt: timestamp("last_alerted_at", { withTimezone: true }),
    status: text("status").notNull().default("OPEN"), // OPEN | RESOLVED
    resolvedById: uuid("resolved_by_id").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("error_logs_fingerprint_key").on(t.fingerprint), index("error_logs_last_seen_idx").on(t.lastSeenAt)],
);

/** Idempotent processing for webhooks (payment gateways, WhatsApp replies). */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("webhook_events_provider_external_key").on(t.provider, t.externalId)],
);

// ───────────── Relations (for relational queries) ─────────────

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  parent: one(categories, { fields: [categories.parentId], references: [categories.id], relationName: "tree" }),
  children: many(categories, { relationName: "tree" }),
  products: many(products),
  attributes: many(attributeDefs),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
  brand: one(brands, { fields: [products.brandId], references: [brands.id] }),
  variants: many(productVariants),
  images: many(productImages),
  attributeValues: many(attributeValues),
}));

export const variantsRelations = relations(productVariants, ({ one, many }) => ({
  product: one(products, { fields: [productVariants.productId], references: [products.id] }),
  tiers: many(priceTiers),
  images: many(productImages),
}));

export const priceTiersRelations = relations(priceTiers, ({ one }) => ({
  variant: one(productVariants, { fields: [priceTiers.variantId], references: [productVariants.id] }),
}));

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, { fields: [productImages.productId], references: [products.id] }),
  variant: one(productVariants, { fields: [productImages.variantId], references: [productVariants.id] }),
}));

export const attributeValuesRelations = relations(attributeValues, ({ one }) => ({
  product: one(products, { fields: [attributeValues.productId], references: [products.id] }),
  attribute: one(attributeDefs, { fields: [attributeValues.attributeId], references: [attributeDefs.id] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  coupon: one(coupons, { fields: [orders.couponId], references: [coupons.id] }),
  items: many(orderItems),
  history: many(orderStatusHistory),
  payments: many(payments),
  shipments: many(shipments),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  variant: one(productVariants, { fields: [orderItems.variantId], references: [productVariants.id] }),
}));

export const orderStatusHistoryRelations = relations(orderStatusHistory, ({ one }) => ({
  order: one(orders, { fields: [orderStatusHistory.orderId], references: [orders.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, { fields: [payments.orderId], references: [orders.id] }),
}));

export const shipmentsRelations = relations(shipments, ({ one }) => ({
  order: one(orders, { fields: [shipments.orderId], references: [orders.id] }),
}));

export const cartsRelations = relations(carts, ({ many }) => ({ items: many(cartItems) }));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, { fields: [cartItems.cartId], references: [carts.id] }),
  variant: one(productVariants, { fields: [cartItems.variantId], references: [productVariants.id] }),
}));
