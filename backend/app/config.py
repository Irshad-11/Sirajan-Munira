"""Settings for the local backend, read from backend/.env (written by `python manage.py setup`)."""
from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent
ENV_FILE = BACKEND_DIR / ".env"

POSTGREST_VERSION = "v12.2.3"


def _load() -> None:
    if ENV_FILE.exists():
        load_dotenv(ENV_FILE, override=False)


_load()


def _env(key: str, default: str = "") -> str:
    return os.environ.get(key, default).strip()


@dataclass(frozen=True)
class Settings:
    # PostgreSQL (the owner connection the backend itself uses; normally your Ubuntu user over the local socket)
    pg_host: str = field(default_factory=lambda: _env("PG_HOST", "/var/run/postgresql"))
    pg_port: int = field(default_factory=lambda: int(_env("PG_PORT", "5432") or 5432))
    pg_user: str = field(default_factory=lambda: _env("PG_USER", os.environ.get("USER", "postgres")))
    pg_password: str = field(default_factory=lambda: _env("PG_PASSWORD"))
    db_name: str = field(default_factory=lambda: _env("DB_NAME", "sirajan_local"))
    # PostgREST logs in as this role and switches to anon / authenticated / service_role per request
    authenticator_password: str = field(default_factory=lambda: _env("AUTHENTICATOR_PASSWORD"))
    # roles are shared by the whole PostgreSQL server, so each local database gets its own login role
    authenticator_role: str = field(default_factory=lambda: _env("AUTHENTICATOR_ROLE", "authenticator"))
    # only behind your own reverse proxy (nginx …): believe its X-Forwarded-For header
    trust_proxy: bool = field(default_factory=lambda: _env("TRUST_PROXY", "false").lower() in ("1", "true", "yes"))
    # JWT
    jwt_secret: str = field(default_factory=lambda: _env("JWT_SECRET"))
    jwt_expiry: int = field(default_factory=lambda: int(_env("JWT_EXPIRY", "3600") or 3600))
    anon_key: str = field(default_factory=lambda: _env("ANON_KEY"))
    service_role_key: str = field(default_factory=lambda: _env("SERVICE_ROLE_KEY"))
    # network
    api_host: str = field(default_factory=lambda: _env("API_HOST", "127.0.0.1"))
    api_port: int = field(default_factory=lambda: int(_env("API_PORT", "8000") or 8000))
    public_url: str = field(default_factory=lambda: _env("PUBLIC_URL").rstrip("/"))
    postgrest_port: int = field(default_factory=lambda: int(_env("POSTGREST_PORT", "3001") or 3001))
    postgrest_bin: str = field(default_factory=lambda: _env("POSTGREST_BIN"))
    # storage
    storage_dir: str = field(default_factory=lambda: _env("STORAGE_DIR"))
    public_buckets: str = field(default_factory=lambda: _env("PUBLIC_BUCKETS", "sirajan-munira-media"))
    # edge-function secrets
    gemini_api_key: str = field(default_factory=lambda: _env("GEMINI_API_KEY"))
    cron_secret: str = field(default_factory=lambda: _env("CRON_SECRET"))

    @property
    def api_url(self) -> str:
        return self.public_url or f"http://{self.api_host}:{self.api_port}"

    @property
    def postgrest_url(self) -> str:
        return f"http://127.0.0.1:{self.postgrest_port}"

    @property
    def storage_path(self) -> Path:
        p = Path(self.storage_dir).expanduser() if self.storage_dir else BACKEND_DIR / "storage_data"
        return p if p.is_absolute() else (BACKEND_DIR / p)

    def conninfo(self, dbname: str | None = None) -> str:
        parts = {"host": self.pg_host, "port": str(self.pg_port), "user": self.pg_user, "dbname": dbname or self.db_name}
        if self.pg_password:
            parts["password"] = self.pg_password
        return " ".join(f"{k}='{v}'" for k, v in parts.items() if v != "")

    def postgrest_db_uri(self) -> str:
        return f"postgres://{self.authenticator_role}:{self.authenticator_password}@127.0.0.1:{self.pg_port}/{self.db_name}"

    def problems(self) -> list[str]:
        out = []
        if not ENV_FILE.exists():
            out.append("backend/.env is missing: run  python manage.py setup")
        if len(self.jwt_secret) < 32:
            out.append("JWT_SECRET is missing or shorter than 32 characters (run: python manage.py setup)")
        if not self.anon_key or not self.service_role_key:
            out.append("ANON_KEY / SERVICE_ROLE_KEY are missing (run: python manage.py setup)")
        if not re.fullmatch(r"[a-z_][a-z0-9_]{0,62}", self.authenticator_role):
            out.append("AUTHENTICATOR_ROLE may only contain a-z, 0-9 and _")
        if not self.authenticator_password:
            out.append("AUTHENTICATOR_PASSWORD is missing (run: python manage.py setup)")
        return out


settings = Settings()
