/**
 * Run before going live: `npm run check:env` (with NODE_ENV=production and your real .env loaded).
 * Prints what is missing or unsafe. Exits with an error if anything must be fixed.
 */
import "./load-env";

const prod = process.env.NODE_ENV === "production";
const problems: string[] = [], warnings: string[] = [];
const env = (k: string) => (process.env[k] ?? "").trim();

if (!env("DATABASE_URL")) problems.push("DATABASE_URL is not set");
if (!env("APP_URL")) problems.push("APP_URL is not set (used in emailed links, the sitemap and canonical links)");
else if (prod && !/^https:\/\//.test(env("APP_URL"))) problems.push("APP_URL should start with https:// in production");
if (!env("CRON_SECRET")) warnings.push("CRON_SECRET is not set: the scheduled jobs (/api/jobs/notifications and /api/jobs/maintenance) are switched off");
else if (env("CRON_SECRET").length < 24) problems.push("CRON_SECRET is too short (use 24+ random characters)");
if (!env("SECRETS_KEY") && !env("SECRETS_KEY_FILE")) warnings.push("No SECRETS_KEY or SECRETS_KEY_FILE: a key file is created in data/ on first use. Back it up separately from the database.");
if (!env("UPLOAD_DIR")) warnings.push("UPLOAD_DIR is not set: images and receipts go in ./data/uploads. Make sure that folder is backed up.");
if (!env("SMTP_HOST")) warnings.push("SMTP_HOST is not set: emails go only to the server log unless you save SMTP details in Admin > Notifications");
if (env("SMTP_INSECURE_TLS") === "true") problems.push("SMTP_INSECURE_TLS=true disables certificate checks. For local test servers only");
if (env("WHATSAPP_API_BASE")) problems.push("WHATSAPP_API_BASE is for tests only. Remove it");
if (prod && /localhost|127\.0\.0\.1/.test(env("DATABASE_URL")) === false && !/sslmode=/.test(env("DATABASE_URL"))) warnings.push("DATABASE_URL has no sslmode: fine on the same server, but use sslmode=require for a remote database");

for (const w of warnings) console.log(`WARNING  ${w}`);
for (const p of problems) console.log(`PROBLEM  ${p}`);
if (!problems.length && !warnings.length) console.log("All checks passed.");
else if (!problems.length) console.log("\nNo blocking problems.");
process.exit(problems.length ? 1 : 0);
