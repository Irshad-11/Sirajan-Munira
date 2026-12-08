"""/auth/v1 — the part of Supabase Auth (GoTrue) that the site and supabase-js use.

Users live in auth.users (restored from your Supabase backup, so the old passwords keep working: Supabase stores
bcrypt hashes). Login sessions live in auth.sessions + auth.refresh_tokens, the same tables Supabase uses, so the
site's login-security page (devices, remote logout, 3-day limit) works unchanged.
"""
from __future__ import annotations

import json
import secrets
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import bcrypt
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response

from . import common as c
from .config import settings

router = APIRouter(prefix="/auth/v1")

REUSE_SECONDS = 10  # like Supabase: a refresh token may be reused for a few seconds (parallel tabs)

# Server-side limit on password guesses (Supabase Auth also rate-limits). The site's own lock (3 tries → 10 min)
# still runs on top of this through the sm_login_* functions.
FAIL_WINDOW, FAIL_MAX = 300, 10          # at most 10 wrong passwords per 5 minutes …
_fails: dict[str, list[float]] = {}      # … per address and per email


def _limited(*keys: str) -> bool:
    now = time.time()
    hit = False
    for k in keys:
        lst = [t for t in _fails.get(k, []) if now - t < FAIL_WINDOW]
        _fails[k] = lst
        hit |= len(lst) >= FAIL_MAX
    return hit


def _failed(*keys: str) -> None:
    now = time.time()
    for k in keys:
        _fails.setdefault(k, []).append(now)
    if len(_fails) > 5000:  # keep memory bounded
        for k in list(_fails)[:1000]:
            _fails.pop(k, None)


# ---------------------------------------------------------------------------
# passwords
# ---------------------------------------------------------------------------
def _pw(p: str) -> bytes:
    return p.encode("utf-8")[:72]  # bcrypt only uses the first 72 bytes (same as Supabase)


def hash_password(p: str) -> str:
    # $2a$ prefix and cost 10, exactly like Supabase, so users can be moved back without new passwords
    return bcrypt.hashpw(_pw(p), bcrypt.gensalt(rounds=10, prefix=b"2a")).decode()


_DUMMY = bcrypt.hashpw(b"timing-equaliser", bcrypt.gensalt(rounds=10, prefix=b"2a")).decode()


def check_password(p: str, hashed: str | None) -> bool:
    if not hashed:
        bcrypt.checkpw(_pw(p), _DUMMY.encode())  # same time as a real check: no hint whether the email exists
        return False
    try:
        return bcrypt.checkpw(_pw(p), hashed.encode())
    except ValueError:
        return False


# ---------------------------------------------------------------------------
# users, sessions, tokens
# ---------------------------------------------------------------------------
def _iso(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        return v.isoformat().replace("+00:00", "Z")
    return str(v)


def _meta(v: Any) -> dict:
    if isinstance(v, dict):
        return v
    if isinstance(v, str) and v:
        try:
            return json.loads(v)
        except ValueError:
            return {}
    return {}


def user_json(u: dict) -> dict:
    app_meta = _meta(u.get("raw_app_meta_data")) or {"provider": "email", "providers": ["email"]}
    return {
        "id": str(u["id"]),
        "aud": u.get("aud") or "authenticated",
        "role": u.get("role") or "authenticated",
        "email": u.get("email") or "",
        "email_confirmed_at": _iso(u.get("email_confirmed_at")),
        "phone": u.get("phone") or "",
        "confirmed_at": _iso(u.get("confirmed_at") or u.get("email_confirmed_at")),
        "last_sign_in_at": _iso(u.get("last_sign_in_at")),
        "app_metadata": app_meta,
        "user_metadata": _meta(u.get("raw_user_meta_data")),
        "identities": [],
        "created_at": _iso(u.get("created_at")),
        "updated_at": _iso(u.get("updated_at")),
        "is_anonymous": bool(u.get("is_anonymous") or False),
    }


async def get_user_by_email(email: str) -> dict | None:
    return await c.fetchone("select * from auth.users where lower(email) = lower(%s) and deleted_at is null limit 1", (email.strip(),))


async def get_user(uid: str) -> dict | None:
    return await c.fetchone("select * from auth.users where id = %s::uuid and deleted_at is null", (uid,))


def _blocked(u: dict) -> str | None:
    b = u.get("banned_until")
    if b is not None:
        if b.tzinfo is None:
            b = b.replace(tzinfo=timezone.utc)
        if b > datetime.now(timezone.utc):
            return "User is banned"
    return None


async def _claims_for(u: dict, session_id: str, method: str) -> tuple[dict | None, JSONResponse | None]:
    now = int(time.time())
    claims = {
        "iss": f"{settings.api_url}/auth/v1",
        "sub": str(u["id"]),
        "aud": "authenticated",
        "exp": now + settings.jwt_expiry,
        "iat": now,
        "email": u.get("email") or "",
        "phone": u.get("phone") or "",
        "app_metadata": _meta(u.get("raw_app_meta_data")) or {"provider": "email", "providers": ["email"]},
        "user_metadata": _meta(u.get("raw_user_meta_data")),
        "role": "authenticated",
        "aal": "aal1",
        "amr": [{"method": "password" if method == "password" else "token_refresh", "timestamp": now}],
        "session_id": session_id,
        "is_anonymous": False,
    }
    # Supabase "Customize Access Token" hook: the site ships public.sm_access_token_hook (ended / 3-day-old logins)
    if await c.has_function("public.sm_access_token_hook(jsonb)"):
        event = {"user_id": str(u["id"]), "claims": claims, "authentication_method": "password" if method == "password" else "token_refresh"}
        row = await c.fetchone("select public.sm_access_token_hook(%s::jsonb) as r", (json.dumps(event),))
        res = _meta(row and row["r"])
        if isinstance(res.get("error"), dict):
            e = res["error"]
            return None, c.auth_error(int(e.get("http_code") or 403), "access_denied", str(e.get("message") or "Access denied"))
        if isinstance(res.get("claims"), dict):
            claims = res["claims"]
    return claims, None


async def _issue(u: dict, session_id: str, parent: str | None, method: str, request: Request | None = None) -> JSONResponse:
    claims, err = await _claims_for(u, session_id, method)
    if err:
        return err
    if method == "password" and request is not None:  # a new login: its session row exists only once every check passed
        await c.execute(
            "insert into auth.sessions (id, user_id, created_at, updated_at, user_agent, ip) values (%s::uuid, %s::uuid, now(), now(), %s, nullif(%s, '')::inet)",
            (session_id, str(u["id"]), request.headers.get("user-agent", "")[:500], c.client_ip(request)))
        await c.execute("update auth.users set last_sign_in_at = now(), updated_at = now() where id = %s::uuid", (str(u["id"]),))
        u = await get_user(str(u["id"])) or u
    token = secrets.token_urlsafe(18)
    await c.execute(
        "insert into auth.refresh_tokens (token, user_id, revoked, session_id, parent, created_at, updated_at) values (%s, %s, false, %s::uuid, %s, now(), now())",
        (token, str(u["id"]), session_id, parent))
    now = int(time.time())
    return JSONResponse({
        "access_token": c.sign(claims),
        "token_type": "bearer",
        "expires_in": settings.jwt_expiry,
        "expires_at": now + settings.jwt_expiry,
        "refresh_token": token,
        "user": user_json(u),
    })


async def _session_alive(session_id: str | None) -> bool:
    if not session_id:
        return True
    row = await c.fetchone("select not_after from auth.sessions where id = %s::uuid", (session_id,))
    if not row:
        return False
    na = row.get("not_after")
    if na is not None:
        if na.tzinfo is None:
            na = na.replace(tzinfo=timezone.utc)
        if na < datetime.now(timezone.utc):
            return False
    return True


async def current_user(request: Request) -> tuple[dict | None, dict | None, JSONResponse | None]:
    token = c.bearer(request)
    claims = c.decode(token) if token else None
    if not claims or claims.get("role") != "authenticated" or not claims.get("sub"):
        return None, None, c.auth_error(403, "bad_jwt", "invalid JWT: unable to parse or verify signature, token is invalid or expired")
    if not await _session_alive(claims.get("session_id")):
        return None, None, c.auth_error(403, "session_not_found", "Session from session_id claim in JWT does not exist")
    u = await get_user(claims["sub"])
    if not u:
        return None, None, c.auth_error(403, "user_not_found", "User from sub claim in JWT does not exist")
    return u, claims, None


# ---------------------------------------------------------------------------
# endpoints
# ---------------------------------------------------------------------------
@router.get("/health")
async def health():
    return {"version": "local", "name": "GoTrue (Sirājan Munīrā local backend)", "description": "Supabase Auth compatible subset"}


@router.get("/settings")
async def auth_settings():
    return {"external": {"email": True, "phone": False}, "disable_signup": True, "mailer_autoconfirm": False,
            "phone_autoconfirm": False, "sms_provider": "", "saml_enabled": False}


@router.post("/signup")
async def signup():
    return c.auth_error(422, "signup_disabled", "Signups not allowed for this instance (add users with: python manage.py create-user)")


@router.post("/token")
async def token(request: Request):
    grant = request.query_params.get("grant_type", "")
    try:
        body = await request.json()
    except ValueError:
        body = {}
    body = body if isinstance(body, dict) else {}

    if grant == "password":
        email = str(body.get("email") or "").strip()
        password = str(body.get("password") or "")
        if not email or not password:
            return c.auth_error(400, "validation_failed", "missing email or phone")
        keys = (f"ip:{c.client_ip(request)}", f"email:{email.lower()}")
        if _limited(*keys):
            return c.auth_error(429, "over_request_rate_limit", "Too many login attempts. Please wait a few minutes and try again.")
        u = await get_user_by_email(email)
        if not check_password(password, u.get("encrypted_password") if u else None) or not u:
            _failed(*keys)
            return c.auth_error(400, "invalid_credentials", "Invalid login credentials")
        if _blocked(u):
            return c.auth_error(400, "user_banned", "User is banned")
        if u.get("email_confirmed_at") is None and u.get("confirmed_at") is None:
            return c.auth_error(400, "email_not_confirmed", "Email not confirmed")
        return await _issue(u, str(uuid.uuid4()), None, "password", request)

    if grant == "refresh_token":
        rt = str(body.get("refresh_token") or "").strip()
        row = await c.fetchone("select * from auth.refresh_tokens where token = %s", (rt,)) if rt else None
        if not row:
            return c.auth_error(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found")
        if row.get("revoked"):
            upd = row.get("updated_at")
            if upd is not None and upd.tzinfo is None:
                upd = upd.replace(tzinfo=timezone.utc)
            if upd is None or (datetime.now(timezone.utc) - upd).total_seconds() > REUSE_SECONDS:
                # an old token used again: possibly stolen — end that login completely (Supabase does the same)
                if row.get("session_id"):
                    await c.execute("delete from auth.refresh_tokens where session_id = %s::uuid", (str(row["session_id"]),))
                return c.auth_error(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used")
        sid = str(row["session_id"]) if row.get("session_id") else None
        if not sid or not await _session_alive(sid):
            return c.auth_error(400, "session_not_found", "Invalid Refresh Token: Session not found")
        u = await get_user(str(row["user_id"]))
        if not u or _blocked(u):
            return c.auth_error(400, "user_not_found", "Invalid Refresh Token: User not found")
        await c.execute("update auth.refresh_tokens set revoked = true, updated_at = now() where token = %s and not revoked", (rt,))
        await c.execute("update auth.sessions set refreshed_at = now()::timestamp, updated_at = now() where id = %s::uuid", (sid,))
        return await _issue(u, sid, rt, "refresh")

    return c.auth_error(400, "unsupported_grant_type", "unsupported_grant_type")


@router.get("/user")
async def get_current_user(request: Request):
    u, _, err = await current_user(request)
    return err or JSONResponse(user_json(u))


@router.put("/user")
async def update_user(request: Request):
    u, _, err = await current_user(request)
    if err:
        return err
    try:
        body = await request.json()
    except ValueError:
        body = {}
    uid = str(u["id"])
    if body.get("email") and str(body["email"]).strip().lower() != str(u.get("email") or "").lower():
        # Supabase confirms a new address by email; the local backend has no mail, so this is done by the owner:
        return c.auth_error(422, "email_change_not_allowed", "Changing the email is done on the server: python manage.py set-email OLD NEW")
    if body.get("password"):
        if len(str(body["password"])) < 6:
            return c.auth_error(422, "weak_password", "Password should be at least 6 characters.")
        await c.execute("update auth.users set encrypted_password = %s, updated_at = now() where id = %s::uuid", (hash_password(str(body["password"])), uid))
    if isinstance(body.get("data"), dict):
        merged = {**_meta(u.get("raw_user_meta_data")), **body["data"]}
        await c.execute("update auth.users set raw_user_meta_data = %s::jsonb, updated_at = now() where id = %s::uuid", (json.dumps(merged), uid))
    return JSONResponse(user_json(await get_user(uid) or u))


@router.post("/logout")
async def logout(request: Request):
    claims = c.decode(c.bearer(request)) or {}
    uid, sid = claims.get("sub"), claims.get("session_id")
    scope = request.query_params.get("scope", "global")
    if claims.get("role") == "authenticated" and uid:
        if scope == "local" and sid:
            await c.execute("delete from auth.sessions where id = %s::uuid", (sid,))
        elif scope == "others" and sid:
            await c.execute("delete from auth.sessions where user_id = %s::uuid and id <> %s::uuid", (uid, sid))
        else:
            await c.execute("delete from auth.sessions where user_id = %s::uuid", (uid,))
    return Response(status_code=204)


@router.get("/admin/users")
async def admin_list_users(request: Request):
    who = c.caller(request)
    if not who or who.role != "service_role":
        return c.auth_error(403, "not_admin", "User not allowed")
    rows = await c.fetchall("select * from auth.users where deleted_at is null order by created_at")
    return {"users": [user_json(r) for r in rows], "aud": "authenticated"}
