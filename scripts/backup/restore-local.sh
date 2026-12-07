#!/usr/bin/env bash
# ============================================================================
# Restore a backup (made by backup.sh) into a LOCAL Supabase stack on this machine (Docker), copy the
# Storage files into it, point file links at it, and prepare the site to run against it.
# Usage (from the project root):   bash scripts/backup/restore-local.sh ~/sirajan-backups/2026-12-08_0320
# Afterwards:                      bash scripts/backup/verify-local.sh ~/sirajan-backups/2026-12-08_0320
# ============================================================================
set -Eeuo pipefail
B="$(cd "${1:?Usage: restore-local.sh <backup folder>}" && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
[ -f "$HERE/backup.env" ] && { set -a; source "$HERE/backup.env"; set +a; }
WORK="${LOCAL_SUPABASE_DIR:-$HOME/sirajan-local}"
log()  { printf '\033[1;33m▸\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m!\033[0m %s\n' "$*"; exit 1; }

for f in roles.sql schema.sql data.sql; do [ -s "$B/db/$f" ] || die "$B/db/$f is missing — make the backup with Docker running (backup.sh step 2)."; done
docker info >/dev/null 2>&1 || die "Docker is not running. Start it:  sudo systemctl start docker"
command -v psql >/dev/null || die "psql missing: sudo apt install -y postgresql-client-17"
if command -v supabase >/dev/null; then SUPA=(supabase); else SUPA=(npx --yes supabase); fi

mkdir -p "$WORK"; cd "$WORK"
if [ ! -f supabase/config.toml ]; then log "Creating local Supabase project in $WORK"; echo N | "${SUPA[@]}" init >/dev/null; fi
log "Starting local Supabase (first time downloads the Docker images, a few minutes)…"
"${SUPA[@]}" start >/dev/null
eval "$("${SUPA[@]}" status -o env | grep -E '^(API_URL|DB_URL|ANON_KEY|SERVICE_ROLE_KEY|STUDIO_URL)=')"
ok "Local Supabase is up: API $API_URL · Studio $STUDIO_URL"

log "Emptying the local database…"
"${SUPA[@]}" db reset --local >/dev/null 2>&1 || true

log "Restoring roles, schema and data…"
psql "$DB_URL" --quiet --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$B/db/roles.sql" --file "$B/db/schema.sql" \
  --command 'SET session_replication_role = replica' --file "$B/db/data.sql" >/dev/null
ok "Database restored"

log "Uploading Storage files…"
SUPABASE_URL="$API_URL" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node "$HERE/storage-upload.mjs" "$B/storage"

OLD="$(grep -E '^storage public:' "$B/meta/INFO.txt" | awk '{print $3}')"
if [ -n "$OLD" ]; then
  log "Pointing file links at the local Storage…"
  psql "$DB_URL" --quiet -v old="$OLD" -v new="$API_URL/storage/v1/object/public" -f "$HERE/rewrite-storage-urls.sql"
fi

cat > "$ROOT/.env.backup-local" <<ENV
# Written by restore-local.sh — run the site against the LOCAL backup:  npx vite --mode backup-local
VITE_SUPABASE_URL=$API_URL
VITE_SUPABASE_ANON_KEY=$ANON_KEY
VITE_SUPABASE_STORAGE_BUCKET=${STORAGE_BUCKETS%%,*}
SUPABASE_URL=$API_URL
SUPABASE_ANON_KEY=$ANON_KEY
ENV
[ -n "${GEMINI_API_KEY:-}" ] && printf 'GEMINI_API_KEY=%s\n' "$GEMINI_API_KEY" > "$WORK/supabase/functions.env"
mkdir -p "$WORK/supabase/functions" && cp -r "$B/functions/." "$WORK/supabase/functions/" 2>/dev/null || true

echo
ok "Restore finished"
echo "   Check it:         bash scripts/backup/verify-local.sh \"$B\""
echo "   Browse the data:  $STUDIO_URL   (Supabase Studio, local)"
echo "   psql:             psql \"$DB_URL\""
echo "   Run the site:     cd \"$ROOT\" && npx vite --mode backup-local   → log in with the same admin email + password"
echo "   Edge functions:   cd \"$WORK\" && ${SUPA[*]} functions serve --env-file supabase/functions.env"
echo "   Stop everything:  cd \"$WORK\" && ${SUPA[*]} stop"
