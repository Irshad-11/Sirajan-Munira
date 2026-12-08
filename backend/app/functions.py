"""/functions/v1 — Python versions of the two Supabase Edge Functions in supabase/functions/.

semantic-search: embeds the query with Gemini (cached in search_query_cache) and calls sm_semantic_search.
embed-index:     builds/refreshes the passage embeddings (admin or x-cron-secret).
Both need GEMINI_API_KEY in backend/.env and the pgvector tables/functions from your Supabase database
(they come with the backup; install the extension first: sudo apt install postgresql-17-pgvector).
Without them the site still works: search falls back to word/topic matching, as on Supabase.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import math
import re
import time
import unicodedata
from typing import Any

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from . import common as c
from .config import settings

router = APIRouter(prefix="/functions/v1")

MODEL = "gemini-embedding-001"
DIMS = 1536
HEADINGS_PER_RUN, COLLECTIONS_PER_RUN, EMBED_BATCH = 5, 10, 20
MAX_INPUT_CHARS, CHUNK_TARGET, CHUNK_HARD = 3500, 650, 1100


class RateLimited(Exception):
    pass


def j(body: Any, status: int = 200) -> JSONResponse:
    return JSONResponse(body, status_code=status)


async def rpc(name: str, args: dict, token: str | None = None) -> Any:
    """Call a database function through PostgREST, like supabase-js does."""
    key = token or settings.service_role_key
    async with httpx.AsyncClient(timeout=60) as cl:
        r = await cl.post(f"{settings.postgrest_url}/rpc/{name}", json=args,
                          headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    if r.status_code >= 400:
        try:
            msg = r.json().get("message") or r.text
        except ValueError:
            msg = r.text
        raise RuntimeError(f"{name}: {msg}")
    return r.json() if r.content else None


async def rest(method: str, path: str, **kw) -> httpx.Response:
    async with httpx.AsyncClient(timeout=30) as cl:
        return await cl.request(method, f"{settings.postgrest_url}/{path}",
                                headers={"Authorization": f"Bearer {settings.service_role_key}", "Content-Type": "application/json", **kw.pop("headers", {})}, **kw)


def l2(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


async def embed(texts: list[str], task: str) -> list[list[float]]:
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not set in backend/.env")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:batchEmbedContents"
    body = {"requests": [{"model": f"models/{MODEL}", "content": {"parts": [{"text": t}]}, "taskType": task, "outputDimensionality": DIMS} for t in texts]}
    last = ""
    async with httpx.AsyncClient(timeout=60) as cl:
        for attempt in range(4):
            r = await cl.post(url, json=body, headers={"x-goog-api-key": settings.gemini_api_key})
            if r.status_code == 200:
                out = [l2(e["values"]) for e in r.json().get("embeddings", [])]
                if len(out) != len(texts):
                    raise RuntimeError(f"Gemini returned {len(out)} embeddings for {len(texts)} texts")
                return out
            last = f"{r.status_code} {r.text[:300]}"
            if r.status_code == 429 or r.status_code >= 500:
                await asyncio.sleep(1.5 * (attempt + 1) * (2.5 if task == "RETRIEVAL_DOCUMENT" else 1))
                continue
            break
    if last.startswith("429"):
        raise RateLimited("Gemini free-tier rate limit reached — wait a minute and run again.")
    raise RuntimeError(f"Gemini embedding request failed: {last}")


# ---------------------------------------------------------------------------
# semantic-search
# ---------------------------------------------------------------------------
def normalize_query(q: str) -> str:
    q = unicodedata.normalize("NFC", q)
    q = re.sub("[​-‍﻿]", "", q)
    return re.sub(r"\s+", " ", q).strip()


def clamp(v: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return fallback
    return fallback if math.isnan(n) else min(hi, max(lo, n))


async def query_embedding(query: str) -> tuple[list[float], bool]:
    h = hashlib.sha256(f"{MODEL}:{DIMS}:{query.lower()}".encode()).hexdigest()
    r = await rest("GET", f"search_query_cache?select=embedding,hits&query_hash=eq.{h}")
    if r.status_code == 200 and r.json():
        hit = r.json()[0]
        emb = json.loads(hit["embedding"]) if isinstance(hit["embedding"], str) else hit["embedding"]
        await rest("PATCH", f"search_query_cache?query_hash=eq.{h}", json={"hits": (hit.get("hits") or 0) + 1, "last_used_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
        return emb, True
    [emb] = await embed([query], "RETRIEVAL_QUERY")
    await rest("POST", "search_query_cache", json={"query_hash": h, "query": query, "model": MODEL, "embedding": json.dumps(emb)},
               headers={"Prefer": "resolution=merge-duplicates"})
    return emb, False


@router.post("/semantic-search")
async def semantic_search(request: Request):
    started = time.time()
    try:
        try:
            body = await request.json()
        except ValueError:
            body = {}
        query = normalize_query(str(body.get("query") or ""))
        if len(query) < 2:
            return j({"error": "query_too_short"}, 400)
        if len(query) > 300:
            return j({"error": "query_too_long"}, 400)
        threshold = clamp(body.get("threshold"), 0, 1, 0.55)
        limit = round(clamp(body.get("limit"), 1, 50, 20))
        offset = round(clamp(body.get("offset"), 0, 500, 0))
        emb, cached = await query_embedding(query)
        who = c.caller(request)
        token = who.token if who and who.role == "authenticated" else settings.anon_key  # admins also see hidden books
        rows = await rpc("sm_semantic_search", {"query_embedding": json.dumps(emb), "match_threshold": threshold, "match_count": limit,
                                                "match_offset": offset, "include_collections": body.get("includeCollections") is not False}, token) or []
        return j({"results": rows, "total": int(rows[0].get("total_count") or 0) if rows else 0, "cached": cached, "model": MODEL,
                  "tookMs": int((time.time() - started) * 1000)})
    except Exception as e:  # noqa: BLE001 - same contract as the Edge Function
        return j({"error": "search_failed", "message": str(e)}, 500)


# ---------------------------------------------------------------------------
# embed-index
# ---------------------------------------------------------------------------
def inline_text(n: dict) -> str:
    if n.get("type") == "text":
        return n.get("text") or ""
    if n.get("type") == "hardBreak":
        return "\n"
    return "".join(inline_text(x) for x in n.get("content") or [])


def block_texts(doc: dict | None) -> list[str]:
    out: list[str] = []

    def visit(n: dict) -> None:
        t = n.get("type")
        if t in ("heading", "paragraph"):
            out.append(inline_text(n))
        elif t == "accordion":
            if (n.get("attrs") or {}).get("title"):
                out.append(str(n["attrs"]["title"]))
            for x in n.get("content") or []:
                visit(x)
        else:
            for x in n.get("content") or []:
                visit(x)

    for x in (doc or {}).get("content") or []:
        visit(x)
    return [s for s in (re.sub(r"\s+", " ", t).strip() for t in out) if s]


def split_long(text: str, hard: int) -> list[str]:
    out, cur = [], ""
    for s in re.split(r"(?<=[.!?।॥])\s+", text):
        if len(s) > hard:
            if cur:
                out.append(cur)
                cur = ""
            out += [s[i:i + hard] for i in range(0, len(s), hard)]
            continue
        if cur and len(cur) + len(s) + 1 > hard:
            out.append(cur)
            cur = s
        else:
            cur = f"{cur} {s}" if cur else s
    if cur:
        out.append(cur)
    return out


def to_chunks(blocks: list[str]) -> list[str]:
    pieces = [p for b in blocks for p in (split_long(b, CHUNK_HARD) if len(b) > CHUNK_HARD else [b])]
    chunks, cur = [], ""
    for p in pieces:
        if cur and len(cur) + len(p) + 1 > CHUNK_TARGET:
            chunks.append(cur)
            cur = p
        else:
            cur = f"{cur}\n{p}" if cur else p
    if cur:
        chunks.append(cur)
    return chunks


async def embed_all(texts: list[str]) -> list[list[float]]:
    out: list[list[float]] = []
    for i in range(0, len(texts), EMBED_BATCH):
        if i:
            await asyncio.sleep(1.2)
        out += await embed(texts[i:i + EMBED_BATCH], "RETRIEVAL_DOCUMENT")
    return out


async def index_status() -> dict:
    s = (await rpc("sm_embedding_status", {"p_model": MODEL}) or [{}])[0]
    return {"model": MODEL, "headingsTotal": int(s.get("headings_total") or 0), "headingsPending": int(s.get("headings_pending") or 0),
            "collectionsTotal": int(s.get("collections_total") or 0), "collectionsPending": int(s.get("collections_pending") or 0),
            "chunksTotal": int(s.get("chunks_total") or 0)}


async def run_batch() -> dict:
    pending = await rpc("sm_pending_headings", {"p_model": MODEL, "p_limit": HEADINGS_PER_RUN}) or []
    items = []
    for h in pending:
        content = h.get("content")
        if isinstance(content, str):
            content = json.loads(content)
        chunks = to_chunks(block_texts(content))
        header = f"{h.get('book_title') or ''} — {h.get('title_text') or ''}".strip()
        items.append({"id": h["id"], "hash": h["content_hash"], "chunks": chunks, "inputs": [f"{header}\n{ch}"[:MAX_INPUT_CHARS] for ch in chunks]})
    vectors = await embed_all([x for it in items for x in it["inputs"]]) if items else []
    cur = written = 0
    for it in items:
        payload = [{"index": i, "content": ch, "embedding": vectors[cur + i]} for i, ch in enumerate(it["chunks"])]
        cur += len(it["chunks"])
        written += len(it["chunks"])
        await rpc("sm_store_heading_chunks", {"p_heading_id": it["id"], "p_hash": it["hash"], "p_model": MODEL, "p_chunks": payload})
    cats = await rpc("sm_pending_categories", {"p_model": MODEL, "p_limit": COLLECTIONS_PER_RUN}) or []
    if cats:
        vecs = await embed_all([str(x["doc"])[:MAX_INPUT_CHARS] for x in cats])
        for x, v in zip(cats, vecs):
            await rpc("sm_store_category_embedding", {"p_category_id": x["id"], "p_hash": x["doc_hash"], "p_model": MODEL,
                                                      "p_content": x["doc"], "p_embedding": json.dumps(v)})
    return {"processedHeadings": len(items), "processedCollections": len(cats), "chunksWritten": written}


@router.post("/embed-index")
async def embed_index(request: Request):
    try:
        who = c.caller(request)
        cron_ok = bool(settings.cron_secret) and request.headers.get("x-cron-secret") == settings.cron_secret
        if not cron_ok and not (who and who.role in ("authenticated", "service_role")):
            return j({"error": "unauthorized"}, 401)
        try:
            body = await request.json()
        except ValueError:
            body = {}
        action = body.get("action") or "run"
        started = time.time()
        if action == "status":
            return j(await index_status())
        if action == "reset":
            await rpc("sm_mark_all_stale", {})
            return j(await index_status())
        if action == "run":
            try:
                res = await run_batch()
                return j({**res, **(await index_status()), "tookMs": int((time.time() - started) * 1000)})
            except RateLimited as e:
                return j({"error": "rate_limited", "message": str(e), **(await index_status())}, 429)
        return j({"error": "unknown_action"}, 400)
    except Exception as e:  # noqa: BLE001
        return j({"error": "index_failed", "message": str(e)}, 500)
