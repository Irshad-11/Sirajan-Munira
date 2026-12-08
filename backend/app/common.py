"""Shared helpers: database pool, JWT, request identity, Supabase-style errors."""
from __future__ import annotations

import ipaddress
import time
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import Request
from fastapi.responses import JSONResponse
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .config import settings

# ---------------------------------------------------------------------------
# Database (owner connection; used for auth tables and a few checks)
# ---------------------------------------------------------------------------
pool: AsyncConnectionPool | None = None


async def open_pool() -> None:
    global pool
    # check=…: a connection broken by a database restart / re-import is replaced instead of failing a request
    pool = AsyncConnectionPool(settings.conninfo(), min_size=1, max_size=8, open=False, check=AsyncConnectionPool.check_connection,
                               kwargs={"row_factory": dict_row, "autocommit": True})
    await pool.open(wait=True, timeout=15)


async def close_pool() -> None:
    if pool is not None:
        await pool.close()


async def fetchone(sql: str, params: tuple | dict = ()) -> dict | None:
    assert pool is not None
    async with pool.connection() as conn:
        cur = await conn.execute(sql, params)
        return await cur.fetchone() if cur.description else None


async def fetchall(sql: str, params: tuple | dict = ()) -> list[dict]:
    assert pool is not None
    async with pool.connection() as conn:
        cur = await conn.execute(sql, params)
        return await cur.fetchall() if cur.description else []


async def execute(sql: str, params: tuple | dict = ()) -> int:
    assert pool is not None
    async with pool.connection() as conn:
        cur = await conn.execute(sql, params)
        return cur.rowcount


async def has_function(qualified: str) -> bool:
    row = await fetchone("select to_regprocedure(%s) is not null as ok", (qualified,))
    return bool(row and row["ok"])


async def has_table(qualified: str) -> bool:
    row = await fetchone("select to_regclass(%s) is not null as ok", (qualified,))
    return bool(row and row["ok"])


# ---------------------------------------------------------------------------
# JWT (HS256, same claims as Supabase Auth)
# ---------------------------------------------------------------------------
def sign(claims: dict[str, Any]) -> str:
    return jwt.encode(claims, settings.jwt_secret, algorithm="HS256")


def decode(token: str) -> dict[str, Any] | None:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=["HS256"], options={"verify_aud": False})
    except jwt.PyJWTError:
        return None


def make_key(role: str, years: int = 10) -> str:
    now = int(time.time())
    return sign({"iss": "supabase-local", "ref": "local", "role": role, "iat": now, "exp": now + years * 365 * 86400})


@dataclass
class Caller:
    role: str                      # anon | authenticated | service_role
    token: str                     # bearer token to forward
    claims: dict[str, Any]

    @property
    def user_id(self) -> str | None:
        return self.claims.get("sub") if self.role == "authenticated" else None

    @property
    def session_id(self) -> str | None:
        return self.claims.get("session_id")


def bearer(request: Request) -> str:
    h = request.headers.get("authorization", "")
    return h[7:].strip() if h.lower().startswith("bearer ") else ""


def caller(request: Request) -> Caller | None:
    """Who is calling, like Supabase's gateway: the Authorization bearer token, else the apikey header."""
    token = bearer(request) or request.headers.get("apikey", "") or request.query_params.get("apikey", "")
    if not token:
        return None
    claims = decode(token)
    if claims is None:
        return None
    return Caller(role=str(claims.get("role") or "anon"), token=token, claims=claims)


def _valid_ip(v: str) -> str:
    try:
        return str(ipaddress.ip_address(v.strip()))
    except ValueError:
        return ""


def client_ip(request: Request) -> str:
    """The caller's address. X-Forwarded-For is believed only with TRUST_PROXY=true (behind your own proxy)."""
    if settings.trust_proxy:
        fwd = _valid_ip(request.headers.get("x-forwarded-for", "").split(",")[0])
        if fwd:
            return fwd
    return _valid_ip(request.client.host) if request.client else ""


# ---------------------------------------------------------------------------
# Error shapes the Supabase client libraries understand
# ---------------------------------------------------------------------------
def auth_error(status: int, code: str, msg: str) -> JSONResponse:
    return JSONResponse({"code": status, "error_code": code, "msg": msg}, status_code=status)


def storage_error(status: int, error: str, message: str) -> JSONResponse:
    return JSONResponse({"statusCode": str(status), "error": error, "message": message}, status_code=status)
