# TEST REPORT (mock Supabase + Playwright, Chromium; plus independent reviewer agent)

| # | Test | Result |
|---|------|--------|
| 1 | Importer: ```json fence + prose, smart quotes, bare array, bad JSON (reports line/column in Bengali+English), 501 items, >1 MB, unknown ID, wrong domain, duplicate, `<img onerror>`/`<script>` in note | PASS — all handled; no script executed, no dialog, no injected `<img>` in DOM |
| 2 | `first_words` mismatch → ⚠️ with "AI said / Site says" side-by-side; no first_words → "Not checked" (not a false ✅); wrong book slug → ⚠️ | PASS |
| 3 | Temporary / Local flows; export → re-import round trip (2/2 ✅) | PASS (Global = admin path; needs real Supabase admin login, not testable on mock) |
| 4 | Local store holds only ids+notes+dates (no titles/text); content is re-read live; deleted/hidden → "missing" | PASS |
| 5 | `#<id>` of finding 31 of a 36-finding lazy book force-loads, scrolls into view (top ≈ 90 px) | PASS |
| 6 | Whole-book search of not-yet-loaded content: দোয়া → 4, variant দুআ → 4, "অনুসন্ধান 31" → 1; result click loads, scrolls, highlights | PASS |
| 7 | Limited-agent simulation (opens only given URLs, 50 KB cap): ANSWER FORMAT inside first 1.5 KB of llms.txt; master index → per-book index chain; every book's part chain reaches `END OF BOOK` with all findings (self-test page `/ai-integration/test`: 19 pass / 1 warn / 0 fail) | PASS |
| 8 | No disclaimer text in llms.txt, SKILL/SEARCH/CITATION, part files; full permalinks; `CONTENT VERSION`; ETag → 304 | PASS |
| 9 | Old URLs: `/book/<slug>.txt`, `?from=`, `/download`, Bengali slug (percent-encoded) and `book-<id8>` alias, `/f/<id>.txt`, collection `.json` / `.txt?full=1`, search & verify GET with percent-encoded Bengali | PASS (HTTP 200) |
| 10 | 360 px: import, preview, book page, guide — no horizontal scroll | PASS |

Independent reviewer: no XSS / prototype-pollution / injection found. Fixed after review: local-store import hardening (fresh ids, caps), storage-full handling, theme-token contrast, false ✅ on empty/short claims, slug check, stale preview, null-collection crash, Esc on menu, tap targets, hidden-book wording, nested-JSON guard.

Known limits: Global import and admin buttons were not exercised against a real Supabase admin session; real raw (unencoded) Bengali URLs rely on Vercel's edge percent-encoding; Gemini cannot be prefilled via URL (prompt is copied instead).

## Update: real AI output ("permalink" field, extra keys)
A real AI answer used `"permalink"` instead of `"url"` per item and added extra top-level keys (`disclaimer`, `coverage`, `source`); all 26 items showed as rejected. Now: `permalink`/`link`/`href` are read as `url` (a note says so), `heading_id`/`finding_id` as `id`, `page` as `pdf_page`; unknown top-level keys are ignored; `match` accepts any word (direct/related/peripheral). Rejected items get a "why / how to fix" panel plus a copy-ready correction prompt for the AI. Tested with a mixed file: alias items accepted; unknown ID, missing link, book-only link and foreign domain explained separately.
Bengali URL encoding: llms.txt, SKILL.md and SEARCH.md now state the UTF-8 percent-encoding rule, the `next_offset` paging rule and a fallback for tools that only open URLs the user pasted; the site's prompts embed an already-encoded search link.

## v11.26.34 — tests (mock Supabase + Playwright/Chromium, real PostgreSQL 16, independent agents)

| # | Test | Result |
|---|------|--------|
| 1 | QnA at 360 px (admin + guest): tap every control on /qna, two question pages, people, notes, manage; check `scrollWidth` and element bounds | PASS — 0 overflow (before: Edit question form made the page 507 px wide; admin ⋯ menu opened at x = −46 px) |
| 2 | ⋯ / Export menus near top, middle, bottom of the screen | PASS — placed below/above/side, always inside the viewport |
| 3 | Quote banner height for each quote (360 and 1280 px) | PASS — identical height, search box never moves |
| 4 | Question action row at 360/390 px | PASS — Ask AI · Link · Save · Export · ⋯ on one line |
| 5 | Print/PDF: TOC "Page in this PDF" vs. real pages of the generated PDF (pdftotext per page) | PASS — 0 mismatches (42-finding and 10-finding books); found and fixed a long unbroken URL that made Chrome shrink the whole printout |
| 6 | Login protection in PostgreSQL (Supabase-like auth stub): 3 failures → 10 min, 4th → 20 min, IP lock across devices, success clears locks, heartbeat, remote revoke blocks writes (RLS `sm_guard_ins`) and admin-only reads, 3-day expiry, auth session deleted, token hook 403, anon blocked from admin RPCs, migration re-run | PASS (12/12) |
| 7 | Browser: 3 wrong passwords → "Locked … 10:00" countdown, inputs disabled, still locked after reopening; device B logged out remotely from device A → notice "logged out from another device" | PASS |
| 8 | backup.sh against local PostgreSQL + Storage mock; restore-plain-postgres.sh; verify-local.sh | PASS (row counts, checksums, admin user; Storage count expectedly differs on plain Postgres) |
| 9 | Browser quick backup: JSON of all tables, ZIP of linked files | PASS |
| 10 | AI one-link pages, role-played as ChatGPT/Claude (6 + 2 prompts) and as URL-only Gemini (6 prompts + 32 search queries) by two independent agents | All questions answerable from the page; IDs verified via /f/<ID>.txt. Their findings (weak matches shown as strong, untrue match reasons, page-2 message, fuzzy false positives, two wrong top results) were fixed and re-tested: right top result for all 32 queries, "NO STRONG MATCH" for an off-topic question |
| 11 | Production preview (`vite preview`): /ai/ask, robots.txt, crawler user-agent → plain text | PASS |

Not testable here: Supabase CLI dumps and `restore-local.sh` need Docker (not available in the sandbox); real Gemini embeddings (mocked).

## v11.26.35 — follow-up round

Verified by three independent agents plus own checks (screenshots in the working environment, not shipped):
- Book page Sources: label link + copy icon only; clipboard receives the exact URL; no raw URL on the page; 0 horizontal overflow at 390 px.
- Print: cover, Book details with label + raw URL, TOC headers "Original PDF page" / "This PDF page"; "This PDF page" matched the real page for all 10 + 42 findings (0 mismatches).
- Ask AI glare: base colour in ~75 % of frames, one accent → blue → violet sweep every 5 s; contrast ≥ 4.5:1 for all stops in light theme after darkening the blue stop.
- Search with AI prompt (ChatGPT, Gemini): search link → full text → per-book files; every link 200 text/plain; full text complete (75/75 findings, no hidden book); answers built only from these links were complete and every ID resolved.
- Popover at 1366×900, 1366×768, 1920×1080: fully inside the window, last link reachable.
