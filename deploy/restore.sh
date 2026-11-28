#!/usr/bin/env bash
# Puts a backup back. THIS REPLACES THE CURRENT DATABASE (and, if you give a files archive, the data folder).
#   ./deploy/restore.sh backups/db-YYYYmmdd-HHMMSS.dump [backups/files-YYYYmmdd-HHMMSS.tar.gz]
#   DATABASE_URL=postgres://... ./deploy/restore.sh ...      directly against a database (also used for testing)
# Encrypted (.gpg) backups: set BACKUP_GPG_PASSPHRASE_FILE.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${1:?usage: restore.sh <db dump> [files archive]}"; FILES="${2:-}"
[ -f "$DB" ] || { echo "no such file: $DB" >&2; exit 1; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT; chmod 700 "$TMP"
plain() { case "$1" in *.gpg) gpg --batch --yes --pinentry-mode loopback --passphrase-file "${BACKUP_GPG_PASSPHRASE_FILE:?set BACKUP_GPG_PASSPHRASE_FILE}" -d -o "$TMP/$(basename "${1%.gpg}")" "$1" && echo "$TMP/$(basename "${1%.gpg}")";; *) echo "$1";; esac; }
DBF="$(plain "$DB")"; pg_restore --list "$DBF" >/dev/null 2>&1 || { echo "that is not a readable database backup" >&2; exit 1; }

echo "This will REPLACE the current database${FILES:+ and the data folder} with the backup. Type RESTORE to continue:"
read -r answer; [ "$answer" = "RESTORE" ] || { echo "cancelled"; exit 1; }

COMPOSE=(docker compose -f deploy/docker-compose.prod.yml --env-file .env.production)
if [ -n "${DATABASE_URL:-}" ]; then
  pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$DATABASE_URL" "$DBF"
else
  "${COMPOSE[@]}" stop app
  "${COMPOSE[@]}" exec -T db pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error -U store -d store < "$DBF"
fi
if [ -n "$FILES" ]; then
  F="$(plain "$FILES")"; tar -tzf "$F" >/dev/null
  DATA_DIR="${DATA_DIR:-./data}"; mkdir -p "$DATA_DIR"
  tar -xzf "$F" -C "$(dirname "$DATA_DIR")"
fi
[ -n "${DATABASE_URL:-}" ] || "${COMPOSE[@]}" up -d
echo "restored. Check the shop, then sign in to Admin and look at a recent order."
