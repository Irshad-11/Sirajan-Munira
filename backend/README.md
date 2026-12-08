# Local backend: Supabase ছাড়া, Docker ছাড়া

এই ফোল্ডারে আছে Supabase-এর মতো কাজ করা একটা backend। এটা নিজের Ubuntu মেশিনে চলে। Site-এর কোড একই থাকে, শুধু কোন ঠিকানায় যাবে সেটা বদলায়।

```
http://127.0.0.1:8000
├── /rest/v1/*       → PostgREST (Supabase নিজেও এটাই চালায়): table, RPC function, Row Level Security
├── /auth/v1/*       → login, token refresh, logout (Supabase Auth-এর মতো)
├── /storage/v1/*    → ছবি আর ফাইল, এই মেশিনের disk-এ (Supabase Storage-এর মতো)
└── /functions/v1/*  → semantic-search, embed-index (Edge Function-এর Python version)
        │
        └── PostgreSQL 17 (তোমার Supabase backup থেকে)
```

- **`npm run dev`** চালালে site আগের মতোই **Supabase** ব্যবহার করবে। কিছু বদলাতে হবে না।
- **`npm run dev:local`** চালালে site এই **local backend** ব্যবহার করবে, আর footer-এ **"Local backend"** লেখা দেখাবে।

Backup থেকে যা যা আসে: সব data, admin login (একই password, কারণ Supabase bcrypt hash রাখে), Login security-র ইতিহাস, ছবি আর ফাইল। ছবির লিংকগুলো নিজে থেকেই local ঠিকানায় বদলে যায়।

---

## একবার যা install করতে হবে

```bash
sudo apt update
sudo apt install -y python3-venv postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y      # PostgreSQL-এর নিজস্ব repository (PGDG)
sudo apt install -y postgresql-17 postgresql-client-17 postgresql-17-pgvector
```
- আগে install করে থাকলে আবার লাগবে না।
- `postgresql-17-pgvector` লাগে meaning search-এর table-এর জন্য, কারণ তোমার Supabase-এ `vector` extension আছে।

PostgreSQL-এ তোমার Ubuntu user-কে superuser বানাও (একবারই)। `pg_lsclusters` চালালে 17-এর পাশে একটা port দেখাবে, নিচের `5433`-এর জায়গায় সেটা দেবে। শুধু 17 install থাকলে সাধারণত `5432`, 16-ও থাকলে 17 পায় `5433`। setup পরে নিজেই port খুঁজে নেয়।
```bash
pg_lsclusters
sudo -u postgres createuser -p 5433 -s "$USER"
```

## ১. Python environment

```bash
cd ~/sirajan-munira-ai/backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```
পরে প্রতিবার নতুন terminal খুললে শুধু `cd ~/sirajan-munira-ai/backend && source .venv/bin/activate` দিলেই হবে।

## ২. Setup (একবারই)

```bash
python manage.py setup
```
এটা যা করে:
- নতুন secret আর key বানিয়ে `backend/.env`-এ লেখে
- PostgreSQL 17-এর port নিজে থেকে খুঁজে নেয়
- `scripts/backup/backup.env` থাকলে সেখান থেকে Gemini key আর তোমার Supabase-এর ঠিকানা কপি করে
- site-এর জন্য `.env.localbackend.local` ফাইল বানায়

## ৩. Database: তোমার Supabase backup থেকে

```bash
python manage.py init-db --from-backup ~/sirajan-backups/2026-12-08_1304
```
এটা `db/full.dump` restore করে, `storage/` থেকে ফাইলগুলো কপি করে (checksum মিলিয়ে), আর ছবির লিংক local ঠিকানায় বদলে দেয়।

- আবার চালাতে চাইলে **আগে `python run.py` বন্ধ করো** (`Ctrl+C`), তারপর শেষে `--force` যোগ করো। এতে পুরনো local database মুছে নতুন করে বানাবে। আগের ফাইলগুলো `storage_data.old-<সময়>` নামে সরিয়ে রাখে। দরকার না হলে পরে মুছে দিও।
- **নতুন backup নেওয়াই ভালো।** এই zip-এর `scripts/backup/backup.sh` এখন privilege-ও রাখে, মানে কে কী পড়তে বা বদলাতে পারবে। আগের backup-এ এটা ছিল না। তখন Supabase-এর সাধারণ নিয়ম আর site-এর নিজের নিয়মগুলো বসানো হয়, আর `init-db` সেটা জানিয়ে দেয়। নতুন backup নেওয়ার command:
  ```bash
  cd ~/sirajan-munira-ai && PATH=/usr/lib/postgresql/17/bin:$PATH bash scripts/backup/backup.sh
  ```

Backup ছাড়া খালি database দিয়ে শুধু পরীক্ষা করতে চাইলে:
```bash
python manage.py init-db --fresh --demo
python manage.py create-user you@example.com
```

## ৪. চালু করো

```bash
python run.py
```
- প্রথমবার PostgREST নিজে থেকে নামিয়ে `backend/bin/`-এ রাখে। download প্রায় ৪ MB, খোলার পর ফাইলটা ১৭ MB। checksum মিলিয়ে নেয়।
- তারপর API চালু হয় `http://127.0.0.1:8000`-এ। বন্ধ করতে `Ctrl+C`।

আরেকটা terminal-এ site চালাও:
```bash
cd ~/sirajan-munira-ai
npm run dev:local
```
ব্রাউজারে `http://localhost:5173` খোলো। footer-এ "Local backend" দেখাবে। login করবে তোমার পুরনো admin email আর password দিয়ে।

## সব ঠিক আছে কিনা দেখা

```bash
python manage.py check
```
এটা database, PostgREST-এর login, table, user, ফাইল আর key এক জায়গায় দেখায়।

Site যে library ব্যবহার করে (supabase-js), সেটা দিয়ে ২৯টা পরীক্ষা চালাতে পারো: login, ভুল password, RLS, remote logout, ফাইল upload, token refresh ইত্যাদি। `python run.py` চালু রেখে project ফোল্ডার থেকে:
```bash
node backend/tests/compat_check.mjs তোমার@email.com 'তোমার-password'
```
এটা একটা পরীক্ষার বই আর একটা পরীক্ষার ফাইল বানিয়ে আবার মুছে দেয়। Login security-তে দুটো ছোট login দেখা যাবে।

---

## অন্য command

| কাজ | command |
|---|---|
| admin login যোগ | `python manage.py create-user email@example.com` |
| password বদল | `python manage.py set-password email@example.com` (সব login বন্ধ করতে চাইলে সাথে `--logout`) |
| email বদল | `python manage.py set-email পুরনো@example.com নতুন@example.com` |
| পরীক্ষার database-এ site-এর অনুপস্থিত অংশ যোগ | `python manage.py add-missing` |
| login তালিকা | `python manage.py list-users` |
| শুধু ফাইল কপি | `python manage.py import-storage ~/sirajan-backups/<তারিখ>` |
| ছবির লিংক বদল | `python manage.py rewrite-urls --from https://<ref>.supabase.co` |
| URL আর key দেখা | `python manage.py keys` |
| site-এর env আবার লেখা | `python manage.py frontend-env` |
| code বদলালে নিজে থেকে restart | `python run.py --reload` |
| local backend-এর জন্য site build | `npm run build:local` |

## Supabase-এ ফিরে যাওয়া

কিছুই মুছতে হবে না। `npm run dev` চালাও, অথবা Vercel যেমন আছে তেমনই থাকবে। local backend শুধু `npm run dev:local`-এর সময় ব্যবহার হয়।

## Meaning search (ঐচ্ছিক)

`backend/.env`-এ `GEMINI_API_KEY=` বসাও (backup.env থেকে setup নিজেই কপি করে নেয়), তারপর `python run.py` আবার চালাও। key না থাকলে Supabase-এর মতোই search শুধু শব্দ আর বিষয় দিয়ে হয়।

## অন্য কোথাও থেকে চালালে

অন্য মেশিন থেকে ব্যবহার করলে `backend/.env`-এ দুটো জিনিস বদলাও:
- `API_HOST=0.0.0.0`
- `PUBLIC_URL=http://<এই-মেশিনের-IP>:8000`

তারপর `python manage.py frontend-env` চালাও। Internet-এ খুলে দিতে চাইলে সামনে nginx আর HTTPS বসাবে। database-এর port (5432/5433) কখনো বাইরে খুলবে না।

## নিরাপত্তা (Supabase-এর মতো)

- সব API-তে `apikey` লাগে। শুধু public ছবির লিংক key ছাড়া খোলে।
- ৫ মিনিটে ১০ বার ভুল password দিলে সেই ঠিকানা বা email কিছুক্ষণের জন্য আটকে যায়। site-এর নিজের lock (৩ বার ভুল হলে ১০ মিনিট) এর উপরে আলাদাভাবে চলে।
- পুরনো refresh token আবার ব্যবহার হলে (১০ সেকেন্ডের পরে) সেই login-এর সব token বাতিল হয়।
- প্রতিটা database-এর PostgREST login role আলাদা (`AUTHENTICATOR_ROLE`), তাই একাধিক local copy একে অপরকে নষ্ট করে না।
- `X-Forwarded-For` header বিশ্বাস করা হয় শুধু `TRUST_PROXY=true` দিলে। এটা দেবে শুধু নিজের nginx-এর পেছনে চালালে।

## সমস্যা হলে

| দেখাচ্ছে | কী করবে |
|---|---|
| `role "<তোমার নাম>" does not exist` | `sudo -u postgres createuser -p <port> -s "$USER"` |
| `PostgREST did not start` | `backend/logs/postgrest.log` দেখো, তারপর `python manage.py check` চালাও। সাধারণত `init-db` তখনও চালানো হয়নি। |
| `… cannot log in over TCP` | `init-db` আবার চালাও (এটা password বসায়)। `pg_hba.conf`-এ `host all all 127.0.0.1/32 scram-sha-256` আছে কিনা দেখো (Ubuntu-তে এটাই default)। |
| `check` বলছে `sm_keyword_search`, `site_settings` নেই | আসল Supabase backup-এ এগুলো থাকে। পরীক্ষার database হলে `python manage.py add-missing` চালাও। |
| login-এ `Too many login attempts` | ৫ মিনিট অপেক্ষা করো, অথবা `python run.py` আবার চালু করো |
| site-এ data নেই, console-এ 401 | `python manage.py frontend-env` চালাও, তারপর `npm run dev:local` আবার চালাও |
| restore-এর সময় `vector` নিয়ে message | `sudo apt install -y postgresql-17-pgvector`, তারপর `init-db --from-backup … --force` |
| restore-এর সময় pg_graphql, vault, realtime নিয়ে message | স্বাভাবিক। এগুলো Supabase-এর নিজস্ব অংশ, site-এ লাগে না। বিস্তারিত `backend/logs/restore.log`-এ। |

## ফাইলগুলো

| ফাইল | কাজ |
|---|---|
| `run.py` | PostgREST আর API একসাথে চালু করে |
| `manage.py` | setup, database, user, check |
| `app/main.py` | এক ঠিকানা, `/rest/v1`-কে PostgREST-এ পাঠায় |
| `app/auth.py` | login, refresh, logout (auth.users, auth.sessions, auth.refresh_tokens table) |
| `app/storage.py` | ফাইল (`storage_data/<bucket>/…`) |
| `app/functions.py` | semantic-search, embed-index |
| `sql/supabase_compat.sql` | সাধারণ PostgreSQL-এ Supabase-এর auth আর storage-এর কাঠামো |
| `sql/grants.sql`, `grants_default.sql`, `harden.sql` | privilege |
| `sql/fresh_extras.sql` | শুধু `--fresh`-এর জন্য: live database-এ আছে কিন্তু repository-র SQL-এ নেই এমন অংশ |

`.env`, `bin/`, `storage_data/` আর `logs/` git-এ যায় না। `.env`-এ secret আছে, কাউকে দেবে না।
