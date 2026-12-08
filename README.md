# Sirājan Munīrā (সৃজন মুনীরা)

An imprint of Safeenah — a book-annotation and knowledge-archiving platform.

> **Local backend: fully supported.** The site runs on Supabase (default) **or** on your own machine with the
> Supabase-compatible backend in `backend/` (FastAPI + PostgREST + PostgreSQL 17, no Docker). Same code, same data,
> same admin logins: `npm run dev` → Supabase, `npm run dev:local` → local backend ("Local backend" shows in the footer).

## Run on your own machine (Ubuntu, no Docker)

Three steps: **1. take a backup of Supabase → 2. start the backend → 3. start the website.**

### Once: install the tools

```bash
sudo apt update
sudo apt install -y curl git ca-certificates gnupg python3-venv postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y          # PostgreSQL's own apt repository
sudo apt install -y postgresql-17 postgresql-client-17 postgresql-17-pgvector
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
pg_lsclusters                                                             # note the port of version 17 (5432 or 5433)
sudo -u postgres createuser -p 5433 -s "$USER"                            # your database user; use the port from above
```

### 1. Backup from Supabase

```bash
cd ~/sirajan-munira-ai
npm ci                                                                    # JavaScript packages (once per checkout)
cp scripts/backup/backup.env.example scripts/backup/backup.env && chmod 600 scripts/backup/backup.env
nano scripts/backup/backup.env                                            # project URL, keys, DB password, Session-pooler URI
set -a; source scripts/backup/backup.env; set +a
psql "$SUPABASE_DB_URL" -c "select version();"                            # connection check
PATH=/usr/lib/postgresql/17/bin:$PATH bash scripts/backup/backup.sh       # → ~/sirajan-backups/<date_time>/
```
`SUPABASE_DB_URL` must be the **Session pooler** URI (`postgres.<ref>@aws-…pooler.supabase.com:5432`); the direct
`db.<ref>.supabase.co` address needs IPv6. Details: `scripts/backup/README.md`.

### 2. Start the backend

```bash
cd ~/sirajan-munira-ai/backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py setup                                                    # once: secrets, keys, site env file
python manage.py init-db --from-backup ~/sirajan-backups/<date_time>      # database + files + login users
python manage.py check
python run.py                                                             # API on http://127.0.0.1:8000 (Ctrl+C stops)
```
Next time only: `cd ~/sirajan-munira-ai/backend && source .venv/bin/activate && python run.py`.

### 3. Start the website (second terminal)

```bash
cd ~/sirajan-munira-ai
npm run dev:local                                                         # http://localhost:5173 on the local backend
```
Log in with your usual admin email and password. Back to Supabase: `npm run dev`.

Optional self-test (29 checks with the same client library the site uses):
`node backend/tests/compat_check.mjs you@example.com 'password'`. Full guide in Bengali, all commands and
troubleshooting: **`backend/README.md`**.

## Setup (Supabase)

```
unzip sirajan-munira-ai.zip
cd sirajan-munira-ai
npm ci
npm run dev
```

Before running, copy `.env.example` to `.env` and fill in your Supabase project's
values (Project Settings → API):

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_SUPABASE_STORAGE_BUCKET=sirajan-munira-media
```

Then, in the Supabase SQL Editor, run `supabase/schema.sql` once. It creates every
table, Row Level Security policy, the Storage bucket, and a full set of demo
content (books, headings, collections, drafts, messages, analytics rows) so the
app has something to show immediately.

Finally, create your admin account under **Authentication → Users → Add user**
(email + password) — there is no in-app signup by design. Click "Admin Login"
in the site's bottom-right corner (or nav bar) to log in.

## What's demoed out of the box

- 5 books (4 visible, 1 hidden — try toggling it as admin)
- Rich-text findings with headings, blockquotes, an accordion, a bulleted and
  a numbered list, and highlighted text
- 3 collections with headings already assigned
- A draft folder with 2 notes
- 2 sample contact messages (one read, one unread)
- ~100 rows of coarse, no-PII analytics events across the last 30 days

## Project layout

Code is intentionally kept in a small number of dense, feature-grouped files
rather than split into many tiny ones (see `src/lib`, `src/components`,
`src/pages`).

- `src/lib/supabase.ts` — Supabase client, types, and every data-access function
- `src/lib/context.tsx` — admin auth + reader preferences (theme/font/bookmarks)
- `src/lib/richtext.tsx` — read-only rich text renderer + Markdown/plain-text export
- `src/components/Editor.tsx` — the WYSIWYG editor (TipTap) incl. custom accordion
  and annotated-image nodes, and a custom link popup
- `src/components/Layout.tsx` — nav, footer, admin login box, settings panel
- `src/pages/*` — one file per major site section (Bookshelf, BookPage,
  Collections, Drafts, Search, Analytics, Landing, static pages)
- `supabase/schema.sql` — full schema, RLS policies, storage bucket, demo data
- `scripts/backup/` — full Supabase backup to Ubuntu (database, logins, files, secrets)
- `backend/` — Supabase-compatible local backend (FastAPI + PostgREST); see `backend/README.md`

## Backup (v11)

As admin, **More → Backend Backup** (`/admin/backup`) explains how the backend runs, shows the live schema
and walks through a complete standalone backup on Ubuntu with the scripts in `scripts/backup/`
(database incl. Auth users, every Storage file, Edge Functions, secrets, verification). The quick browser
export/import (JSON + ZIP of linked files) lives there too. See `scripts/backup/README.md`.

## Login security (v11)

**More → Login security** (`/admin/security`): active logins per device, remote logout, login history,
failed attempts with device/IP, locks. Logins end after 3 days; 3 failed tries → 10-minute lock that doubles.
Needs `supabase/migrations/20261208_v11_security_backup.sql` (run once in the SQL Editor).

## Notes & known trade-offs

- Site-wide search over heading bodies is a client-side substring scan across
  fetched rows — fine at the intended scale of a single-admin archive; swap in
  a Postgres `tsvector` + GIN index if the heading count grows very large.
- Image annotation is a simple canvas dot-brush merged onto the image and
  stored as a data URL in the heading's content; it is not a full drawing
  suite, in keeping with the SRS's "basic canvas draw/highlight" scope.
- The landing page's 3D book is procedural (Three.js primitives via
  react-three-fiber) rather than a sourced 3D asset — see SRS §7.

## AI integration (new)

Deploy on Vercel as usual. `vercel.json` rewrites the AI URLs to one serverless function (`api/ai.js`), which reads Supabase with the public anon key (RLS applies; hidden books are never exported). Make sure the Vercel env vars `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set (the function also accepts `SUPABASE_URL` / `SUPABASE_ANON_KEY`).

| URL | What |
|---|---|
| `/ai/ask/<question>` | **One link per question** (v11): best findings by meaning, full text, page, ID — plain text for ChatGPT, Gemini, Claude |
| `/ai/fulltext.txt` | Full text of every finding of every book in one file (`?book=<key>` for one book) |
| `/ai/catalog.txt`, `/ai.txt` | Every finding in one list · short guide for assistants |
| `/llms.txt` | Index of books + collections for AI agents |
| `/ai-integration` | Human guide, prompt generator |
| `/ai-integration/SKILL.md`, `SEARCH.md`, `CITATION.md` | Raw instructions for agents |
| `/book/<slug>.txt` / `.json` / `/download?format=txt\|json` | Complete findings (TXT is split with a `CONTINUE WITH` link if > ~3.8 MB) |
| `/collections/<id>.txt` / `.json` | Topic collection export |
| `/ai-integration/search?q=…&mode=auto\|exact\|keyword\|semantic&book=<slug>` | Server-side search over all books |
| `/ai-integration/verify?text=…` | Exact / partial / no-match quotation check |
| `/ai-integration/test` | Endpoint self-test |

`npm run dev` serves the same endpoints locally. No database changes are required. Semantic mode reuses the existing `semantic-search` edge function.


## Collections, guide & migration notes (v2)

New pages: `/collections/import` (paste AI JSON, validate, save Temporary/Local/Global), `/my-collections`, `/guide` (Bengali reader's guide), plus whole-book search, Jump box and Cite/Add buttons on every book page.

**Migration:** no database changes. Redeploy; keep the same env vars. Old URLs keep working (`/book/<slug>.txt|.json`, `/download`, `?from=`; Bengali slugs also reachable as `/book/book-<8 id chars>`). AI files changed format: parts end with `NEXT:`/`END OF BOOK` (the old `CONTINUE WITH` line is gone) and no longer contain a disclaimer. Local collections live in the browser (`localStorage`, key `sm_local_collections_v1`).

**Tuning:** `AI_PART_BYTES` (default ≈ 60000) sets text-part size. Data-quality report: `/ai-integration/quality`. Self-test (admin menu): `/ai-integration/test`.