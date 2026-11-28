#!/usr/bin/env bash
# Makes a backup of the database and of the files (images, receipts, secrets key).
#   ./deploy/backup.sh                 on the server (uses the docker stack)
#   DATABASE_URL=postgres://... ./deploy/backup.sh     directly against a database (also used for testing)
# Settings (optional): BACKUP_DIR (default ./backups), KEEP_DAYS (default 14), DATA_DIR (default ./data),
#   BACKUP_GPG_PASSPHRASE_FILE (encrypt the backup with this passphrase), BACKUP_RCLONE_REMOTE (e.g. mybucket:shop-backups)
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
BACKUP_DIR="${BACKUP_DIR:-./backups}"; KEEP_DAYS="${KEEP_DAYS:-14}"; DATA_DIR="${DATA_DIR:-./data}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
DB_FILE="$BACKUP_DIR/db-$STAMP.dump"; FILES="$BACKUP_DIR/files-$STAMP.tar.gz"

if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$DB_FILE"
else
  docker compose -f deploy/docker-compose.prod.yml --env-file .env.production exec -T db pg_dump -U store -d store --format=custom --no-owner --no-privileges > "$DB_FILE"
fi
[ -s "$DB_FILE" ] || { echo "ERROR: the database backup is empty" >&2; rm -f "$DB_FILE"; exit 1; }
pg_restore --list "$DB_FILE" >/dev/null 2>&1 || { echo "ERROR: the database backup could not be read back" >&2; exit 1; }

if [ -d "$DATA_DIR" ]; then tar -czf "$FILES" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")"; else echo "note: no $DATA_DIR folder, files not backed up" >&2; FILES=""; fi

OUT=("$DB_FILE"); [ -n "$FILES" ] && OUT+=("$FILES")
if [ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" ]; then
  command -v gpg >/dev/null || { echo "ERROR: gpg is not installed" >&2; exit 1; }
  ENC=()
  for f in "${OUT[@]}"; do gpg --batch --yes --pinentry-mode loopback --passphrase-file "$BACKUP_GPG_PASSPHRASE_FILE" --symmetric --cipher-algo AES256 -o "$f.gpg" "$f" && rm -f "$f"; ENC+=("$f.gpg"); done
  OUT=("${ENC[@]}")
fi
chmod 600 "${OUT[@]}"
find "$BACKUP_DIR" -maxdepth 1 \( -name 'db-*' -o -name 'files-*' \) -mtime +"$KEEP_DAYS" -delete

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  command -v rclone >/dev/null || { echo "ERROR: rclone is not installed" >&2; exit 1; }
  rclone copy "${OUT[@]}" "$BACKUP_RCLONE_REMOTE" --no-traverse
  echo "copied off the server to $BACKUP_RCLONE_REMOTE"
else
  echo "WARNING: this backup is only on this server. Copy $BACKUP_DIR somewhere else too (see docs/DEPLOYMENT.md)." >&2
fi
printf 'backup written:\n'; printf '  %s\n' "${OUT[@]}"
