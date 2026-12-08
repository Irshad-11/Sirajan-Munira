"""Find or download the PostgREST program (one file, no Docker) and write its config."""
from __future__ import annotations

import hashlib
import io
import platform
import shutil
import stat
import tarfile
import urllib.request
from pathlib import Path

from .config import BACKEND_DIR, POSTGREST_VERSION, settings

BIN_DIR = BACKEND_DIR / "bin"
CONF = BACKEND_DIR / "postgrest.conf"

# official release files of PostgREST v12.2.3 (https://github.com/PostgREST/postgrest/releases/tag/v12.2.3)
ASSETS = {
    "x86_64": ("postgrest-v12.2.3-linux-static-x64.tar.xz", "9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c"),
    "aarch64": ("postgrest-v12.2.3-ubuntu-aarch64.tar.xz", None),
}


def find() -> Path | None:
    if settings.postgrest_bin:
        p = Path(settings.postgrest_bin).expanduser()
        return p if p.is_file() else None
    local = BIN_DIR / "postgrest"
    if local.is_file():
        return local
    found = shutil.which("postgrest")
    return Path(found) if found else None


def download() -> Path:
    arch = platform.machine().lower()
    arch = {"amd64": "x86_64", "arm64": "aarch64"}.get(arch, arch)
    if arch not in ASSETS:
        raise SystemExit(f"No PostgREST download for this CPU ({arch}). Download it yourself from "
                         f"https://github.com/PostgREST/postgrest/releases/tag/{POSTGREST_VERSION} and set POSTGREST_BIN in backend/.env")
    name, sha = ASSETS[arch]
    url = f"https://github.com/PostgREST/postgrest/releases/download/{POSTGREST_VERSION}/{name}"
    print(f"Downloading PostgREST {POSTGREST_VERSION} ({name}) …", flush=True)
    with urllib.request.urlopen(url, timeout=120) as r:  # noqa: S310 - fixed https URL
        data = r.read()
    if sha and hashlib.sha256(data).hexdigest() != sha:
        raise SystemExit("PostgREST download is corrupted (checksum mismatch). Try again.")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:xz") as tar:
        member = next((m for m in tar.getmembers() if m.isfile() and Path(m.name).name == "postgrest"), None)
        if member is None:
            raise SystemExit("The PostgREST archive has no 'postgrest' file.")
        BIN_DIR.mkdir(parents=True, exist_ok=True)
        dest = BIN_DIR / "postgrest"
        f = tar.extractfile(member)
        assert f is not None
        dest.write_bytes(f.read())
    dest.chmod(dest.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    print(f"PostgREST saved to {dest}", flush=True)
    return dest


def ensure() -> Path:
    return find() or download()


def write_conf() -> Path:
    CONF.write_text(
        "# Written by run.py from backend/.env — edit .env, not this file.\n"
        f'db-uri = "{settings.postgrest_db_uri()}"\n'
        'db-schemas = "public"\n'
        'db-anon-role = "anon"\n'
        'db-extra-search-path = "public, extensions"\n'
        "db-max-rows = 1000\n"          # Supabase's default API row limit
        "db-pool = 10\n"
        "db-channel-enabled = true\n"   # reload the schema cache on NOTIFY pgrst (see sql/supabase_compat.sql)
        f'jwt-secret = "{settings.jwt_secret}"\n'
        'server-host = "127.0.0.1"\n'
        f"server-port = {settings.postgrest_port}\n"
        'openapi-mode = "follow-privileges"\n'
        'log-level = "warn"\n',
        encoding="utf-8",
    )
    CONF.chmod(0o600)
    return CONF
