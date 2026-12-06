#!/bin/bash
# EID-802: one run of sync-sepolia-agents.mjs on the 8004-sync droplet. Usage: sync-sepolia-agents.sh [incremental|full]
# Installed at /opt/8004/eid-802/ with the .mjs beside it; cron: /etc/cron.d/8004-sepolia-agents. Uses the existing
# entity-migrate writer URIs (Sepolia target = readWrite on EntityId; mainnet target only read here). Backups of replaced
# documents: /opt/8004/backups/eid-802 (kept 14 days). Log: /var/log/8004-sepolia-agents.log.
set -euo pipefail
MODE="${1:-incremental}"
DIR=/opt/8004/eid-802
LOG=/var/log/8004-sepolia-agents.log
IMAGE=registrychain/8004-sync:255fac3
exec 9>/tmp/8004-sepolia-agents.lock
if ! flock -n 9; then echo "$(date -Is) busy, skipping $MODE" >> "$LOG"; exit 0; fi
S_URI=$(grep '^ENTITY_MIGRATE_TARGET_URI=' /opt/8004/entity-migrate.env | cut -d= -f2-)
M_URI=$(grep '^ENTITY_MIGRATE_TARGET_URI=' /opt/8004/entity-migrate-mainnet.env | cut -d= -f2-)
export S_URI M_URI
docker run --rm --name "8004-sepolia-agents-$MODE" --memory=3g -e NODE_OPTIONS=--max-old-space-size=2600 \
  -e S_URI -e M_URI -e MODE="$MODE" -e APPLY="${APPLY:-true}" \
  -v "$DIR/sync-sepolia-agents.mjs:/app/sync.mjs:ro" -v "$DIR/state:/state" -v /opt/8004/backups/eid-802:/backup \
  --entrypoint node "$IMAGE" sync.mjs >> "$LOG" 2>&1 && rc=0 || rc=$?
[ "$rc" = 0 ] || echo "$(date -Is) $MODE exit $rc" >> "$LOG"
find /opt/8004/backups/eid-802 -name 'sepolia-agents-*.json' -mtime +14 -delete
exit "$rc"
