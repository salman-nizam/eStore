# Handover notes

## What the shop does today
Customers: browse by category, search, filter, sale items, product pages with variants, bulk pricing, reviews (verified buyers), wishlist, cart (guest or signed in), checkout with province delivery rates, discount codes and automatic offers, cash on delivery or bank transfer, order pages, cancel while pending, return requests (once per order), account, addresses, password reset. Email and WhatsApp notifications when you switch them on.

Owner: Dashboard (needs-attention counts, sales, orders by status, low stock), Reports (any date range, CSV), Products and images, Categories (also from the product form), Staff and per-person permissions, Orders (confirm to delivered, courier and tracking, bank payment verification with receipt photo), Returns and refunds (recorded; receipt photo), Reviews moderation, Offers and header banners, Store settings, Storefront sections, Notifications. Staff see only what the Owner allows.

## Roles and powers
| | Owner | Staff | Customer |
|---|---|---|---|
| Dashboard, reports, CSV | yes | no | no |
| Store settings, categories, staff, notifications, offers, storefront | yes | no | no |
| Products, stock, orders, returns, refunds, payments, reviews | yes | only what the Owner ticked | no |
| Buy, review, return | no | no | yes |

## Decisions that are yours
1. Hosting provider and domain (see DEPLOYMENT.md).
2. Email provider (SMTP host, user, password) and sender address.
3. WhatsApp: a Meta Business account, a phone number, and **message templates approved by Meta**, one per event you want to send. Until then, leave WhatsApp off.
4. Couriers you use (names appear in the shipping step). No courier integration exists yet; tracking numbers are typed by staff.
5. Card, JazzCash and Easypaisa payments: **not built**. They need a payment-provider account (an aggregator) and credentials. Today: cash on delivery and bank transfer only.
6. Wording you must review: **Return Policy page** (draft), delivery charges, bank instructions.
7. **Terms of Service and Privacy Policy pages are not built.** They need your legal wording and are normally required before taking orders and collecting phone numbers.
8. Whether any customer (not only buyers) may review products (now: verified buyers only).

## What is verified and what is not
Verified in the development sandbox: 315 automated tests (real PostgreSQL), browser runs of the main journeys, production build and standalone server, security headers, backup/restore round trip.
**Not verified anywhere yet:** a real server deployment (Docker build, HTTPS certificate, cron), a real SMTP provider, real WhatsApp (only tested against a local imitation of Meta's API), any payment gateway or courier (none exist), load with many simultaneous customers, accessibility testing with assistive technology, and testing on real phones. Plan a pilot with a few friendly orders before announcing the shop.

## Known limits
- Refunds are **recorded**, not sent: you pay the customer from your bank or wallet and then record it.
- Working days for refunds count Monday to Friday and ignore public holidays.
- Product images are stored on the server disk, not resized, and are not deleted when removed from a product.
- No per-customer limit on a discount code; one offer per order; offers are not category-specific.
- Contact details can be changed without re-verification.
- Content security policy allows inline scripts (needed by the framework).
- Search is simple text matching (no typo tolerance).
- No multi-language or multi-currency; prices are whole PKR, tax-inclusive.
- Reviews: no photos, no replies, shown newest first (latest 30 per product).

## Errors and alerts

Admin > Errors lists problems the store ran into (counted, with time and place). You are emailed about new problems (max one email per problem per hour). Mark an entry resolved once fixed; it reopens if it happens again. Email alerts need the email details in Admin > Notifications to be real; test them with "Send a test email".

## Where things live
- Settings in the database (`store_settings`) and edited in Admin. Secrets (email password, WhatsApp token) are encrypted with `SECRETS_KEY` or `data/secrets.key`.
- Every important admin action is in the audit log table (`audit_logs`). Stock changes are in the stock ledger. Order and return steps are in each order's status history. These tables cannot be edited or deleted by the application.
- Docs: `README.md`, `docs/PROGRESS.md` (module-by-module record with test counts), `docs/DEPLOYMENT.md`.

## First week routine
Daily: check Dashboard "Needs your attention", verify bank payments, confirm and ship orders, answer return requests. Weekly: look at low stock and Reports. Monthly: check backups exist off the server and practise a restore, apply server updates.
