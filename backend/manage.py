#!/usr/bin/env python3
"""Sirājan Munīrā local backend — setup and maintenance.

    python manage.py setup                                   # once: writes backend/.env (secrets, keys, database settings)
    python manage.py init-db --from-backup ~/sirajan-backups/2026-12-08_1304
                                                             # your Supabase backup → local database + files
    python manage.py init-db --fresh [--demo]                # or: an empty database with the site's schema
    python manage.py check                                   # is everything in place?
    python manage.py create-user EMAIL                       # add an admin login
    python manage.py set-password EMAIL                      # change a password
    python manage.py set-email OLD NEW                       # change a login's email
    python manage.py list-users
    python manage.py import-storage BACKUP_FOLDER            # copy files of a backup into the local storage
    python manage.py rewrite-urls --from https://<ref>.supabase.co
    python manage.py keys                                    # show the anon / service keys
    python manage.py frontend-env                            # (re)write ../.env.localbackend.local for `npm run dev:local`
    python manage.py download-postgrest

Run `python manage.py <command> -h` for the options of a command.
"""
from __future__ import annotations

import argparse
import getpass
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parent
PROJECT = BACKEND.parent
ENV = BACKEND / ".env"
FRONT_ENV = PROJECT / ".env.localbackend.local"
SQL = BACKEND / "sql"
LOGS = BACKEND / "logs"

SUPABASE_ROLES = ["supabase_admin", "supabase_auth_admin", "supabase_storage_admin", "supabase_functions_admin", "supabase_realtime_admin",
                  "supabase_replication_admin", "supabase_read_only_user", "dashboard_user", "pgbouncer", "pgsodium_keyholder",
                  "pgsodium_keyiduser", "pgsodium_keymaker", "supabase_etl_admin"]


# ---------------------------------------------------------------------------
# small helpers
# ---------------------------------------------------------------------------
def ok(msg: str) -> None:
    print(f"\033[32m✓\033[0m {msg}", flush=True)


def info(msg: str) -> None:
    print(f"\033[33m▸\033[0m {msg}", flush=True)


def warn(msg: str) -> None:
    print(f"\033[31m!\033[0m {msg}", flush=True)


def die(msg: str) -> None:
    warn(msg)
    sys.exit(1)


def read_env_file(p: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not p.exists():
        return out
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "'\"":
            v = v[1:-1]
        out[k.strip()] = os.path.expandvars(v)
    return out


def load_settings():
    if not ENV.exists():
        die("backend/.env is missing. Run first:  python manage.py setup")
    sys.path.insert(0, str(BACKEND))
    from app.config import settings  # noqa: E402  (reads backend/.env)
    probs = settings.problems()
    if probs:
        die("; ".join(probs))
    return settings


def connect(s, dbname: str | None = None, autocommit: bool = True):
    import psycopg
    from psycopg.rows import dict_row
    try:
        return psycopg.connect(s.conninfo(dbname), autocommit=autocommit, row_factory=dict_row)
    except psycopg.OperationalError as e:
        msg = str(e).strip()
        hint = ""
        if "role" in msg and "does not exist" in msg:
            hint = f"\n  Create your database user once:  sudo -u postgres createuser -p {s.pg_port} -s {s.pg_user}"
        elif "No such file" in msg or "Connection refused" in msg:
            hint = f"\n  Is PostgreSQL running on port {s.pg_port}?  Check: pg_lsclusters   Start: sudo systemctl start postgresql"
        die(f"Cannot connect to PostgreSQL ({msg}){hint}")


def pg_bin(name: str, s=None) -> str:
    """The PostgreSQL tool of the server's version (Ubuntu's plain `pg_dump` may pick an older one)."""
    ver = None
    if s is not None:
        try:
            with connect(s, "postgres") as conn:
                ver = int(conn.execute("show server_version_num").fetchone()["server_version_num"]) // 10000
        except SystemExit:
            ver = None
    cands = []
    if ver:
        cands.append(Path(f"/usr/lib/postgresql/{ver}/bin/{name}"))
    cands += sorted(Path("/usr/lib/postgresql").glob(f"*/bin/{name}"), key=lambda p: int(p.parts[-3]) if p.parts[-3].isdigit() else 0, reverse=True)
    for c in cands:
        if c.is_file():
            return str(c)
    found = shutil.which(name)
    if not found:
        die(f"{name} not found. Install: sudo apt install -y postgresql-client-17")
    return found


def psql_file(s, path: Path, dbname: str | None = None, variables: dict | None = None, stop_on_error: bool = True, notices: bool = False) -> None:
    cmd = [pg_bin("psql", s), s.conninfo(dbname), "-q", "-X", "-v", f"ON_ERROR_STOP={1 if stop_on_error else 0}", "-f", str(path)]
    for k, v in (variables or {}).items():
        cmd += ["-v", f"{k}={v}"]
    if notices:
        cmd += ["-o", os.devnull]  # show only the script's NOTICE lines, not query results
    env = {**os.environ, "PGOPTIONS": f"-c client_min_messages={'notice' if notices else 'warning'}"}
    r = subprocess.run(cmd, capture_output=True, text=True, env=env)
    out = (r.stdout + r.stderr).strip()
    if r.returncode != 0:
        die(f"{path.name} failed:\n{out[-2000:]}")
    if out:
        print("\n".join("    " + line for line in out.splitlines()[-15:]))


def split_sql(text: str) -> list[str]:
    """Split SQL into statements, respecting quotes, dollar-quoted bodies and comments."""
    out, buf, i, n = [], [], 0, len(text)
    while i < n:
        ch = text[i]
        if text.startswith("--", i):
            j = text.find("\n", i)
            i = n if j < 0 else j + 1
            buf.append("\n")
            continue
        if text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if ch == "'":
            j = i + 1
            while j < n:
                if text[j] == "'" and j + 1 < n and text[j + 1] == "'":
                    j += 2
                    continue
                if text[j] == "'":
                    break
                j += 1
            buf.append(text[i:j + 1])
            i = j + 1
            continue
        if ch == "$":
            m = re.match(r"\$[A-Za-z_]*\$", text[i:])
            if m:
                tag = m.group(0)
                j = text.find(tag, i + len(tag))
                j = n if j < 0 else j + len(tag)
                buf.append(text[i:j])
                i = j
                continue
        if ch == ";":
            stmt = "".join(buf).strip()
            if stmt:
                out.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        out.append(tail)
    return out


def repo_sql_files() -> list[Path]:
    return [PROJECT / "supabase" / "schema.sql", *sorted((PROJECT / "supabase" / "migrations").glob("*.sql"))]


def reapply_repo_grants(s) -> None:
    """Re-run every top-level GRANT / REVOKE of supabase/schema.sql + migrations (a --no-privileges backup lost them)."""
    stmts = []
    for f in repo_sql_files():
        if f.exists():
            stmts += [x for x in split_sql(f.read_text(encoding="utf-8")) if re.match(r"(?is)^\s*(grant|revoke)\b", x)]
    done = failed = 0
    with connect(s) as conn:
        for st in stmts:
            try:
                conn.execute(st)
                done += 1
            except Exception:  # noqa: BLE001 - e.g. a function signature that a later migration replaced
                failed += 1
    ok(f"site privileges re-applied ({done} statements{f', {failed} skipped (objects no longer exist)' if failed else ''})")


def notify_reload(s) -> None:
    try:
        with connect(s) as conn:
            conn.execute("notify pgrst, 'reload schema'")
    except SystemExit:
        pass


def detect_cluster() -> tuple[int | None, int | None]:
    """Highest-version running PostgreSQL cluster (Ubuntu's pg_lsclusters)."""
    try:
        out = subprocess.run(["pg_lsclusters", "-h"], capture_output=True, text=True, timeout=10).stdout
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return None, None
    rows = []
    for line in out.splitlines():
        p = line.split()
        if len(p) >= 4 and p[0].replace(".", "").isdigit() and p[2].isdigit():
            rows.append((int(float(p[0])), int(p[2]), p[3] == "online"))
    if not rows:
        return None, None
    rows.sort(key=lambda r: (r[2], r[0]), reverse=True)
    return rows[0][0], rows[0][1]


# ---------------------------------------------------------------------------
# setup
# ---------------------------------------------------------------------------
def make_jwt(secret: str, role: str) -> str:
    import jwt
    now = int(time.time())
    return jwt.encode({"iss": "supabase-local", "ref": "local", "role": role, "iat": now, "exp": now + 10 * 365 * 86400}, secret, algorithm="HS256")


def cmd_setup(a) -> None:
    if ENV.exists() and not a.force:
        info("backend/.env already exists (keeping its secrets). Use --force to make new ones.")
        write_front_env()
        return
    backup_env = read_env_file(PROJECT / "scripts" / "backup" / "backup.env")
    ver, port = detect_cluster()
    port = a.pg_port or port or 5432
    if ver:
        info(f"PostgreSQL {ver} found on port {port}")
        if ver < 15:
            warn(f"PostgreSQL {ver} is old: Supabase backups need PostgreSQL 17 (sudo apt install -y postgresql-17)")
    else:
        warn(f"Could not detect PostgreSQL (pg_lsclusters); using port {port}. Install: sudo apt install -y postgresql-17")
    secret = secrets.token_urlsafe(48)
    vals = {
        "PG_HOST": a.pg_host,
        "PG_PORT": str(port),
        "PG_USER": a.pg_user or os.environ.get("USER") or getpass.getuser(),
        "PG_PASSWORD": a.pg_password or "",
        "DB_NAME": a.db_name,
        "AUTHENTICATOR_ROLE": re.sub(r"[^a-z0-9_]", "_", f"{a.db_name.lower()}_authenticator")[:63],
        "AUTHENTICATOR_PASSWORD": secrets.token_hex(24),
        "JWT_SECRET": secret,
        "JWT_EXPIRY": "3600",
        "ANON_KEY": make_jwt(secret, "anon"),
        "SERVICE_ROLE_KEY": make_jwt(secret, "service_role"),
        "API_HOST": "127.0.0.1",
        "API_PORT": str(a.api_port),
        "PUBLIC_URL": "",
        "POSTGREST_PORT": str(a.postgrest_port),
        "POSTGREST_BIN": "",
        "STORAGE_DIR": "storage_data",
        "PUBLIC_BUCKETS": backup_env.get("STORAGE_BUCKETS") or "sirajan-munira-media",
        "GEMINI_API_KEY": backup_env.get("GEMINI_API_KEY", ""),
        "CRON_SECRET": backup_env.get("CRON_SECRET", ""),
        "SUPABASE_URL_OLD": backup_env.get("SUPABASE_URL", ""),
    }
    lines = [
        "# Sirājan Munīrā local backend settings — written by `python manage.py setup`. Keep it secret (git-ignored).",
        "", "# PostgreSQL: the backend connects as your Ubuntu user through the local socket",
        *[f"{k}={vals[k]}" for k in ("PG_HOST", "PG_PORT", "PG_USER", "PG_PASSWORD", "DB_NAME")],
        "", "# PostgREST logs in with this role (one per database: roles are shared by the whole PostgreSQL server)",
        f"AUTHENTICATOR_ROLE={vals['AUTHENTICATOR_ROLE']}",
        f"AUTHENTICATOR_PASSWORD={vals['AUTHENTICATOR_PASSWORD']}",
        "", "# JWT secret and the two API keys made from it (anon = public key for the website, service = full access, keep secret)",
        *[f"{k}={vals[k]}" for k in ("JWT_SECRET", "JWT_EXPIRY", "ANON_KEY", "SERVICE_ROLE_KEY")],
        "", "# Addresses. PUBLIC_URL: set it when the backend is reached by another address (e.g. https://api.example.com)",
        *[f"{k}={vals[k]}" for k in ("API_HOST", "API_PORT", "PUBLIC_URL", "POSTGREST_PORT", "POSTGREST_BIN")],
        "# true only behind your own reverse proxy (nginx …), so the real visitor address is used",
        "TRUST_PROXY=false",
        "", "# Files (relative paths are inside backend/)",
        *[f"{k}={vals[k]}" for k in ("STORAGE_DIR", "PUBLIC_BUCKETS")],
        "", "# Edge-function secrets (semantic search). Copied from scripts/backup/backup.env when it exists.",
        *[f"{k}={vals[k]}" for k in ("GEMINI_API_KEY", "CRON_SECRET")],
        "", "# Your Supabase project URL (used to point stored file links at the local backend after an import)",
        f"SUPABASE_URL_OLD={vals['SUPABASE_URL_OLD']}", "",
    ]
    ENV.write_text("\n".join(lines), encoding="utf-8")
    try:
        ENV.chmod(0o600)
    except OSError:
        pass
    ok("backend/.env written (new secrets and keys)")
    if backup_env:
        ok("Gemini key / Cron secret / project URL copied from scripts/backup/backup.env")
    os.environ.update({k: v for k, v in vals.items()})
    write_front_env()
    print("\nNext:  python manage.py init-db --from-backup <your backup folder>    (or: --fresh --demo)")


def write_front_env() -> None:
    e = read_env_file(ENV)
    url = e.get("PUBLIC_URL") or f"http://{e.get('API_HOST', '127.0.0.1')}:{e.get('API_PORT', '8000')}"
    bucket = (e.get("PUBLIC_BUCKETS") or "sirajan-munira-media").split(",")[0].strip()
    FRONT_ENV.write_text(
        "# Used by `npm run dev:local` (vite --mode localbackend): the site talks to the LOCAL backend.\n"
        "# `npm run dev` keeps using Supabase (.env / .env.local). Written by backend/manage.py.\n"
        f"VITE_SUPABASE_URL={url}\nVITE_SUPABASE_ANON_KEY={e.get('ANON_KEY', '')}\nVITE_SUPABASE_STORAGE_BUCKET={bucket}\n"
        "# for the AI endpoints (/ai/ask, /llms.txt …) served by the Vite dev server\n"
        f"SUPABASE_URL={url}\nSUPABASE_ANON_KEY={e.get('ANON_KEY', '')}\n",
        encoding="utf-8",
    )
    ok(f"{FRONT_ENV.name} written in the project folder (for: npm run dev:local)")


def cmd_frontend_env(_a) -> None:
    load_settings()
    write_front_env()


# ---------------------------------------------------------------------------
# database
# ---------------------------------------------------------------------------
def ensure_roles(s) -> None:
    with connect(s, "postgres") as conn:
        have = {r["rolname"] for r in conn.execute("select rolname from pg_roles").fetchall()}
        me = conn.execute("select rolsuper from pg_roles where rolname = current_user").fetchone()
        if not me or not me["rolsuper"]:
            die(f"Your database user '{s.pg_user}' must be a superuser to set up the database:\n"
                f"  sudo -u postgres psql -p {s.pg_port} -c \"alter role {s.pg_user} superuser\"")
        for role, opts in (("anon", "nologin noinherit"), ("authenticated", "nologin noinherit"), ("service_role", "nologin noinherit bypassrls")):
            if role not in have:
                conn.execute(f"create role {role} {opts}")
        r = s.authenticator_role
        if r not in have:
            conn.execute(f'create role "{r}" with login noinherit password \'{s.authenticator_password}\'')
        else:
            conn.execute(f'alter role "{r}" with login noinherit password \'{s.authenticator_password}\'')
        if "authenticator" not in have:
            conn.execute("create role authenticator nologin noinherit")  # Supabase's name: some backups grant to it
        for r in SUPABASE_ROLES:
            if r not in have:
                conn.execute(f'create role "{r}" nologin')
    ok(f"database roles ready (anon, authenticated, service_role; PostgREST logs in as {s.authenticator_role})")


def create_database(s, force: bool) -> None:
    with connect(s, "postgres") as conn:
        exists = conn.execute("select 1 from pg_database where datname = %s", (s.db_name,)).fetchone()
        if exists:
            if not force:
                die(f"Database '{s.db_name}' already exists. Stop `python run.py` first, then add --force to delete it and start again (or set DB_NAME in backend/.env).")
            conn.execute("select pg_terminate_backend(pid) from pg_stat_activity where datname = %s and pid <> pg_backend_pid()", (s.db_name,))
            conn.execute(f'drop database "{s.db_name}"')
            info(f"old database '{s.db_name}' deleted")
        conn.execute(f'create database "{s.db_name}"')
    ok(f"database '{s.db_name}' created")


def finish_database(s, from_dump: bool) -> None:
    with connect(s) as conn:
        # Supabase-only event triggers (pg_graphql, pg_net …) would break later DDL without their extensions
        for r in conn.execute("select evtname from pg_event_trigger where evtname not like 'pgrst%'").fetchall():
            conn.execute(f'alter event trigger "{r["evtname"]}" disable')
    psql_file(s, SQL / "supabase_compat.sql")
    with connect(s) as conn:
        has_priv = conn.execute("select has_table_privilege('anon', 'public.books', 'select') as ok").fetchone()["ok"]
    psql_file(s, SQL / "grants.sql")
    with connect(s) as conn:
        conn.execute(f'grant anon, authenticated, service_role to "{s.authenticator_role}"')
    if has_priv:
        ok("privileges came with the backup (exactly as on Supabase)")
    else:
        if from_dump:
            warn("This backup has no privileges (made with --no-privileges): Supabase's defaults are used.\n"
                 "    For an exact copy take a new backup with the current scripts/backup/backup.sh and import it again.")
        psql_file(s, SQL / "grants_default.sql")
        reapply_repo_grants(s)
        psql_file(s, SQL / "harden.sql")
    buckets = [b.strip() for b in s.public_buckets.split(",") if b.strip()]
    with connect(s) as conn:
        for b in buckets:
            conn.execute("insert into storage.buckets (id, name, public) values (%s, %s, true) on conflict (id) do nothing", (b, b))
    s.storage_path.mkdir(parents=True, exist_ok=True)
    notify_reload(s)


def summary(s) -> None:
    with connect(s) as conn:
        def count(t: str) -> str:
            try:
                return str(conn.execute(f"select count(*) as n from {t}").fetchone()["n"])
            except Exception:  # noqa: BLE001
                conn.rollback() if not conn.autocommit else None
                return "-"
        print(f"    books {count('public.books')} · findings {count('public.headings')} · Q&A questions {count('public.qna_questions')}"
              f" · login users {count('auth.users')}")


def find_dump(folder: Path) -> Path:
    for c in (folder / "db" / "full.dump", folder / "full.dump"):
        if c.is_file() and c.stat().st_size > 0:
            return c
    die(f"No db/full.dump in {folder}. Take a backup with:  PATH=/usr/lib/postgresql/17/bin:$PATH bash scripts/backup/backup.sh")
    raise AssertionError


def old_project_url(s, folder: Path | None) -> str:
    if folder:
        info_txt = folder / "meta" / "INFO.txt"
        if info_txt.exists():
            m = re.search(r"project url:\s*(\S+)", info_txt.read_text(encoding="utf-8"))
            if m and m.group(1).startswith("http"):
                return m.group(1).rstrip("/")
        benv = read_env_file(folder / "meta" / "backup.env")
        if benv.get("SUPABASE_URL"):
            return benv["SUPABASE_URL"].rstrip("/")
    return (os.environ.get("SUPABASE_URL_OLD") or read_env_file(ENV).get("SUPABASE_URL_OLD", "")).rstrip("/")


def cmd_init_db(a) -> None:
    s = load_settings()
    modes = sum(bool(x) for x in (a.from_backup, a.dump, a.fresh))
    if modes != 1:
        die("Choose one: --from-backup FOLDER  |  --dump FILE  |  --fresh")
    LOGS.mkdir(exist_ok=True)
    ensure_roles(s)
    create_database(s, a.force)
    sp = s.storage_path
    if a.force and sp.exists() and any(sp.iterdir()):
        old = sp.with_name(f"{sp.name}.old-{time.strftime('%Y%m%d-%H%M%S')}")
        sp.rename(old)
        info(f"previous files moved to {old.name} (delete it when you no longer need it)")
    folder = Path(a.from_backup).expanduser().resolve() if a.from_backup else None
    if a.fresh:
        info("creating the Supabase parts and the site's schema …")
        psql_file(s, SQL / "supabase_compat.sql")
        for f in repo_sql_files():
            if f.exists():
                info(f"  {f.relative_to(PROJECT)}")
                psql_file(s, f)
        info("  backend/sql/fresh_extras.sql (parts the live database has but the repository's SQL lacks)")
        psql_file(s, SQL / "fresh_extras.sql")
        if a.demo and (PROJECT / "supabase" / "demo_qna.sql").exists():
            info("  supabase/demo_qna.sql (demo questions and answers)")
            psql_file(s, PROJECT / "supabase" / "demo_qna.sql")
    else:
        dump = find_dump(folder) if folder else Path(a.dump).expanduser().resolve()
        if not dump.is_file():
            die(f"{dump} not found")
        info(f"restoring {dump} (a few minutes for big databases) …")
        log = LOGS / "restore.log"
        cmd = [pg_bin("pg_restore", s), "--no-owner", "--dbname", s.conninfo(), str(dump)]  # privileges are kept when the backup has them
        r = subprocess.run(cmd, capture_output=True, text=True)
        log.write_text(r.stderr, encoding="utf-8")
        errors = [ln for ln in r.stderr.splitlines() if "error:" in ln.lower()]
        if r.returncode not in (0, 1):
            die(f"pg_restore failed (exit {r.returncode}); see {log}")
        if errors:
            info(f"{len(errors)} restore messages about Supabase-only parts (pg_graphql, vault, realtime …) — normal; details in backend/logs/restore.log")
            if any("vector" in ln for ln in errors):
                warn("pgvector is not installed, so semantic-search tables were skipped. Install it and run init-db again:\n"
                     "    sudo apt install -y postgresql-17-pgvector")
        with connect(s) as conn:
            if not conn.execute("select to_regclass('public.books') is not null as ok").fetchone()["ok"]:
                die(f"The restore did not create the site's tables; see {log}")
        ok("database restored")
    finish_database(s, from_dump=not a.fresh)
    ok("Supabase compatibility layer and privileges in place")
    if folder:
        import_storage(s, folder)
        old = old_project_url(s, folder)
        if old:
            rewrite_urls(s, old)
        else:
            warn("Unknown Supabase project URL: file links still point to Supabase. Run: python manage.py rewrite-urls --from https://<ref>.supabase.co")
    summary(s)
    with connect(s) as conn:
        users = conn.execute("select count(*) as n from auth.users").fetchone()["n"]
    if not users:
        warn("No login users yet. Add one:  python manage.py create-user you@example.com")
    print("\nNext:  python run.py      (then, in the project folder:  npm run dev:local)")


# ---------------------------------------------------------------------------
# storage
# ---------------------------------------------------------------------------
def import_storage(s, folder: Path) -> None:
    src = folder / "storage" if (folder / "storage").is_dir() else folder
    if not src.is_dir():
        warn(f"No storage folder in {folder}")
        return
    dest = s.storage_path
    dest.mkdir(parents=True, exist_ok=True)
    manifest = {}
    mf = src / "storage-manifest.json"
    if mf.exists():
        for b in json.loads(mf.read_text(encoding="utf-8")).get("buckets", []):
            for f in b.get("files", []):
                manifest[f"{b.get('id')}/{f.get('path')}"] = f.get("sha256")
    n = bad = 0
    for bucket in [p for p in src.iterdir() if p.is_dir()]:
        for f in bucket.rglob("*"):
            if not f.is_file():
                continue
            rel = f.relative_to(src).as_posix()
            target = dest / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, target)
            n += 1
            want = manifest.get(rel)
            if want and hashlib.sha256(target.read_bytes()).hexdigest() != want:
                bad += 1
                warn(f"checksum differs: {rel}")
    ok(f"{n} files copied to {dest}" + (f" — {bad} checksum problems" if bad else (" (checksums match)" if manifest else "")))


def cmd_import_storage(a) -> None:
    s = load_settings()
    import_storage(s, Path(a.folder).expanduser().resolve())


def rewrite_urls(s, old_base: str, new_base: str | None = None) -> None:
    new_base = (new_base or s.api_url).rstrip("/")
    old = f"{old_base.rstrip('/')}/storage/v1/object/public"
    new = f"{new_base}/storage/v1/object/public"
    script = PROJECT / "scripts" / "backup" / "rewrite-storage-urls.sql"
    if not script.exists():
        warn("scripts/backup/rewrite-storage-urls.sql not found; file links not rewritten")
        return
    info(f"file links: {old}  →  {new}")
    psql_file(s, script, variables={"old": old, "new": new}, notices=True)
    ok("stored file links now point to the local backend")


def cmd_rewrite_urls(a) -> None:
    s = load_settings()
    old = (a.from_url or old_project_url(s, None)).rstrip("/")
    if not old:
        die("Give the Supabase project URL:  --from https://<ref>.supabase.co")
    rewrite_urls(s, old, a.to)


# ---------------------------------------------------------------------------
# users
# ---------------------------------------------------------------------------
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def check_email(e: str) -> str:
    e = e.strip()
    if not EMAIL_RE.match(e):
        die(f"'{e}' is not an email address.")
    return e


def ask_password(given: str | None) -> str:
    if given:
        if len(given) < 8:
            die("Use at least 8 characters.")
        return given
    p1 = getpass.getpass("New password: ")
    p2 = getpass.getpass("Repeat it: ")
    if p1 != p2:
        die("The passwords differ.")
    if len(p1) < 8:
        die("Use at least 8 characters.")
    return p1


def cmd_create_user(a) -> None:
    s = load_settings()
    a.email = check_email(a.email)
    sys.path.insert(0, str(BACKEND))
    from app.auth import hash_password
    with connect(s) as conn:
        if conn.execute("select 1 from auth.users where lower(email) = lower(%s)", (a.email,)).fetchone():
            die(f"{a.email} already exists. Change its password with: python manage.py set-password {a.email}")
        pw = ask_password(a.password)
        conn.execute(
            "insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)"
            " values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', %s, %s, now(),"
            " '{\"provider\":\"email\",\"providers\":[\"email\"]}', '{}', now(), now())",
            (a.email.strip(), hash_password(pw)))
    ok(f"login created: {a.email}")


def cmd_set_password(a) -> None:
    s = load_settings()
    sys.path.insert(0, str(BACKEND))
    from app.auth import hash_password
    with connect(s) as conn:
        if not conn.execute("select 1 from auth.users where lower(email) = lower(%s)", (a.email,)).fetchone():
            die(f"No user {a.email}. Create it with: python manage.py create-user {a.email}")
        pw = ask_password(a.password)
        conn.execute("update auth.users set encrypted_password = %s, updated_at = now() where lower(email) = lower(%s)", (hash_password(pw), a.email))
        if a.logout:
            conn.execute("delete from auth.sessions where user_id = (select id from auth.users where lower(email) = lower(%s))", (a.email,))
    ok(f"password changed for {a.email}" + (" (all its logins ended)" if a.logout else ""))


def cmd_add_missing(_a) -> None:
    s = load_settings()
    psql_file(s, SQL / "fresh_extras.sql")
    notify_reload(s)
    ok("added the missing parts (search, settings, counters) where they were absent")


def cmd_set_email(a) -> None:
    s = load_settings()
    new = check_email(a.new)
    with connect(s) as conn:
        if not conn.execute("select 1 from auth.users where lower(email) = lower(%s)", (a.old,)).fetchone():
            die(f"No user {a.old}")
        if conn.execute("select 1 from auth.users where lower(email) = lower(%s) and lower(email) <> lower(%s)", (new, a.old)).fetchone():
            die(f"{new} is already used by another login")
        conn.execute("update auth.users set email = %s, updated_at = now() where lower(email) = lower(%s)", (new, a.old))
    ok(f"{a.old} is now {new} (same password)")


def cmd_list_users(_a) -> None:
    s = load_settings()
    with connect(s) as conn:
        rows = conn.execute("select u.email, u.created_at, u.last_sign_in_at, (select count(*) from auth.sessions x where x.user_id = u.id) as sessions"
                            " from auth.users u where u.deleted_at is null order by u.created_at").fetchall()
    if not rows:
        print("No users. Add one: python manage.py create-user you@example.com")
    for r in rows:
        print(f"  {r['email']:<36} created {str(r['created_at'])[:16]}  last login {str(r['last_sign_in_at'] or '-')[:16]}  open sessions {r['sessions']}")


# ---------------------------------------------------------------------------
# info
# ---------------------------------------------------------------------------
def cmd_keys(_a) -> None:
    s = load_settings()
    print(f"API URL           {s.api_url}\nanon key          {s.anon_key}\nservice_role key  {s.service_role_key}   (secret!)")


def cmd_download_postgrest(_a) -> None:
    load_settings()
    from app import postgrest_bin
    p = postgrest_bin.find()
    if p:
        ok(f"PostgREST already present: {p}")
    else:
        postgrest_bin.download()


def cmd_check(_a) -> None:
    s = load_settings()
    import psycopg
    from app import postgrest_bin
    good = True
    with connect(s, "postgres") as conn:
        v = conn.execute("show server_version").fetchone()["server_version"]
        ok(f"PostgreSQL {v.split()[0]} on port {s.pg_port} (user {s.pg_user})")
        if not conn.execute("select 1 from pg_database where datname = %s", (s.db_name,)).fetchone():
            die(f"Database '{s.db_name}' does not exist yet: python manage.py init-db --from-backup <folder>  (or --fresh)")
    try:
        with psycopg.connect(f"host=127.0.0.1 port={s.pg_port} dbname={s.db_name} user={s.authenticator_role} password={s.authenticator_password}") as c2:
            c2.execute("select 1")
        ok(f"PostgREST's login ({s.authenticator_role} over 127.0.0.1) works")
    except psycopg.OperationalError as e:
        good = False
        warn(f"authenticator cannot log in over TCP: {str(e).strip()}\n    Run: python manage.py init-db … (it sets the password), and check pg_hba.conf allows 127.0.0.1 with scram-sha-256")
    with connect(s) as conn:
        for t in ("public.books", "public.headings", "auth.users", "auth.sessions", "auth.refresh_tokens", "storage.buckets"):
            if not conn.execute("select to_regclass(%s) is not null as ok", (t,)).fetchone()["ok"]:
                good = False
                warn(f"missing table {t}")
        if conn.execute("select to_regclass('public.heading_chunks') is not null as ok").fetchone()["ok"]:
            ok("semantic-search tables present" + ("" if s.gemini_api_key else " (add GEMINI_API_KEY to backend/.env to use them)"))
        else:
            info("no semantic-search tables (pgvector): search still works by words and topics")
        users = conn.execute("select count(*) as n from auth.users").fetchone()["n"]
        (ok if users else warn)(f"{users} login user(s)" + ("" if users else " — add one: python manage.py create-user you@example.com"))
        good &= bool(users)
        missing = [x for x, q in (("sm_keyword_search()", "select to_regproc('public.sm_keyword_search') is not null as ok"),
                                  ("site_settings", "select to_regclass('public.site_settings') is not null as ok"),
                                  ("headings.title_text", "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='headings' and column_name='title_text') as ok"))
                   if not conn.execute(q).fetchone()["ok"]]
        if missing:
            good = False
            warn(f"the site's database is missing {', '.join(missing)} (parts that live only in the real Supabase database).\n"
                 "    Import a real backup, or add test versions of them: python manage.py add-missing")
        priv = conn.execute("select has_table_privilege('anon', 'public.books', 'select') as ok").fetchone()["ok"]
        (ok if priv else warn)("API roles have their privileges" if priv else "anon cannot read books: run init-db again")
        good &= bool(priv)
    summary(s)
    p = postgrest_bin.find()
    (ok if p else info)(f"PostgREST: {p}" if p else "PostgREST not downloaded yet (run.py downloads it automatically)")
    files = sum(1 for f in s.storage_path.rglob("*") if f.is_file()) if s.storage_path.exists() else 0
    ok(f"storage: {files} files in {s.storage_path}")
    (ok if FRONT_ENV.exists() else warn)(f"{FRONT_ENV.name}: {'present' if FRONT_ENV.exists() else 'missing — run: python manage.py frontend-env'}")
    print("\nAll good. Start:  python run.py" if good else "\nFix the items marked ! above.")


# ---------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(description="Sirājan Munīrā local backend — setup and maintenance", formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("setup", help="write backend/.env with new secrets and keys")
    p.add_argument("--force", action="store_true", help="replace an existing backend/.env (new keys: run frontend-env and re-login afterwards)")
    p.add_argument("--pg-port", type=int, help="PostgreSQL port (default: detected from pg_lsclusters)")
    p.add_argument("--pg-host", default="/var/run/postgresql", help="PostgreSQL host or socket folder")
    p.add_argument("--pg-user", help="PostgreSQL user (default: your Ubuntu user)")
    p.add_argument("--pg-password", help="password, only if you connect over TCP")
    p.add_argument("--db-name", default="sirajan_local")
    p.add_argument("--api-port", type=int, default=8000)
    p.add_argument("--postgrest-port", type=int, default=3001)
    p.set_defaults(fn=cmd_setup)

    p = sub.add_parser("init-db", help="create the local database (from your Supabase backup, or empty)")
    p.add_argument("--from-backup", metavar="FOLDER", help="a folder made by scripts/backup/backup.sh (db/full.dump + storage/)")
    p.add_argument("--dump", metavar="FILE", help="a pg_dump custom-format file (full.dump)")
    p.add_argument("--fresh", action="store_true", help="empty database with supabase/schema.sql + migrations")
    p.add_argument("--demo", action="store_true", help="with --fresh: also load supabase/demo_qna.sql")
    p.add_argument("--force", action="store_true", help="delete the database first if it exists")
    p.set_defaults(fn=cmd_init_db)

    p = sub.add_parser("import-storage", help="copy the files of a backup into the local storage")
    p.add_argument("folder")
    p.set_defaults(fn=cmd_import_storage)

    p = sub.add_parser("rewrite-urls", help="point stored file links at the local backend")
    p.add_argument("--from", dest="from_url", help="https://<ref>.supabase.co (default: SUPABASE_URL_OLD)")
    p.add_argument("--to", help="new base URL (default: this backend's URL)")
    p.set_defaults(fn=cmd_rewrite_urls)

    p = sub.add_parser("create-user", help="add an admin login")
    p.add_argument("email")
    p.add_argument("--password", help="(asked for when not given)")
    p.set_defaults(fn=cmd_create_user)

    p = sub.add_parser("set-email", help="change a login's email address")
    p.add_argument("old")
    p.add_argument("new")
    p.set_defaults(fn=cmd_set_email)

    p = sub.add_parser("set-password", help="change a login's password")
    p.add_argument("email")
    p.add_argument("--password")
    p.add_argument("--logout", action="store_true", help="also end all its open logins")
    p.set_defaults(fn=cmd_set_password)

    sub.add_parser("list-users", help="show the logins").set_defaults(fn=cmd_list_users)
    sub.add_parser("add-missing", help="add test versions of site parts that only the real Supabase database has").set_defaults(fn=cmd_add_missing)
    sub.add_parser("keys", help="show the API URL and keys").set_defaults(fn=cmd_keys)
    sub.add_parser("frontend-env", help="write ../.env.localbackend.local").set_defaults(fn=cmd_frontend_env)
    sub.add_parser("check", help="check that everything is in place").set_defaults(fn=cmd_check)
    sub.add_parser("download-postgrest", help="download PostgREST now").set_defaults(fn=cmd_download_postgrest)

    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
