"""/storage/v1 — Supabase Storage compatible file store on the local disk.

Files live in STORAGE_DIR/<bucket>/<path> (default backend/storage_data). `python manage.py init-db --from-backup`
copies the files of your Supabase backup there. Public buckets are readable by anyone at
/storage/v1/object/public/<bucket>/<path>, exactly like Supabase.
Writes need a logged-in admin (or the service key); the site's own rule (sm_session_ok: the login was not
ended remotely and is not older than 3 days) is applied too.
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse

from . import common as c
from .config import settings

router = APIRouter(prefix="/storage/v1")


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def root() -> Path:
    p = settings.storage_path
    p.mkdir(parents=True, exist_ok=True)
    return p


def safe_path(bucket: str, key: str = "") -> Path | None:
    if not bucket or "/" in bucket or bucket in (".", ".."):
        return None
    parts = [x for x in key.split("/") if x not in ("", ".")]
    if any(x == ".." for x in parts):
        return None
    base = (root() / bucket).resolve()
    p = (base.joinpath(*parts) if parts else base).resolve()
    if p != base and base not in p.parents:
        return None
    return p


async def bucket_public(bucket: str) -> bool:
    if await c.has_table("storage.buckets"):
        row = await c.fetchone("select public from storage.buckets where id = %s", (bucket,))
        if row is not None:
            return bool(row["public"])
    return bucket in [b.strip() for b in settings.public_buckets.split(",") if b.strip()]


async def can_write(request: Request) -> JSONResponse | None:
    who = c.caller(request)
    if who is None:
        return c.storage_error(400, "Error", "headers must have required property 'authorization'")
    if who.role == "service_role":
        return None
    if who.role != "authenticated":
        return c.storage_error(403, "Unauthorized", "new row violates row-level security policy")
    # the same session rule the database applies (ended / 3-day-old logins cannot write)
    if await c.has_function("public.sm_session_ok()"):
        assert c.pool is not None
        async with c.pool.connection() as conn:
            async with conn.transaction():
                await conn.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(who.claims),))
                cur = await conn.execute("select public.sm_session_ok() as ok")
                row = await cur.fetchone()
        if not (row and row["ok"]):
            return c.storage_error(403, "Unauthorized", "new row violates row-level security policy")
    return None


def can_read_private(request: Request) -> bool:
    who = c.caller(request)
    return bool(who and who.role in ("authenticated", "service_role"))


def file_meta(p: Path) -> dict:
    st = p.stat()
    mime = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
    mod = datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat().replace("+00:00", "Z")
    return {"eTag": f'"{hashlib.md5(f"{st.st_size}:{st.st_mtime_ns}".encode()).hexdigest()}"', "size": st.st_size, "mimetype": mime,
            "cacheControl": "max-age=3600", "lastModified": mod, "contentLength": st.st_size, "httpStatusCode": 200}


async def record_object(bucket: str, key: str, meta: dict | None) -> None:
    """Keep storage.objects in step (as Supabase does) when the table exists; failures are harmless."""
    if not await c.has_table("storage.objects"):
        return
    try:
        await c.execute("delete from storage.objects where bucket_id = %s and name = %s", (bucket, key))
        if meta is not None:
            await c.execute("insert into storage.objects (bucket_id, name, metadata) values (%s, %s, %s::jsonb)", (bucket, key, json.dumps(meta)))
    except Exception:  # noqa: BLE001 - optional bookkeeping only
        pass


async def read_upload(request: Request) -> tuple[bytes, str | None]:
    ctype = request.headers.get("content-type", "")
    if ctype.startswith("multipart/form-data"):
        form = await request.form()
        for _, v in form.multi_items():
            if hasattr(v, "read"):
                return await v.read(), getattr(v, "content_type", None)
        return b"", None
    return await request.body(), (ctype or None)


# ---------------------------------------------------------------------------
# buckets
# ---------------------------------------------------------------------------
@router.get("/bucket")
async def list_buckets(request: Request):
    names = {p.name for p in root().iterdir() if p.is_dir()}
    names |= {b.strip() for b in settings.public_buckets.split(",") if b.strip()}
    if await c.has_table("storage.buckets"):
        names |= {r["id"] for r in await c.fetchall("select id from storage.buckets")}
    now = datetime.now(timezone.utc).isoformat()
    return [{"id": n, "name": n, "owner": "", "public": await bucket_public(n), "created_at": now, "updated_at": now} for n in sorted(names)]


@router.get("/bucket/{bucket}")
async def get_bucket(bucket: str):
    now = datetime.now(timezone.utc).isoformat()
    return {"id": bucket, "name": bucket, "owner": "", "public": await bucket_public(bucket), "created_at": now, "updated_at": now}


@router.post("/bucket")
async def create_bucket(request: Request):
    who = c.caller(request)
    if not who or who.role != "service_role":
        return c.storage_error(403, "Unauthorized", "new row violates row-level security policy")
    body = await request.json()
    bid = str(body.get("id") or body.get("name") or "").strip()
    p = safe_path(bid)
    if not p:
        return c.storage_error(400, "Invalid Input", "invalid bucket name")
    p.mkdir(parents=True, exist_ok=True)
    if await c.has_table("storage.buckets"):
        try:
            await c.execute("insert into storage.buckets (id, name, public) values (%s, %s, %s) on conflict (id) do update set public = excluded.public",
                            (bid, bid, bool(body.get("public"))))
        except Exception:  # noqa: BLE001
            pass
    return {"name": bid}


# ---------------------------------------------------------------------------
# objects
# ---------------------------------------------------------------------------
@router.api_route("/object/public/{bucket}/{key:path}", methods=["GET", "HEAD"])
async def public_object(bucket: str, key: str):
    p = safe_path(bucket, key)
    if not p or not p.is_file() or not await bucket_public(bucket):
        return c.storage_error(400, "not_found", "Object not found")
    return FileResponse(p, media_type=mimetypes.guess_type(p.name)[0] or "application/octet-stream",
                        headers={"Cache-Control": "public, max-age=3600"})


@router.api_route("/object/authenticated/{bucket}/{key:path}", methods=["GET", "HEAD"])
async def auth_object(bucket: str, key: str, request: Request):
    return await get_object(bucket, key, request)


@router.post("/object/list/{bucket}")
async def list_objects(bucket: str, request: Request):
    if not can_read_private(request) and not await bucket_public(bucket):
        return JSONResponse([])
    try:
        body = await request.json()
    except ValueError:
        body = {}
    prefix = str(body.get("prefix") or "").strip("/")
    limit = int(body.get("limit") or 100)
    offset = int(body.get("offset") or 0)
    search = str(body.get("search") or "").lower()
    sort = body.get("sortBy") or {}
    d = safe_path(bucket, prefix)
    if not d or not d.is_dir():
        return JSONResponse([])
    entries = []
    for p in d.iterdir():
        if search and search not in p.name.lower():
            continue
        if p.is_dir():
            entries.append({"name": p.name, "id": None, "updated_at": None, "created_at": None, "last_accessed_at": None, "metadata": None})
        elif p.is_file():
            m = file_meta(p)
            entries.append({"name": p.name, "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{bucket}/{prefix}/{p.name}")),
                            "updated_at": m["lastModified"], "created_at": m["lastModified"], "last_accessed_at": m["lastModified"], "metadata": m})
    col = sort.get("column") or "name"
    rev = str(sort.get("order") or "asc").lower() == "desc"
    entries.sort(key=lambda e: (e["metadata"] is not None, str(e.get(col) or "")), reverse=rev)
    return JSONResponse(entries[offset: offset + limit])


@router.post("/object/move")
async def move_object(request: Request):
    return await _move_copy(request, move=True)


@router.post("/object/copy")
async def copy_object(request: Request):
    return await _move_copy(request, move=False)


async def _move_copy(request: Request, move: bool):
    if (err := await can_write(request)):
        return err
    body = await request.json()
    bucket = str(body.get("bucketId") or "")
    src, dst = safe_path(bucket, str(body.get("sourceKey") or "")), safe_path(str(body.get("destinationBucket") or bucket), str(body.get("destinationKey") or ""))
    if not src or not dst or not src.is_file():
        return c.storage_error(400, "not_found", "Object not found")
    dst.parent.mkdir(parents=True, exist_ok=True)
    (shutil.move if move else shutil.copy2)(src, dst)
    return {"message": "Successfully moved" if move else "Successfully copied", "Key": f"{bucket}/{body.get('destinationKey')}"}


@router.get("/object/{bucket}/{key:path}")
async def get_object(bucket: str, key: str, request: Request):
    p = safe_path(bucket, key)
    if not p or not p.is_file():
        return c.storage_error(400, "not_found", "Object not found")
    if not await bucket_public(bucket) and not can_read_private(request):
        return c.storage_error(400, "not_found", "Object not found")
    return FileResponse(p, media_type=mimetypes.guess_type(p.name)[0] or "application/octet-stream")


@router.api_route("/object/{bucket}/{key:path}", methods=["POST", "PUT"])
async def upload_object(bucket: str, key: str, request: Request):
    if (err := await can_write(request)):
        return err
    p = safe_path(bucket, key)
    if not p or p == safe_path(bucket):
        return c.storage_error(400, "Invalid Input", "invalid object name")
    upsert = request.method == "PUT" or request.headers.get("x-upsert", "").lower() == "true"
    if p.exists() and not upsert:
        return c.storage_error(409, "Duplicate", "The resource already exists")
    data, _ = await read_upload(request)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    await record_object(bucket, key, file_meta(p))
    return {"Key": f"{bucket}/{key}", "Id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{bucket}/{key}"))}


@router.delete("/object/{bucket}/{key:path}")
async def delete_one(bucket: str, key: str, request: Request):
    if (err := await can_write(request)):
        return err
    p = safe_path(bucket, key)
    if not p or not p.is_file():
        return c.storage_error(400, "not_found", "Object not found")
    p.unlink()
    await record_object(bucket, key, None)
    return {"message": "Successfully deleted"}


@router.delete("/object/{bucket}")
async def delete_many(bucket: str, request: Request):
    if (err := await can_write(request)):
        return err
    body = await request.json()
    out = []
    for key in body.get("prefixes") or []:
        p = safe_path(bucket, str(key))
        if p and p.is_file():
            p.unlink()
            await record_object(bucket, str(key), None)
            out.append({"name": key, "bucket_id": bucket})
    return out
