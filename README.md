# Lighting Store

Lightweight single-vendor lighting store for Pakistan: Next.js + PostgreSQL + Drizzle ORM. Modular monolith, PKR integer money, COD and bank transfer first.

## Quick start

```bash
cp .env.example .env
docker compose up -d            # local PostgreSQL 16 (or use your own)
npm install
npm run db:migrate              # applies ./drizzle migrations
npm run db:seed                 # categories, attribute definitions, default settings (idempotent)
npm run dev
```

Create the Owner (admin) account once:

```bash
set OWNER_EMAIL=you@example.com
set OWNER_PASSWORD=a-long-password-12+
npm run create-owner
```

(On macOS/Linux use `export` instead of `set`.) The `db:` and `create-owner` scripts read `.env` automatically.

Password-reset emails: set `APP_URL` and the `SMTP_*` variables in `.env` (see `.env.example`). Without `SMTP_HOST`, development prints emails to the terminal running `npm run dev`; production refuses to send.

Tests need a second database: `createdb store_test` (or set `TEST_DATABASE_URL`), then `npm test`.
`npm run db:reset` drops and recreates the dev schema (refuses in production).

## Layout

- `src/db/schema.ts` – the 27-table schema, enums, CHECK constraints
- `drizzle/` – migrations: `0000_prelude` (order-number sequence), `0001_init` (generated tables), `0002_constraints` (append-only triggers, search indexes)
- `scripts/` – migrate, seed, reset
- `src/tests/` – database-rule tests (real PostgreSQL)
- `docs/` – PRD and progress

## Rules baked into the database

Stock cannot go negative, SKUs and idempotency keys are unique, order totals must add up, ledgers (inventory, order status history, audit log) are append-only, bank transfers cannot be PAID without a verifier.

Secrets live only in environment variables. See `docs/PROGRESS.md` for status.


## Uploaded images

Product images uploaded in Admin are saved in `UPLOAD_DIR` (default `./data/uploads`). Include that folder in backups, and in Docker mount it as a volume.

## Staff

Create staff under Admin > Staff (Owner only) and choose their permissions one by one.

## Notifications, offers

- Admin > Errors (Owner): recorded errors, alert on/off, test email. Errors also go to the server log as JSON lines (`LOG_LEVEL` to tune) and are emailed to the alert address (max 1 email per problem per hour).
- Admin > Notifications (Owner): email and WhatsApp settings, test buttons, log. Passwords are encrypted with `SECRETS_KEY` or `data/secrets.key`: back that file up, separately from the database.
- Run `/api/jobs/notifications` about every 5 minutes (cron or a scheduler) with `Authorization: Bearer $CRON_SECRET` to retry failed messages.
- Admin > Offers (Owner): discount codes, automatic offers and the header banner.
- Receipt photos are stored in `UPLOAD_DIR/receipts` (private). Include that folder in backups.
- After unzipping a new version: `npm install`, `npm run db:migrate`, delete `.next`, `npm run dev`.
- Call `/api/jobs/maintenance` once a day the same way as the notifications job. Run `npm run check:env` before go-live.

## Deploying
See `docs/DEPLOYMENT.md` (server steps, backups, updates, rollback) and `docs/HANDOVER.md` (what is done, what is yours to decide, what is not verified).
