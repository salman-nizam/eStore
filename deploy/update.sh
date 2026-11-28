#!/usr/bin/env bash
# Installs a new version that you have already copied into this folder. Backs up first, and goes back by itself if the new version does not start.
#   ./deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f deploy/docker-compose.prod.yml --env-file .env.production)
[ -f .env.production ] || { echo "missing .env.production" >&2; exit 1; }

echo "1/5 backup"; ./deploy/backup.sh
echo "2/5 keeping the running version for rollback"
docker image inspect lighting-store:latest >/dev/null 2>&1 && docker tag lighting-store:latest lighting-store:previous || echo "(no previous version yet)"
echo "3/5 building the new version"; "${COMPOSE[@]}" build
echo "4/5 updating the database and starting"; "${COMPOSE[@]}" up -d
echo "5/5 checking it is healthy"
for i in $(seq 1 30); do
  if "${COMPOSE[@]}" exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then echo "OK: the new version is running."; exit 0; fi
  sleep 3
done
echo "The new version did not become healthy. Going back to the previous version..." >&2
./deploy/rollback.sh
exit 1
