# Deployment guide

Works on any Linux server that can run Docker (a small VPS is enough to start: 2 GB memory, 2 vCPU, 40 GB disk, Ubuntu 24.04). The stack is three containers plus the HTTPS front door: PostgreSQL (private, not reachable from the internet), the website, a one-off migration job, and Caddy (gets and renews the HTTPS certificate by itself).

> **Status:** the scripts and the production build were tested in the development sandbox (production build, standalone server, health check, security headers, backup and restore round trip including encryption, config validation). **The Docker image build, `docker compose up`, the HTTPS certificate and the cron jobs have not been run on a real server yet.** Do the first deployment on a test server or a test sub-domain, and use the checklist at the end.

## 0. What you need first
- A server (any provider) with a public IP, and SSH access.
- A domain name. Create a DNS **A record** for the shop address (for example `shop.example.pk`) pointing at the server's IP. Optionally a `www` record too.
- Decide where off-site backups go (another server, or a storage bucket reachable with `rclone`).

## 1. Prepare the server (once)
```
sudo apt update && sudo apt -y upgrade
sudo apt -y install ca-certificates curl ufw gpg
curl -fsSL https://get.docker.com | sudo sh
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw --force enable
sudo mkdir -p /opt/lighting-store && sudo chown $USER /opt/lighting-store
```
Use SSH keys (not passwords) and turn password login off. Docker publishes ports itself, so the `ufw` rules are a second layer: **the database port is never published**.

## 2. Install the code
Copy the project zip to the server, unzip into `/opt/lighting-store` (the folder that contains `Dockerfile` and `deploy/`). Then:
```
cd /opt/lighting-store
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production        # fill in SITE_DOMAIN, POSTGRES_PASSWORD, CRON_SECRET (openssl rand -hex 24 gives good values)
mkdir -p data backups && sudo chown 1000:1000 data     # the website runs as user 1000 and writes images here
```

## 3. First start
```
docker compose -f deploy/docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f deploy/docker-compose.prod.yml --env-file .env.production logs -f app caddy
```
The first start builds the image (a few minutes), creates the database tables (the `migrate` job), starts the website, and Caddy requests the certificate (the DNS record must already point here). Open `https://your-domain/api/health`: it should say `{"status":"ok"}`.

Create the Owner account (no sample data, no default password):
```
docker compose -f deploy/docker-compose.prod.yml --env-file .env.production run --rm \
  -e OWNER_EMAIL=you@example.com -e OWNER_NAME="Your Name" -e OWNER_PASSWORD='a-long-unique-password' migrate npm run create-owner
```
(password at least 12 characters; the command is stored in the shell history, so run `history -c` afterwards or change the password in Admin later). Sign in at `/login`, which takes you to Admin. Then, in Admin: **Store settings** (name, shipping, bank details, payment methods, return window), **Categories** and **Products**, **Storefront sections**, **Offers**, **Notifications** (email and WhatsApp), **Staff**.

Add the starter catalogue only on a test server: `docker compose ... run --rm migrate npm run db:seed` (it adds sample data; do not run it on the live shop).

## 4. Scheduled jobs
Copy the lines from `deploy/cron.example` into `crontab -e` on the server and replace the secret and address: queued messages every 5 minutes, housekeeping daily, backup daily.

## 5. Backups (do this before you take orders)
- `./deploy/backup.sh` writes a database dump and an archive of `data/` (images, receipts and the **secrets key**) into `backups/`, checks the dump can be read back, and keeps 14 days.
- **A backup that only lives on the same server is not a backup.** Set `BACKUP_RCLONE_REMOTE=remote:bucket` (after `rclone config`) so each run copies off the server, or copy the `backups/` folder elsewhere another way.
- Backups contain customer data and the key that decrypts saved email/WhatsApp passwords. Encrypt them for off-site storage: put a long passphrase in a file (`chmod 600`) and set `BACKUP_GPG_PASSPHRASE_FILE=/path/to/file`. **Keep the passphrase somewhere other than the server**, or you cannot restore.
- **Practise a restore** on a test server before you rely on it: `./deploy/restore.sh backups/db-....dump backups/files-....tar.gz` (it asks you to type RESTORE).

## 5b. Monitoring
Add `https://your-domain/api/health` to a free uptime monitor (it also checks the database) with email/SMS alerts. Look at `docker compose ... logs app` when something misbehaves.

## 5c. Logs and error alerts

- Live log: `docker compose -f deploy/docker-compose.prod.yml logs -f app`. Each line is JSON; errors have `"level":"error"`. Set `LOG_LEVEL=warn` in `.env.production` to quieten it.
- Errors are also listed in **Admin > Errors**, and the Owner is emailed (max one email per problem per hour). Set the alert address in Admin > Notifications and press "Send a test email" on the Errors screen once after setup. Alerts need working email details; without them you only see the log and the Errors screen.
- If the whole server or database is down nothing can email you: use an external uptime monitor on `/api/health` as well.

## 6. Updating to a new version
1. Copy the new version over the folder (keep `.env.production`, `data/`, `backups/`).
2. `./deploy/update.sh`

It takes a backup, keeps the running version as `previous`, builds, applies database updates, starts, waits for the health check, and **goes back to the previous version automatically** if it never becomes healthy.

## 7. Rolling back
- Code problem: `./deploy/rollback.sh` (restarts the previous version).
- Data problem (a bad update changed or lost data): `./deploy/restore.sh` with the backup that `update.sh` made just before the update.
- Database changes only ever add things, so older code normally runs on a newer database. Do not edit migration files that were already applied.

## 8. Security checklist before the first real order
- [ ] `npm run check:env`-style review of `.env.production` (in the container: `docker compose ... run --rm -e NODE_ENV=production migrate npm run check:env`): no PROBLEM lines.
- [ ] HTTPS works and `http://` redirects to it. The padlock shows for your domain.
- [ ] Owner password is long and unique; the sandbox/test owner account does not exist on the live server.
- [ ] `ufw status` shows only 22, 80, 443. `docker compose ps` shows no database port published.
- [ ] A backup ran, was copied off the server, and a restore was practised.
- [ ] Cron lines installed; `/api/jobs/notifications` returns 200 when called by hand with the secret.
- [ ] A test order placed, confirmed, shipped and delivered; a test return and refund recorded.
- [ ] Email test sent from Admin > Notifications arrives (check spam). WhatsApp: templates approved in Meta first.
- [ ] Return Policy page, delivery charges and bank details reviewed by you.
- [ ] Terms and Privacy pages exist (not built: needs your wording; see HANDOVER.md).
- [ ] Server updates turned on (`unattended-upgrades`) and a reminder to run `./deploy/update.sh` after new releases.

## Without Docker
`npm ci && npm run build`, then run `node .next/standalone/server.js` (copy `.next/static` to `.next/standalone/.next/static`) behind any HTTPS reverse proxy (Caddy or nginx), with the variables from `.env.example` set, and `npm run db:migrate` before each start. The backup and restore scripts work with `DATABASE_URL=... ./deploy/backup.sh`.
