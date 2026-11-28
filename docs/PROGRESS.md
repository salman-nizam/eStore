# Implementation progress

| Module | Status |
|---|---|
| 1. Foundation: schema, migrations, seed, DB tests, health endpoint | Done (verified, see below) |
| 2. Auth and sessions | Done, including forgot/reset password by email (SMTP needed in production) |
| 3. Catalog and admin catalog | Done, except image upload (URLs only until storage credentials exist) |
| 4. Search and filters | Done (no live suggestions; see notes) |
| 5. Cart and wishlist | Done (checkout button disabled until Module 6) |
| 6. Checkout and orders | Done in sandbox (see Module 6) |, orders, inventory | Pending |
| 7. Payments (COD, bank transfer) | Pending |
| 8. Shipping settings | Pending |
| 9. Notifications (email, WhatsApp, configurable) | Pending; WhatsApp unverified: needs Meta credentials |
| 10. Promotions and header banner | Pending |
| 11. Admin dashboard and reports | Pending |
| 12. SEO, security hardening | Pending |
| 13. Deployment and handover | Pending |
| v1.1 Card/JazzCash/Easypaisa aggregator | Not started: needs gateway approval and credentials |

## Module 1 verification (run in the cloud sandbox)

- Migrations apply cleanly from an empty database; seed run twice gives no duplicates.
- `vitest`: 13 DB-rule tests pass against real PostgreSQL 16.
- `tsc --noEmit` clean; `next build` succeeds; `/api/health` returned `{"status":"ok"}` against the database.
- Not verified: Docker compose file (Docker unavailable in the sandbox), Windows setup.

## Module 2 verification (sandbox)

- 42 tests pass (13 DB rules, 29 auth): mobile/email normalisation, argon2id hashing, register/login/logout/me, duplicate accounts, no self-assigned roles, identical error for wrong password and unknown user, disabled accounts, expired and sliding sessions, rate limiting, cross-site POST rejection.
- Live check against `next start`: register sets an HttpOnly, SameSite=Lax cookie (Secure in production), `/api/auth/me` works, `/account` redirects to `/login` when signed out, logout ends the session.
- Owner account script (`npm run create-owner`) tested: rejects short passwords and duplicates.
- Not done: password reset (needs email sender), email/mobile verification (no SMS/OTP service), account lock after repeated failures beyond the rate limit, session list/revoke UI.
- Production needs HTTPS (the cookie is Secure) and a reverse proxy that sets X-Forwarded-For.

## Module 3 verification (sandbox)

- 57 tests pass (15 new): admin access control (401/403/CSRF), product create with variants/tiers/attributes/images/brand, initial-stock ledger and audit log, duplicate SKU rolled back, validation rules, in-place variant updates (stock never changed by an edit), cross-product variant refusal, archive, stock adjustment with ledger, 15 concurrent adjustments on 10 units (exactly 10 succeed, stock ends at 0), storefront queries (only ACTIVE products/variants, min price, stock and sale flags, price sort, pagination), category tree.
- A real bug was caught by a test and fixed: the minimum-price subquery referenced the wrong column.
- Live check against `next start`: signed in as Owner, created a product through the API, storefront home/category/product pages render (404 for unknown), JSON-LD present, admin pages redirect anonymous users to login.
- Not tested in a browser by me: the admin form UI (typecheck and build pass, form submits to the tested API), visual layout on phones.
- Not done: image upload to R2, brand and category management screens (categories can be created through the API), per-variant tax rate field in the form (prices are tax-inclusive, tax defaults to none).

## Module 3b: category visibility and Owner controls (sandbox)

- Customers see a category only if it is switched on, all its parents are switched on, and it holds at least one ACTIVE product (directly or in a visible sub-category). Applies to the header menu, home tiles, category chips and direct URLs (hidden categories return 404).
- Owner-only screens: `/admin/categories` (switch on/off, rename, add, with the reason a category is hidden) and `/admin/storefront` (home blocks: category tiles, new arrivals; features: bulk pricing, search, wishlist, guest checkout). Staff and customers get 403 on the APIs and are redirected from the pages. Changes are written to the audit log.
- Wired today: home blocks and the bulk-pricing flag (hides tiers on product pages). Flags for search, wishlist and guest checkout are stored and shown with "applies from module N"; they take effect when those modules are built. Rule to honour in Module 6: when bulk pricing is off, tiers must also not be applied at checkout.
- Products already have per-product Draft/Active/Archived. WhatsApp on/off will live in the notifications settings (needs credentials).
- Tests: 65 pass (8 new). Live check done against `next start`. Build caught a real mistake (database code leaking into a client component), fixed.

## Module 4: search and filters (sandbox)

- Search (`/search?q=`, plus a box in the header): every word must match somewhere in product name, short description, brand, category name, or an active variant's SKU or label (so "9w", "osram" and SKUs work). Partial words match; `%`, `_` and quotes are treated literally; all values are bound parameters. Ranking: exact name, then name starts with, then name contains, then most sold.
- Filters (category pages and search): attribute checkboxes (wattage, voltage, color temperature, base type, IP rating, ...; OR inside a group, AND between groups), brand, price range (uses sale price), in-stock only. Counts shown per option; each group is counted ignoring its own selection. Plain GET form, so it works without JavaScript and links are shareable.
- Products in a switched-off or empty category are now hidden everywhere (search, home, product page), not only in the menu.
- The Owner's "Product search" switch now works: when off, the header box disappears and `/search` returns 404.
- Tests: 83 pass (18 new): ranking, wildcard/injection safety, OR/AND filter logic, disjunctive facet counts, price on sale price, pagination, category-off hiding, URL parsing. Live check with real HTTP done.
- Not done: type-ahead suggestions, typo tolerance ("bulp"), size/dimension filter (the "dimensions" attribute is free text), filters on variant-level options. Search uses ILIKE scans, which is fine for hundreds to low thousands of products; revisit with a full-text index if the catalog grows well beyond that.

## Module 2b: profile menu and customer account (sandbox)

- Header: signed-out visitors see Sign in and Register; signed-in users see their name (with initial) as a dropdown: My account, Profile, Contact details, Addresses, Change password, Admin (staff and owner only), Sign out. Closes on Escape, outside click or choosing an item.
- Account pages under `/account/*` (sign-in required): name, email and mobile (changing them needs the current password because nothing verifies ownership yet), password change (signs out all other devices, keeps this one), address book (up to 10, one default, provinces list, Pakistani mobile validation, private per customer).
- New migration `0003_address_default`: database allows only one default address per user.
- Tests: 94 pass (11 new). Checked in a real headless browser (Chromium): menu items, Escape/outside-click close, rename updates the header, address add/default badge, sign out via the menu, no horizontal scroll at 375 px.
- Not done: email/mobile verification, account deletion, order history (arrives with orders), address use at checkout (Module 6).

## Module 2c: feedback round (sandbox)

- Fixed: contact form crashed on save ("Cannot read properties of null (reading 'reset')"): the form was read after an `await`. All forms now read the form before awaiting. Browser-tested this time.
- Contact details no longer ask for the current password (as requested). Trade-off: anyone holding a signed-in session can change the email/mobile used to sign in, since ownership is not verified.
- Profile page now holds Name, Contact details and Addresses. `/account/contact` and `/account/addresses` redirect there. Change password stays its own page.
- Required fields are marked with a red * (address, profile, contact, password, register, login, forgot/reset forms).
- Forgot/reset password: `/forgot-password`, `/reset-password?token=...`. Link valid 60 minutes, single use, newer link replaces older one, reset signs out all devices, same reply for unknown emails, rate-limited, only a hash of the token is stored, link built from `APP_URL` (never from the request). Email goes out by SMTP when `SMTP_HOST` is set; in development without SMTP the email is printed to the server log; in production without SMTP sending fails loudly in the server log (the page still shows the generic message). Tested against a local SMTP server, NOT against a real mail provider.
- Mobile-only accounts cannot reset by email (no SMS/WhatsApp sender yet): the page tells them to contact the store.
- Return address: Returns page (`/returns`, linked in the footer) shows the Owner's default saved address plus the Owner's email and mobile. Edit them on the Owner's own Profile page. These are public. Policy wording on that page is draft text from discovery answers (7 days, defective or wrong item, replacement preferred); who pays return shipping is still undecided and is not stated.
- Tests: 101 pass. Browser run (Chromium, dev server): register, contact save, name/header, address validation and save, password change, forgot, reset (reuse refused), sign-in with new password, returns page, 375 px layout, no page errors.

## Module 5: cart and wishlist (sandbox)

- Cart for guests (random token in an HttpOnly cookie, only its hash stored; 60 days) and signed-in customers (one cart per user, enforced by migration `0004_cart_one_per_user`). A guest cart merges into the account on sign-in and on registration (quantities add up, capped at stock); a stray guest cookie on a signed-in request also merges.
- Prices are always computed on the server from the database (sale price, bulk tiers when the Owner's Bulk pricing switch is on; a tier never makes an item dearer than its sale price). Prices sent by the browser are ignored. Lines that became unavailable (draft/archived product, switched-off category, inactive variant) or short of stock are flagged and excluded from the subtotal. Checkout (Module 6) must re-check all of this inside its transaction.
- Adding checks: variant buyable, minimum order, stock (including what is already in the cart), max 1000 per line. Rate limit on creating guest carts (30 per hour per IP). `purgeStaleGuestCarts()` exists for the scheduled job (not scheduled yet).
- Product page: option picker, quantity, live total preview, Add to cart. Header: Cart with item count, Wishlist link for signed-in customers. `/cart` page. Wishlist (signed-in only, honours the Owner's Wishlist switch): save/remove button on product pages and `/wishlist` page; hidden products disappear from it.
- Nothing is reserved when added to cart; stock is only taken at checkout.
- Tests: 125 pass (24 new). Real-browser run (Chromium): add, bulk preview, over-stock refusal, re-pricing on quantity change, merge on registration, wishlist save/remove, persistence after sign-out/in, remove, 375 px layout. Bug found and fixed there: the quantity box kept showing a refused value.
- Design note: users with audit history cannot be deleted (the audit log is append-only); disable them instead.
- Not done: coupons/discounts in the cart (Module 10), shipping estimate (Module 8), "save for later", cart-abandonment emails.

## Module 6: checkout, orders, store settings (sandbox)

- Owner/Staff accounts no longer see or use the cart, wishlist or checkout (API returns 403, pages redirect, product page shows a note).
- New Owner-only page Admin > Store settings: store name (header, footer, page titles, emails, returns page), flat delivery charge, free-delivery threshold, payment methods on/off, bank details for transfers. Until the Owner saves shipping, delivery is Rs. 0 and the page says so. Bank transfer cannot be switched on without bank name, title and account number.
- Checkout (`/checkout`, `POST /api/checkout`): guest or signed-in customer, saved addresses pre-fill, optional "save this address", COD or bank transfer. Server re-prices the cart inside one transaction after locking the variant rows, takes stock with a guarded UPDATE (never below zero), writes the stock ledger, order, items, payment (PENDING), status history, then empties the cart. The browser sends no prices. Idempotency key per attempt: retries and double clicks return the first order. Guest checkout flag and Bulk pricing flag are honoured. Prices are tax-inclusive; no tax is added.
- Order page `/order/<number>`: customer sees own orders; guests need the private `?k=` key from the confirmation link. Bank-transfer instructions shown while unpaid. Customer can cancel while PENDING and unpaid: stock returns, ledger and history record it. `/account/orders` lists a customer's orders.
- Admin > Orders: read-only list and detail. No status changes yet.
- Tests: 144 pass (19 new): totals rules, settings permissions and validation, order creation, idempotency (sequential and simultaneous), no overselling with two buyers and one unit, stale cart refused, bulk-pricing and guest-checkout switches, payment-method rules, cancel and restock, admin roles blocked. Real browser run (Chromium, phone width): guest checkout with validation errors, order page, cancel, order hidden without key, admin list, Owner has no cart, store name change visible.
- Bug found in browser and fixed: a client page imported server-only code (provinces moved to `src/lib/provinces.ts`); old validation messages stayed after the field was corrected.
- Not done: order status changes and payment verification (Module 7), courier/tracking (Module 8), emails/WhatsApp on order (Module 9), coupons and free-shipping offers (Module 10). Guests cannot look an order up by number alone (they need their link). Orders are not yet emailed anywhere.

## Module 7: staff, permissions, image upload, order processing (sandbox)

- **Staff accounts** (Owner only, Admin > Staff): create with email and/or mobile and a starting password (12+ characters), edit name, enable/disable (disabling signs them out at once), set a new password (signs them out). Accounts are never deleted because the audit log is permanent. Everything is audited. New migration `0005_staff_permissions` adds `users.permissions`.
- **Per-person permissions** (src/lib/permissions.ts): see products, add products, edit products, archive products, adjust stock, see orders, process orders, cancel/return orders, verify bank payments. The Owner has all of them. Checked on the server for every admin API and page, and read from the database on each request, so a change applies immediately. Anything that changes a product implies "see products"; anything that changes an order implies "see orders". Categories, Store settings, Storefront sections and Staff stay Owner-only. Existing staff accounts from before this update have no permissions until the Owner ticks some.
- **Image upload**: Product form has "Upload from computer" (multiple files, JPG/PNG/WebP, 5 MB each, 12 per product, reorder and remove, alt text). Type is decided from the file's bytes, so SVG/HTML renamed to .png is refused. Files get random names and are stored on the server's disk (`UPLOAD_DIR`, default `./data/uploads`) and served from `/uploads/<name>` with nosniff and a long cache. Pasting an external image link still works. Needs permission to add or edit products.
- **Order processing**: Pending > Confirmed > Processing > Packed > Shipped (courier and tracking number required) > Out for delivery > Delivered; Cancel allowed until packed; Return allowed after shipping (stock returned only if ticked); Refund can be recorded only for paid orders. Each step is a locked transaction with history (who, when, note) and an audit row. Cancelling returns stock and writes the stock ledger. COD orders become Paid when marked Delivered (the courier collected the cash). Bank transfers: staff with the verify permission enter the bank reference and mark Payment received or Reject; processing and shipping are blocked until verified. Recording a refund does not send any money. Customers can still cancel their own order only while it is Pending.
- Admin orders list filters by status; order page shows shipment and bank reference to staff and customer.
- Tests: 169 pass (25 new). Browser run: Owner created staff with three permissions, staff saw only Products and Orders, was bounced from Staff page, uploaded a PNG (served as image/png) and saw an SVG refused, processed a customer's order to Shipped with tracking, had no Cancel button, customer saw tracking; Owner disabled the staff member and they were signed out.
- Not done: images are not resized or compressed (large photos load slowly; resizing can be added later), uploaded files are not deleted when removed from a product, images live on the server disk so backups must include `UPLOAD_DIR` (cloud storage can replace this later with credentials), no email/WhatsApp on status changes yet (Module 9), no courier API, no real refunds (manual).

## Module 8: returns, refunds, province delivery rates (sandbox)

- **Customer returns**: on a delivered order the customer (signed in, or a guest with their order link) picks items and quantities, a reason and optional details. Allowed until the Owner's return window ends (Store settings, default 7 days, 1 to 90). The same units cannot be returned twice; cancelling or a rejection frees them. They can cancel the request until the store receives the parcel. When approved, the order page shows the return address and the reference RT-number.
- **Staff**: Admin > Returns and the order page. Approve or reject (rejection needs a note), mark items received (tick whether they go back in stock; the stock ledger records it), record the refund (amount, how it was paid, reference), or close without refund (note required). Staff can also start a return for a customer (phone call), even after the window.
- **Refund rules**: only after items are received and only for orders that were paid (COD counts as paid on delivery). Total refunds can never exceed the order total. Partial refunds leave the order Paid; once everything paid is refunded the order and payment become Refunded. If every unit has come back the order becomes Returned. Recording a refund does not send money: the shop pays by bank/JazzCash first.
- Old manual "Record return" after delivery is removed from the order page (use return requests). "Courier returned it" remains for undelivered parcels.
- **Permissions** added: "Handle customer returns" and "Record refunds" (separate, so refunds can be restricted to the Owner).
- **Delivery by province**: Store settings has an optional rate per province (empty = flat rate, 0 = free) and a list of couriers offered when shipping. Checkout shows the charge as soon as the province is chosen; the server charges by the province in the order. The free-delivery threshold still wins. New migration `0006_returns`.
- Tests: 190 pass (21 new). Browser run: Owner set Sindh rate, guest saw Rs. 400 at checkout, order shipped and delivered, customer requested a return (reason validation), staff approved, received, refund needed a method, refund recorded, customer saw Refunded.
- Not done: no email/WhatsApp on return or refund events (Module 9); no automatic money transfer; no return-shipping label or courier pickup; return-shipping cost payer is not stated in the policy page (needs your decision); the Returns page wording is still a draft for you to review.

## Module 9: email and WhatsApp notifications (sandbox)

- **Owner screen** (Admin > Notifications, Owner only): email (SMTP host, port, secure, user, password, sender name/address), WhatsApp (Meta Cloud API phone number ID, access token, app secret, webhook verify token, template names per event, optional reply-to-confirm buttons), owner alert email and WhatsApp number, and a per-event on/off switch. "Send test email" and "Send test WhatsApp" buttons report the provider's real answer. Saved secrets are never shown again (blank box = keep).
- **Secrets** are encrypted (AES-256-GCM) before they go into the database. The key is `SECRETS_KEY`, or a file (`SECRETS_KEY_FILE`, default `data/secrets.key`, created on first use). **Back this key up separately from the database**, or the saved passwords cannot be read after a restore.
- **Events** (13): order placed/confirmed/shipped/delivered/cancelled, payment verified/rejected, return approved/rejected/received, refund recorded, plus owner alerts for new orders and customer return requests. Messages go through an outbox table with retries and a log screen (Admin > Notifications > Log) with a Retry button. A failed provider never blocks an order.
- **WhatsApp** uses Meta approved templates only (business-initiated messages need them). Customers are messaged only if they ticked the opt-in box at checkout. Webhook at `/api/webhooks/whatsapp` verifies Meta's signature. Delivery runs when events happen and via `/api/jobs/notifications` (send `Authorization: Bearer $CRON_SECRET`; call it every 5 minutes from cron). Without `CRON_SECRET` that route is disabled.
- Tests: 219 pass (29 new). **Only tested against a local test SMTP server and a local imitation of Meta's API.** Nothing has been sent through a real mail provider or real WhatsApp. To verify: enter your SMTP details and use "Send test email"; for WhatsApp, create and get templates approved in Meta first, then use the test button.

## Module 10: offers, discount codes and header banner (sandbox)

- **Admin > Offers** (Owner only): create offers of type percent off (optional cap), fixed amount off, or free delivery only; any offer can also include free delivery. Options: minimum order, code or automatic (no code), total uses allowed, start and end dates (Pakistan time, end date included), active switch. Edit any time; every change is audited. The example "30% off on orders above Rs. 3,000 with free delivery" is one automatic offer.
- **Rules**: one offer per order, the one saving the customer most (a typed code loses to a better automatic offer, and the customer is told). Discount is rounded down to whole rupees and can never exceed the subtotal. Computed only on the server inside the checkout transaction; a use is claimed with a guarded update so a limited offer cannot be over-used by simultaneous orders. A failed checkout takes no use; cancelling an order gives the use back. Re-sending the same order does not use it twice. The order stores the discount and offer.
- **Checkout** has a discount-code box and shows the offer line live (display only; the order recalculates). Quote endpoint: `/api/checkout/quote`.
- **Header banner** (Admin > Offers): on/off, text (160 chars), optional link (site page or https only).
- Tests: 237 pass (18 new). Browser run: Owner saved banner and a 30% offer, banner appeared on the storefront, a code at checkout took Rs. 3,000 off Rs. 10,000.
- Not done: no per-customer limit (one code can be reused by the same person until the total limit), offers are not shown on product cards or the cart page (only checkout and banner), no category-specific offers. A returned order's refund is capped at what the customer paid, so offers are not paid back twice. One full-suite run showed a single timing-related notifications test failure that did not recur in four re-runs.

## Module 11: dashboard, reports, receipts, return history (sandbox)

- **Landing pages**: after login, the Owner and staff go to Admin and a customer goes to the shop home page (new arrivals and categories). The Owner or staff opening the shop home page is sent to Admin. Customers cannot open Admin.
- **Dashboard** (Admin home, Owner): things that need attention (new orders, bank payments to verify, return requests to review, returns on the way, refunds due), today and last-7-days orders and value, orders by status, low stock (at or below the variant's reorder level, or 5 if none is set). Staff still land on Orders or Products by their permissions and do not see sales figures.
- **Reports** (Admin > Reports, Owner): any date range (Pakistan time, max one year): orders, order value, average order, discounts given, money collected (orders marked paid), refunds paid, net collected, return requests, a per-day bar chart with a table version, best sellers, and **Download orders (CSV)** (opens in Excel; text that looks like a formula is defused; each download is audited). Cancelled orders are not counted in sales.
- **Receipt images**: staff who may verify payments or record refunds can attach a photo/screenshot from their computer when marking a bank payment received/rejected and when recording a refund. JPG/PNG/WebP, 5 MB, checked by file content. Receipts are private: stored in a separate folder and served only to staff who can see orders and to the signed-in customer who owns the order (not to guests, not by guessing a name, not before they are attached). New migration `0007_receipts`.
- **Return steps in status history**: requested, approved, rejected, items received (restocked or not), closed, refund recorded and customer cancellation now appear in the order's Status history as "Return RT-1001: ...", in time order with the order's own changes.
- **One return per order for customers**: after a customer's return request, they cannot make another for that order (a request they cancelled themselves does not count; a rejected one does). The order page says so. Staff can still start another return for the customer by phone.
- Tests: 249 pass (30 new since Module 10, including returns tests changed for the one-return rule). Browser run: Owner login landed on Admin, Dashboard showed live figures, guest bank-transfer order verified with an uploaded receipt, owner could open the receipt, the guest got 404, Reports page loaded. A bug found in that run (the verify button did not send the receipt) was fixed and re-checked.
- Not done: the refund-receipt screen was covered by tests but not clicked through in a browser; receipts are not resized and live on the server disk (back up `UPLOAD_DIR/receipts`); no scheduled email of reports; "Money collected" uses the payment status, not bank statements.

## Module 12: sale section, reviews, quick add, banner motion (sandbox)

- **Sale items**: a Sale link in the category bar, a /sale page (with the usual filters and sorting) and a "Sale items" block on the home page when anything is on sale. A product counts as on sale when any active option has a sale price. Tiles show a Sale badge.
- **Return Policy**: the footer link, page title and heading now say "Return Policy" (address stays /returns).
- **Banner**: the text glides left to right and starts again, pauses while the pointer is over it, and stays still for visitors whose device asks for reduced motion.
- **Product tiles**: show the price of the chosen option, option buttons when there are several (out-of-stock options crossed out and disabled), stock status, rating, and an **Add to cart** button that adds the option's minimum order quantity. Hidden for Owner and staff. The server still re-prices and checks stock.
- **Customer reviews**: 1 to 5 stars, optional headline, text (5 to 2000 characters). **Only a signed-in customer whose order containing the product was delivered can review it** (shown as "Verified buyer"); one review per product, which they can edit. Names are shortened ("Ali K."). Average and count appear on the product page, tiles and search-engine data. Text is shown as plain text, never as markup.
- **Moderation**: Admin > Reviews for the Owner and for staff given the new permission "Moderate reviews". Hide (optional reason, visible to staff only) or show again. Hidden reviews disappear from the store and from the average; the author sees a notice and cannot make it visible by editing. Every hide/show is audited. New migration `0008_reviews`.
- Tests: 258 pass (9 new). Browser run: banner moved left to right and paused on hover, quick add worked on tiles, a new customer could not review before delivery, could after, review appeared, Owner hid it (public count 0, author notice shown) and showed it again.
- Decision to confirm: reviews are limited to verified buyers to stop fake reviews. It is a one-line change to allow any signed-in customer. Not done: no review photos, no "helpful" votes, no owner reply to a review, no email asking for a review after delivery, reviews are not paged beyond the latest 30 per product.

## Module 13: multiple banners, SEO and security hardening (sandbox)

- **Multiple banner messages** (Admin > Offers): up to 10 messages, each with text, optional link, an on/off switch, and up/down ordering. With several, they glide **right to left one after another** and loop; with one it repeats. Pauses on hover; visitors who prefer less motion see a still message that changes every 6 seconds. A banner saved by the earlier version still shows as one message.
- **Search engines**: `/robots.txt` (keeps Admin, API, account, cart, checkout, order, login, wishlist and search pages out), `/sitemap.xml` (home, Sale, Return Policy, every visible category, every active product in a visible category; draft or hidden items never appear), canonical links on products and categories, Open Graph tags (title, description, first image) for sharing, star-rating data on products with reviews, a friendly 404 page. Links use `APP_URL`, so it must be set to the real https address.
- **Security headers** on every page: Content-Security-Policy (baseline: this site only for scripts, styles, connections and forms, no plug-ins, no framing), X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy (camera, microphone, location, payment off), Cross-Origin-Opener-Policy, and HSTS in production. The CSP still allows inline scripts because Next.js needs them; a stricter nonce-based policy is a possible later step.
- **Cross-site request test**: an automated test now calls every route that changes data from a different website and fails if any accepts it (47 routes checked; webhooks and scheduled jobs use their own secrets).
- **Housekeeping job** `/api/jobs/maintenance` (POST with `Authorization: Bearer $CRON_SECRET`, once a day): removes expired sessions, old password-reset links, old rate-limit counters and guest carts untouched for 30 days. It never touches orders, customers, reviews, receipts or the audit trail.
- **Go-live check**: `npm run check:env` lists missing or unsafe settings (APP_URL not https, short CRON_SECRET, test-only switches, missing key/upload/SMTP settings).
- Health check `/api/health` already existed (used by uptime monitors and the load balancer).
- Tests: 315 pass (57 new). Browser run: three banner messages saved in Admin, shown one after another moving right to left; no policy violations reported by the browser on home, admin or banner pages; headers, robots and sitemap fetched live.
- Not done: no independent penetration test; CSP allows inline scripts; no per-page descriptions for the home page beyond the site default; no image alt-text audit; sitemap is built on request (fine for a small catalog).

## Module 14: deployment kit, handover, small changes (sandbox)

- **Owner can add a category while adding or editing a product** ("+ Add a new category", optionally inside another); the new category is selected straight away. The Categories page remains for renaming and switching on/off. Staff still cannot add categories.
- **Quantity on product tiles**: the quick add area has a quantity box with − and + (starts at the option's minimum order, capped at stock); the button reads "Add 3 to cart". The server still checks stock, minimum and limits.
- **Deployment kit** (provider-neutral): `Dockerfile` (multi-stage, non-root, health check), `deploy/docker-compose.prod.yml` (private database, migration job, website, Caddy with automatic HTTPS), `deploy/Caddyfile`, `.env.production.example`, `deploy/backup.sh` (database + files, verified, optional GPG encryption and off-server copy with rclone, 14-day retention), `deploy/restore.sh` (typed confirmation), `deploy/update.sh` (backup, build, migrate, health check, automatic rollback), `deploy/rollback.sh`, `deploy/cron.example`. Guides: `docs/DEPLOYMENT.md`, `docs/HANDOVER.md`.
- **Build fixes found while preparing**: the production build no longer copies the data folder (uploads, secrets key), env files or docs into the output; `robots.txt` reads `APP_URL` when requested rather than at build time.
- Verified here: production build passes; standalone server serves pages, static files, health check, HSTS and policy headers, robots/sitemap with the https address; backup then restore into a scratch database gave identical counts (orders, reviews, migrations) and restored files, including the encrypted variant, and a wrong confirmation cancelled; `docker compose config` accepts the compose file; scripts pass a syntax check; `check:env` flags unsafe values.
- **NOT verified: building the Docker image, `docker compose up`, the HTTPS certificate, cron, off-server backup, and a restore on a real server** (no Docker service in the sandbox). Treat the first deployment as a rehearsal.

## Module 15: sticky banner, error logging and owner email alerts (sandbox)

- **Banner stays on screen**: the announcement banner is pinned to the top of the window while the page scrolls (the header scrolls away, the banner does not). Checked in a browser on a phone-size window: banner at the top before and after scrolling 700px.
- **Structured logs**: every important event is one JSON line (time, level, event, details) on the server output, readable with `docker compose logs app`. Logged: server start, sign-ins, failed sign-ins and rate-limit hits, rejected WhatsApp webhooks, order and return events (placed, confirmed, shipped, cancelled, return approved/refunded, etc.), failed notifications, scheduled job results, and every error. Passwords, tokens, cookies, keys and similar fields are masked; long values cut. `LOG_LEVEL` (debug/info/warn/error) controls volume. Docker keeps at most 5 files of 10 MB per service so logs cannot fill the disk.
- **Errors are recorded**: any unhandled problem in a page, API call, background job, webhook, or process crash (uncaught error / forgotten promise) is saved in the database. The same problem is stored once with a count and first/last time, so a failure loop does not flood the table. Browser-side crashes are reported by the error pages and listed too. Database error text is stored without the query parameters (they can contain customer data). Entries not seen for 90 days are removed by the daily maintenance job.
- **Owner email alerts**: when an error happens the Owner is emailed what/where/how many times, with a link to the Errors screen. Limits: one email per distinct problem per hour, and at most 20 error emails per hour overall. Browser-side errors are never emailed. The address is "Your email for alerts" in Admin > Notifications; if blank, the first active Owner's login email is used. The email goes out through the same email setup as other messages; if email is not set up, the failure to send is only logged.
- **Admin > Errors** (Owner only): list with counts, filter Open/Resolved/All, technical detail, "Mark resolved" (reopens by itself if it happens again), alerts on/off switch, and "Send a test email". Changes are written to the audit trail.
- Build check: production build passes with no warnings; the build output still excludes the data folder, env files, docs and deploy folders (the new startup hook briefly pulled them in; fixed). Standalone server started and answered the health check.
- Tests: 337 pass (18 new: masking, parameter stripping, de-duplication, one email per problem, repeat after an hour, hourly cap, recipient fallback, browser errors not emailed, never throws, owner-only, resolve/reopen, purge). Browser run: a real server error (reviews table temporarily renamed) made three failing page loads, producing one error row with count 3 and one alert email; Errors screen listed it, test email and Mark resolved worked.
- **NOT verified: alert emails through a real email provider** (tested only against a local test mail server and the development console). Enter real email details in Admin > Notifications, then press "Send a test email" on the Errors screen. Not covered: errors that happen before the server can reach its database are logged but cannot be recorded or emailed; no external monitoring (an uptime monitor on `/api/health` is still advised).

## Open items

Shipping rate and free threshold, bank details, tax treatment, store name/logo (admin), WhatsApp templates and Meta credentials, hosting and domain.
