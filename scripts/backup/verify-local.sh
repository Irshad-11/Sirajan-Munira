#!/usr/bin/env bash
# ============================================================================
# Checks that a restored local copy matches the backup: row counts per table, Storage files, the REST API
# answering with the anon key, a file being served, and the admin user being present.
# Usage: bash scripts/backup/verify-local.sh <backup folder> [database url]
# ============================================================================
set -Eeuo pipefail
B="$(cd "${1:?Usage: verify-local.sh <backup folder> [db url]}" && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$HERE/backup.env" ] && { set -a; source "$HERE/backup.env"; set +a; }
WORK="${LOCAL_SUPABASE_DIR:-$HOME/sirajan-local}"
if command -v supabase >/dev/null; then SUPA=(supabase); else SUPA=(npx --yes supabase); fi
DB="${2:-}"
if [ -z "$DB" ]; then
  eval "$(cd "$WORK" && "${SUPA[@]}" status -o env | grep -E '^(API_URL|DB_URL|ANON_KEY)=')"; DB="$DB_URL"
fi
pass=0; fail=0
P() { printf '\033[1;32mPASS\033[0m %s\n' "$*"; pass=$((pass + 1)); }
F() { printf '\033[1;31mFAIL\033[0m %s\n' "$*"; fail=$((fail + 1)); }

echo "== Row counts (backup → local)"
psql "$DB" -At -F $'\t' -f "$HERE/row-counts.sql" > /tmp/sm-local-counts.tsv
while IFS=$'\t' read -r t n; do
  m="$(awk -F'\t' -v t="$t" '$1 == t { print $2 }' /tmp/sm-local-counts.tsv)"
  if [ "$m" = "$n" ]; then P "$(printf '%-34s %8s' "$t" "$n")"; else F "$(printf '%-34s backup %s, local %s' "$t" "$n" "${m:-missing}")"; fi
done < "$B/meta/row-counts.tsv"

echo "== Storage files"
want="$(node -e "const m=require('$B/storage/storage-manifest.json');console.log(m.buckets.reduce((n,b)=>n+b.files.length,0))")"
have="$(psql "$DB" -Atc "select count(*) from storage.objects")"
[ "$have" -ge "$want" ] && P "storage.objects: $have (backup has $want files)" || F "storage.objects: $have, backup has $want files"
( cd "$B" && sha256sum --quiet -c meta/SHA256SUMS ) && P "backup files match their checksums" || F "checksum mismatch inside the backup folder"

if [ -n "${API_URL:-}" ]; then
  echo "== API"
  code="$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/books?select=id&limit=1" -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ANON_KEY")"
  [ "$code" = 200 ] && P "REST API answers with the anon key (books)" || F "REST API returned $code"
  f1="$(node -e "const m=require('$B/storage/storage-manifest.json');const b=m.buckets.find(b=>b.files.length);if(b)console.log(b.id+'/'+b.files[0].path)")"
  if [ -n "$f1" ]; then
    code="$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/storage/v1/object/public/$f1")"
    [ "$code" = 200 ] && P "Storage serves $f1" || F "Storage returned $code for $f1 (private bucket? then this is expected)"
  fi
fi
echo "== Auth"
users="$(psql "$DB" -Atc "select string_agg(email, ', ') from auth.users")"
[ -n "$users" ] && P "admin login(s) restored: $users" || F "no users in auth.users"

echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
