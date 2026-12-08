"""Sirājan Munīrā local backend — one address that answers like a Supabase project.

    /rest/v1/*       → PostgREST (the same program Supabase runs) — tables, views, RPC functions, RLS
    /auth/v1/*       → login, token refresh, logout (Supabase Auth compatible)
    /storage/v1/*    → files on the local disk (Supabase Storage compatible)
    /functions/v1/*  → semantic-search, embed-index (Python versions of the Edge Functions)

Start it with:  python run.py   (that also starts PostgREST)
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from urllib.parse import unquote_plus

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from . import auth, common as c, functions, storage
from .config import POSTGREST_VERSION, settings

HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade",
       "content-length", "content-encoding", "host"}
http: httpx.AsyncClient | None = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    global http
    await c.open_pool()
    http = httpx.AsyncClient(timeout=httpx.Timeout(60, connect=5), limits=httpx.Limits(max_connections=50))
    try:
        yield
    finally:
        await http.aclose()
        await c.close_pool()


app = FastAPI(title="Sirājan Munīrā local backend", version="1.0", docs_url="/docs", redoc_url=None, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
    expose_headers=["Content-Range", "Range", "Content-Profile", "Preference-Applied", "Location", "X-Total-Count", "Content-Location"],
    max_age=3600,
)
KEY_FREE = ("/storage/v1/object/public/",)  # public file links work without a key, as on Supabase


@app.middleware("http")
async def require_apikey(request: Request, call_next):
    """Like Supabase's gateway: every API call carries the project's anon or service key (header or ?apikey=)."""
    path = request.url.path
    if request.method != "OPTIONS" and path.startswith(("/rest/v1", "/auth/v1", "/storage/v1", "/functions/v1")) \
            and not path.startswith(KEY_FREE) and path != "/auth/v1/health":
        key = request.headers.get("apikey") or request.query_params.get("apikey") or ""
        if not key:
            return JSONResponse({"message": "No API key found in request", "hint": "No `apikey` request header or url param was found."}, status_code=401)
        if key not in (settings.anon_key, settings.service_role_key):
            return JSONResponse({"message": "Invalid API key", "hint": "Double check your Supabase `anon` or `service_role` API key."}, status_code=401)
    return await call_next(request)


app.include_router(auth.router)
app.include_router(storage.router)
app.include_router(functions.router)


@app.get("/")
async def index():
    return {
        "name": "Sirājan Munīrā local backend (Supabase compatible)",
        "url": settings.api_url,
        "rest": f"{settings.api_url}/rest/v1/", "auth": f"{settings.api_url}/auth/v1/health",
        "storage": f"{settings.api_url}/storage/v1/bucket", "functions": ["semantic-search", "embed-index"],
        "postgrest": POSTGREST_VERSION, "docs": f"{settings.api_url}/docs",
    }


@app.get("/health")
async def health():
    out = {"api": True, "database": False, "postgrest": False}
    try:
        out["database"] = bool(await c.fetchone("select 1 as ok"))
    except Exception as e:  # noqa: BLE001
        out["database_error"] = str(e)
    try:
        assert http is not None
        r = await http.get(f"{settings.postgrest_url}/", headers={"Authorization": f"Bearer {settings.anon_key}"})
        out["postgrest"] = r.status_code < 500
    except httpx.HTTPError as e:
        out["postgrest_error"] = str(e)
    return JSONResponse(out, status_code=200 if all(v for k, v in out.items() if not k.endswith("_error")) else 503)


@app.api_route("/rest/v1/{path:path}", methods=["GET", "POST", "PATCH", "PUT", "DELETE", "HEAD"])
async def rest_proxy(path: str, request: Request):
    """Pass the request to PostgREST the way Supabase's gateway does."""
    apikey = request.headers.get("apikey") or request.query_params.get("apikey") or ""   # checked by require_apikey
    auth_h = request.headers.get("authorization", "")
    headers = {k: v for k, v in request.headers.items()
               if k.lower() not in HOP and k.lower() not in ("apikey", "accept-encoding", "origin", "referer", "x-forwarded-for", "authorization")}
    # only a Bearer token is passed on; without one the request runs with the key's role (anon / service_role)
    headers["authorization"] = auth_h if auth_h.lower().startswith("bearer ") and len(auth_h) > 7 else f"Bearer {apikey}"
    # the database reads the caller's address from x-forwarded-for (login-security page)
    headers["x-forwarded-for"] = c.client_ip(request)
    query = "&".join(p for p in (request.url.query or "").split("&")
                     if p and unquote_plus(p.split("=", 1)[0]).strip().lower() != "apikey")  # never pass the key on (not even as %61pikey)
    url = f"{settings.postgrest_url}/{path}" + (f"?{query}" if query else "")
    assert http is not None
    try:
        r = await http.request(request.method, url, headers=headers, content=await request.body())
    except httpx.HTTPError:
        return JSONResponse({"message": "PostgREST is not running. Start the backend with: python run.py"}, status_code=503)
    out = {k: v for k, v in r.headers.items() if k.lower() not in HOP}
    return Response(content=r.content if request.method != "HEAD" else b"", status_code=r.status_code, headers=out)
