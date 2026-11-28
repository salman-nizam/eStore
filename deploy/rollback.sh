#!/usr/bin/env bash
# Goes back to the previous version of the website code (saved by update.sh).
# It does NOT undo database changes. New versions only add to the database, so older code normally still works.
# If a new version damaged data, use restore.sh with the backup update.sh made just before.
set -euo pipefail
cd "$(dirname "$0")/.."
docker image inspect lighting-store:previous >/dev/null 2>&1 || { echo "there is no previous version saved" >&2; exit 1; }
docker tag lighting-store:previous lighting-store:latest
docker compose -f deploy/docker-compose.prod.yml --env-file .env.production up -d --no-build --no-deps app
echo "previous version restarted."
