# Backend backup — Sirājan Munīrā

Everything the site keeps on Supabase, copied to your Ubuntu machine so it can stand on its own:
the database (tables, rows, RLS policies, functions, **Auth users with their password hashes**),
every **Storage file** byte for byte, the Edge Function code, and the secrets you write into `backup.env`.
The same instructions, with your live schema, are on the site: **More → Backend Backup** (admin only).

সংক্ষেপে: `backup.env` পূরণ করুন → `backup.sh` চালান → `restore-local.sh` দিয়ে নিজের মেশিনে চালু করুন → `verify-local.sh` দিয়ে মিলিয়ে দেখুন।

## 1. One-time setup (Ubuntu 22.04 / 24.04)

```bash
sudo apt update && sudo apt install -y curl git ca-certificates gnupg jq
# Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
# PostgreSQL 17 client tools (pg_dump must be at least the server's version)
sudo apt install -y postgresql-common && sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt install -y postgresql-client-17
# Docker (needed by the Supabase CLI for dumps and for the local Supabase stack)
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker "$USER" && newgrp docker
# Supabase CLI, inside the project (run from the project root)
npm install --save-dev supabase && npx supabase --version
```

## 2. Secrets → `backup.env`

```bash
cp scripts/backup/backup.env.example scripts/backup/backup.env && chmod 600 scripts/backup/backup.env
nano scripts/backup/backup.env
```
The template says where each value is in the Supabase dashboard. The **Session pooler** connection string
works on normal (IPv4) internet; the direct one needs IPv6.

## 3. Make a backup

```bash
bash scripts/backup/backup.sh
```
Result in `~/sirajan-backups/<date_time>/`:

| Path | What |
|---|---|
| `db/roles.sql`, `db/schema.sql`, `db/data.sql` | Supabase CLI dumps (official format; restore into local Supabase or a new project) |
| `db/full.dump` | whole database with `pg_dump` (custom format; restore into any PostgreSQL) |
| `db/public-schema.sql` | readable schema of the app's tables |
| `storage/<bucket>/…` + `storage/storage-manifest.json` | every file + size, type and SHA-256 |
| `functions/`, `sql/` | Edge Function code, schema and migrations |
| `meta/row-counts.tsv`, `meta/INFO.txt`, `meta/SHA256SUMS`, `meta/backup.env` | for verification (and your secrets — keep the folder private) |

plus `sirajan-backup-<date_time>.tar.gz` (encrypted to `.tar.gz.gpg` when `BACKUP_GPG_PASSPHRASE` is set).

## 4. Restore on this machine and use it

```bash
bash scripts/backup/restore-local.sh ~/sirajan-backups/<date_time>
bash scripts/backup/verify-local.sh  ~/sirajan-backups/<date_time>
npx vite --mode backup-local            # the site, running on the local copy
```
`restore-local.sh` starts a local Supabase (Docker), restores roles → schema → data, uploads the Storage files,
rewrites file links to the local server and writes `.env.backup-local`. Log in with the same admin email and
password. Supabase Studio (table browser) opens at http://127.0.0.1:54323 and psql at
`postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

No Docker? `bash scripts/backup/restore-plain-postgres.sh ~/sirajan-backups/<date_time>` restores `full.dump`
into a normal PostgreSQL (`sudo apt install -y postgresql-17`) so you can query every table.

**No Docker, and the website should run on it too?** Use the local backend in `backend/` (FastAPI + PostgREST):
`python manage.py init-db --from-backup ~/sirajan-backups/<date_time>` imports the whole backup folder,
then `python run.py` and `npm run dev:local`. Steps: `backend/README.md`.
`full.dump` keeps privileges (who may read or call what) so that copy matches Supabase exactly; backups made
before v11.26.36 did not (the import then uses Supabase's defaults).

## 5. Automate

```bash
crontab -e
# every Sunday 03:30
30 3 * * 0  cd /path/to/sirajan-munira && bash scripts/backup/backup.sh >> ~/sirajan-backups/cron.log 2>&1
```
Keep one copy off this machine (external drive, or `rclone copy ~/sirajan-backups remote:sirajan-backups`).

## 6. If Supabase stops working for this project

1. Create a new Supabase project (or self-host: https://supabase.com/docs/guides/self-hosting/docker).
2. `psql "<new DB url>" --single-transaction -v ON_ERROR_STOP=1 -f db/roles.sql -f db/schema.sql -c 'SET session_replication_role = replica' -f db/data.sql`
3. `SUPABASE_URL=<new url> SUPABASE_SERVICE_ROLE_KEY=<new key> node scripts/backup/storage-upload.mjs <backup>/storage`
4. `psql "<new DB url>" -v old='<old>/storage/v1/object/public' -v new='<new>/storage/v1/object/public' -f scripts/backup/rewrite-storage-urls.sql`
5. Deploy the Edge Functions (`npx supabase functions deploy semantic-search --no-verify-jwt`, same for `embed-index`) and set `GEMINI_API_KEY` with `npx supabase secrets set`.
6. On Vercel, change `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, redeploy. Admin logins keep their passwords.
