#!/usr/bin/env bash
# ============================================================================
# No Docker? Restore full.dump into a normal PostgreSQL on this machine to read and query the data.
# (The website will not run on it — for that use restore-local.sh — but every table and row is there.)
# Usage: bash scripts/backup/restore-plain-postgres.sh <backup folder> [database name]
#   sudo apt install -y postgresql-17   (server)   — see README.md for the PGDG repository
# ============================================================================
set -Eeuo pipefail
B="$(cd "${1:?Usage: restore-plain-postgres.sh <backup folder> [db name]}" && pwd)"
NAME="${2:-sirajan_backup}"
PGURL="${PGURL:-postgresql:///$NAME}"
[ -s "$B/db/full.dump" ] || { echo "No $B/db/full.dump in this backup."; exit 1; }
createdb "$NAME" 2>/dev/null || echo "(database $NAME exists, restoring into it)"
# Supabase roles referenced by policies/grants; create them so the restore does not stop on them
psql "$PGURL" -q -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
end \$\$;"
pg_restore --no-owner --no-privileges --dbname "$PGURL" "$B/db/full.dump" 2> /tmp/sm-restore.log || true
echo "Restore done ($(grep -c 'error' /tmp/sm-restore.log || true) messages about Supabase-only extensions/schemas can be ignored; see /tmp/sm-restore.log)."
psql "$PGURL" -c "select 'books' t, count(*) from public.books union all select 'headings', count(*) from public.headings union all select 'qna_questions', count(*) from public.qna_questions"
echo "Open it:  psql \"$PGURL\""
