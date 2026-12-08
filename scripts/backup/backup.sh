#!/usr/bin/env bash
# ============================================================================
# Full, standalone backup of the Sirājan Munīrā Supabase backend → your Ubuntu machine.
#   - database: roles, schema, data (incl. Auth users with their password hashes, RLS policies, functions)
#   - Storage: every file in the bucket(s), byte for byte, with a checksum manifest
#   - Edge Functions source, SQL migrations, your secrets file, row counts for verification
# Usage (from the project root):   bash scripts/backup/backup.sh
# Settings: scripts/backup/backup.env  (copy from backup.env.example)
# ============================================================================
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
ENV_FILE="${ENV_FILE:-$HERE/backup.env}"
c_y='\033[1;33m'; c_g='\033[1;32m'; c_r='\033[1;31m'; c_0='\033[0m'
log()  { printf "${c_y}▸${c_0} %s\n" "$*"; }
ok()   { printf "${c_g}✓${c_0} %s\n" "$*"; }
warn() { printf "${c_r}!${c_0} %s\n" "$*"; }
die()  { warn "$*"; exit 1; }

[ -f "$ENV_FILE" ] || die "Missing $ENV_FILE — run: cp scripts/backup/backup.env.example scripts/backup/backup.env, then fill it in."
set -a; # shellcheck disable=SC1090
source "$ENV_FILE"; set +a
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is empty in backup.env}"
: "${SUPABASE_URL:?SUPABASE_URL is empty in backup.env}"
[[ "$SUPABASE_DB_URL" == *"[YOUR-PASSWORD]"* ]] && die "Put your database password into SUPABASE_DB_URL (replace [YOUR-PASSWORD])."

STAMP="$(date +%Y-%m-%d_%H%M)"
BASE="${BACKUP_DIR:-$HOME/sirajan-backups}"
OUT="$BASE/$STAMP"
mkdir -p "$OUT"/{db,storage,functions,sql,meta}
chmod 700 "$BASE" "$OUT" 2>/dev/null || true
log "Backup folder: $OUT"

# ---- 1. tools ---------------------------------------------------------------
command -v psql >/dev/null    || die "psql not found. Install: sudo apt install -y postgresql-client-17   (see README.md)"
command -v pg_dump >/dev/null || die "pg_dump not found. Install: sudo apt install -y postgresql-client-17"
command -v node >/dev/null    || die "node not found. Install Node.js 20+ (see README.md)"
if command -v supabase >/dev/null; then SUPA=(supabase); else SUPA=(npx --yes supabase); fi

log "Connecting to the database…"
SERVER_NUM="$(psql "$SUPABASE_DB_URL" -Atc 'show server_version_num')" || die "Cannot connect. Check SUPABASE_DB_URL (Session pooler URI + password)."
SERVER_MAJOR="$((SERVER_NUM / 10000))"
DUMP_MAJOR="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"
ok "Connected — Postgres $SERVER_MAJOR (pg_dump $DUMP_MAJOR on this machine)"

# ---- 2. Supabase CLI dumps (official format; needed to restore into Supabase or a local Supabase) ----
if docker info >/dev/null 2>&1; then
  log "Supabase CLI: roles, schema, data…"
  "${SUPA[@]}" db dump --db-url "$SUPABASE_DB_URL" -f "$OUT/db/roles.sql" --role-only
  "${SUPA[@]}" db dump --db-url "$SUPABASE_DB_URL" -f "$OUT/db/schema.sql"
  "${SUPA[@]}" db dump --db-url "$SUPABASE_DB_URL" -f "$OUT/db/data.sql" --use-copy --data-only
  ok "roles.sql, schema.sql, data.sql"
else
  warn "Docker is not running: skipped the Supabase CLI dumps (restore-local.sh needs them). Start Docker and run again for a complete backup."
fi

# ---- 3. plain pg_dump of the whole database (works without Docker; restore-plain-postgres.sh) ----
if [ "$DUMP_MAJOR" -ge "$SERVER_MAJOR" ]; then
  log "pg_dump: whole database (custom format)…"
  # privileges are kept (who may read/call what): the local backend (backend/manage.py init-db) restores them exactly
  pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --file "$OUT/db/full.dump"
  pg_dump "$SUPABASE_DB_URL" --schema-only --no-owner --no-privileges --schema=public --file "$OUT/db/public-schema.sql"
  ok "full.dump, public-schema.sql"
else
  warn "pg_dump $DUMP_MAJOR is older than the server ($SERVER_MAJOR): install postgresql-client-$SERVER_MAJOR to get full.dump."
fi

# ---- 4. row counts (compared after a restore by verify-local.sh) ----
log "Counting rows…"
psql "$SUPABASE_DB_URL" -At -F $'\t' -f "$HERE/row-counts.sql" > "$OUT/meta/row-counts.tsv"
ok "$(wc -l < "$OUT/meta/row-counts.tsv") tables counted"

# ---- 5. Storage files ----
log "Downloading Storage files…"
SUPABASE_URL="$SUPABASE_URL" SUPABASE_SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-}" STORAGE_BUCKETS="${STORAGE_BUCKETS:-}" \
  node "$HERE/storage-download.mjs" "$OUT/storage"

# ---- 6. code that runs on Supabase + your notes ----
cp -r "$ROOT/supabase/functions/." "$OUT/functions/" 2>/dev/null || true
cp "$ROOT"/supabase/*.sql "$OUT/sql/" 2>/dev/null || true
cp -r "$ROOT/supabase/migrations" "$OUT/sql/" 2>/dev/null || true
cp "$ENV_FILE" "$OUT/meta/backup.env" && chmod 600 "$OUT/meta/backup.env"
{
  echo "Sirājan Munīrā backend backup"
  echo "created:          $(date -Iseconds)"
  echo "project ref:      ${SUPABASE_PROJECT_REF:-?}"
  echo "project url:      $SUPABASE_URL"
  echo "storage public:   $SUPABASE_URL/storage/v1/object/public"
  echo "postgres server:  $SERVER_MAJOR"
  echo "pg_dump:          $(pg_dump --version)"
  echo "supabase cli:     $("${SUPA[@]}" --version 2>/dev/null || echo 'not used')"
  echo "host:             $(uname -a)"
} > "$OUT/meta/INFO.txt"

# ---- 7. checksums, archive, encryption, retention ----
( cd "$OUT" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > meta/SHA256SUMS )
ok "checksums: meta/SHA256SUMS"
ARCHIVE="$BASE/sirajan-backup-$STAMP.tar.gz"
tar -C "$BASE" -czf "$ARCHIVE" "$STAMP"
if [ -n "${BACKUP_GPG_PASSPHRASE:-}" ]; then
  gpg --batch --yes --pinentry-mode loopback --passphrase "$BACKUP_GPG_PASSPHRASE" --symmetric --cipher-algo AES256 -o "$ARCHIVE.gpg" "$ARCHIVE" && rm -f "$ARCHIVE"
  ARCHIVE="$ARCHIVE.gpg"; ok "encrypted with gpg (AES-256)"
fi
KEEP="${KEEP_BACKUPS:-8}"
ls -1dt "$BASE"/20??-??-??_???? 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -rf
ls -1t "$BASE"/sirajan-backup-*.tar.gz* 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f

echo
ok "Backup complete"
echo "   folder:  $OUT"
echo "   archive: $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"
echo "   next:    bash scripts/backup/restore-local.sh \"$OUT\"   (restore + test on this machine)"
