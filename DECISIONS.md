# DECISIONS

Format: **Chosen** / Rejected / Why. (Options were compared by an independent reviewer pass; see TEST_REPORT.md.)

1. **AI files are generated live by one serverless function (`api/ai.js`), not by a build script.**
   Rejected: static files via a build script (stale until next deploy; the DB is edited from the admin UI, so content changes would not show up). Why: content changes appear within ~5 min (s-maxage=300) and ETag/`CONTENT VERSION` tells agents what changed. No build step to remember.
2. **Chunked text parts (~60 KB, `AI_PART_BYTES` env to tune) chained with `NEXT:` / `END OF BOOK` markers.**
   Rejected: one giant file (agents truncate at ~50 KB), per-finding only (too many requests). Why: a limited agent can follow links one by one and *knows* when it reached the end.
3. **Index file (`index.tsv`: id, title, PDF page, first words, permalink) + keywords + synonyms as the primary discovery path**, search API as a bonus.
   Rejected: relying on query-building (`?q=`) — many agents can only open URLs they were given.
4. **ASCII alias `book-<first 8 id chars>` for Bengali slugs; old/Bengali slugs still work** (percent-encoded). Rejected: renaming slugs in the DB (breaks old links).
5. **Disclaimer text removed from all AI-facing files (D2).** Metadata is neutral; rules live in the ANSWER FORMAT block at the top of `llms.txt` and `SKILL.md` with two few-shot examples built from live findings (always real permalinks).
6. **Local collections store only `{id, note, addedAt, relevance, match}`.** Titles/pages/text are re-read from the DB on every view, so a content update never leaves stale copies; deleted findings show as "missing". Rejected: storing a snapshot (goes stale, bigger quota use).
7. **Pasted JSON is untrusted data.** Parsed with `JSON.parse` only; nothing from it is fetched; all text rendered through React (escaped); URLs are never turned into links from pasted data (only the DB-resolved permalink is used); only this site's host and the production host are accepted; ≤1 MB / ≤500 items.
8. **AI claims are verified, not trusted:** `first_words`, title and page are fuzzy-compared (Bengali-normalised) with the real finding → ✅ / ⚠️ with a side-by-side "AI said / Site says". The site's data always wins.
9. **Global (site-wide) import is admin-only, add/merge only** (never deletes), with a diff preview (new vs already present).
10. **Whole-book search = server-side `ilike` on `search_text`** with every word AND-ed and each word OR-ed over spelling variants + synonyms (not dependent on lazy-loaded batches). Results click → `jumpTo` loads the needed batch on demand, scrolls and highlights.
11. **`/guide` (Bengali) is separate from `/ai-integration` (English technical guide)**; they link to each other. Different accent colour (purple) for the new "AI এজেন্ট সিস্টেম" section.

## Chose NOT to build (and why)
- **MCP server** — optional in the brief; `openapi.json` + plain GET endpoints already work for coding agents and most chat tools. Adds hosting + auth surface.
- **Server-side storage of user collections / accounts** — Local + export/import covers it without a login system or personal-data storage.
- **Automatic rewriting/repair of data-quality problems** — the admin report (`/ai-integration/quality`) lists them; fixing content is an editorial decision.
- **Prebuilt static files + build script** — see decision 1.

## Round: use the site's own collection design
- Local/temporary collections now render through the existing `CategoryDetail` (same header, chips, list, side panel); the separate co-* collection view was removed. `/my-collections/:id` routes to it; `/my-collections` redirects to `/collections`.
- `/collections` gets an "On this device" section (same row design) and an "Import JSON" link; `/collections/import` stays a separate page.
- Added to the existing page for local collections only: notes, remove, search, book filter, copy links, export JSON, copy as AI context, save temp → device, delete. Group-by-book and sort were dropped.
- More menu: AI Integration + llms.txt (+ admin tester). Footer back to original links. No nav entries for guide / AI system (the landing page has them).
- Removed the per-heading Cite button; the Add menu is temp/local only (admins already have the existing "Collection" button for site collections).
- Removed left accent borders (help panel, notes, question box, test rows, selected item).

## Round: links-only import
- Import JSON is now `{"name": "...", "links": ["permalink", ...]}`; everything else comes from the database. Old formats (items/id/url) still parse. Export writes the same small shape.
- "Copy as AI context" removed (button, landing copy). llms.txt / SKILL.md / prompts tell AI to return only name + links.
- Collection side panel widened (up to ~52% of the page). Admins can save the imported collection as a site collection (import page, or "Save to site" on a local collection).
- Splash shows version v07.26.34 at the bottom.

## Round: universal finding-ID search
- `/f/<id>` (and `/find`) open the finding for people (same id as `/f/<id>.txt` for agents). Search page has a "Find by ID" panel; the nav quick-search jumps straight to the heading when it contains one id.
- Any pasted text works: bare id, "K<id>" (stray letter ignored), permalink, a whole AI answer (several ids; duplicates counted once). "Open in new tab" is remembered.
- Wrong/typo'd/partial id → nearest valid ids ("Did you mean", differing characters marked), using a lazily loaded id index.
- AI rules (llms.txt / SKILL.md): one compact line per finding: quote + FULL book title + PDF page + full 36-char id, no URLs, no letter prefixes, no duplicates. Collection JSON `links` accept bare ids.

## Round: ID search polish
- Input is one line (grows up to ~4 lines for pasted text). Nav quick-search clears after submit; /f/<id> and URL-driven jumps replace the history entry, so Back no longer re-redirects.
- "Find on paste" checkbox (default on, remembered): paste → jump after 0.7 s; off → press Find/Enter.
- Collections: import accepts a plain list/AI answer (every id found is taken); a local collection has an "Add by finding ID or link" box.
- IDs: Postgres `gen_random_uuid()` (UUIDv4, 122 random bits, ~5.3e36 values) plus a primary-key constraint, so duplicates are impossible. Editing runs UPDATE on the same row, so the id never changes. Only deleting and re-creating a finding gives a new id.

## Round: checkbox + AI defaults
- Checkbox 22px → 17px, checked mark is a star (radio unchanged, dot 7px).
- AI defaults: chat answers = quote + full book + page + id only (links only if the user asks); collection JSON = full permalinks by default (ids accepted if the user asks for ids).

## Round: scroll, search hints, AI docs trimmed
- Every page opens at its top, also after Back (history scroll restoration off; page held at top ~1.6 s unless the reader scrolls). Hash links (#id, #guide) still scroll themselves. Search page no longer restores its old scroll position.
- Search box: "Try:" chips removed; placeholder rotates short English phrases ("Try something here to search", "Powerful Search option available", ...).
- AI docs reviewed by 3 separate agents (efficiency, consistency, a simulated file-only AI). Changes: ANSWER FORMAT rewritten for topic questions (grouped sub-theme headings; “quote” (first 1–2 words of book, p.page) → id), quote rule (copy first_words, max 15 words, "title only" if none), id/page come from the book's index.tsv, one trailing "Read N of M" line only if incomplete. llms.txt 897 → ~490 words, SKILL.md 1033 → ~450. Index files: `short` column in the book list, `# SHORT:` in book indexes, first_words without "…", Bengali slugs percent-encoded in permalinks. CITATION.md/SEARCH.md aligned; copy-paste prompts on the site shortened.

## Round: landing AI guide for readers
- AI section rewritten as 5 user steps (ask -> paste in ChatGPT/Claude -> reply with IDs -> Find by ID -> collection), each with an animated replica (src/components/AiReplica.tsx). Developer file lists removed from the main flow (kept at /ai-integration).
- Replicas use generic chat UI (no brand UI); labelled "উদাহরণ". Mobile: nav/url bar hidden, canvas scaled.
- Hero: floating AI Agent badge (.lnd-aibadge) linking to #ai-agents.
- Verified by a review agent; fixed: step check/spinner states, Ctrl/⌘ hint, reply loop replay, tip timing. Known: text small at 360px (scaled canvas).
- Landing AI copy humanized: short, English terms (topic, paste, ID, search, collection), no filler lines.

## Round v08.26.34
- Splash version v08.26.34.
- Did-you-know: Hijri date from Intl islamic-umalqura in Asia/Dhaka with admin day offset; events stored in site_settings key did_you_know (no table); 12 built-in events, 10 presets (joy/calm/mourning). Calm = no effects (Ashura). Section under hero, top banner once per event per Hijri year (localStorage sm_dyk_seen), splash tint/effects from cache. /events = demo gallery + admin editor; ?dyk=<id> previews.
- Q&A: slug /qna, Bengali title প্রশ্নোত্তর. Tables in supabase/migrations/20261203_qna.sql (run once); demo rows in supabase/demo_qna.sql. People have a ferka field; answers group by ferka with side-by-side compare. Ratings per visitor (localStorage id). Edit history = previous snapshot per update. Link/button links in rich editor (btn attribute).
- AI/Export: /book/<key>/full.txt|md|json, meta.json, /bulk.zip (server cap ~4 MB), /qna.txt|json, /qna/index.tsv, /qna/q/<id>.txt|json; documented in llms.txt, SKILL.md, openapi. /export page builds bulk zip in the browser (no size limit). Book page: markdown now carries IDs, new JSON download.
- Mobile nav: frosted full-height sheet, scroll lock, morphing icon. Hero AI badge minimal on mobile.

### v08.26.34 – verification fixes
- qna_history: only signed-in admins can read (hidden/deleted text no longer public).
- Ratings go through `qna_rate()` (security definer); direct table access closed. Re-run `20261203_qna.sql`.
- Service worker bumped to sm-v3 and new endpoints (full.*, meta.json, bulk.zip, qna*) are never cached.
- Edit forms (person, event) keyed so switching rows can't write into the wrong record.
- Ferka chips use an "off" list, so new ferka answers always show.
- Bulk zip dedupes by book id; answer links absolute; code marks kept.
- Banner marks "seen" only after it actually shows; CTA uses router Link.


### v08.26.34 (2) – conversational QnA
- QnA is an authored, conversational record, not a public Q&A board: Question → answers by named people → follow-ups asked to a specific answer's person. No side-by-side compare; ferka is a chip on each answer.
- Follow-ups are real questions (`parent_id`, `parent_answer_id`, `asked_to`). `is_main` decides if they are also listed as main questions; otherwise they show only chained (branch icon). Search still finds them.
- Composer pre-fills answer meta (designation, ferka, date, medium) from the person and their last answer; every field is editable per answer (`answers.meta`).
- Topic, tag and person can be created inside the question and answer forms.
- Sidebar (drawer on mobile) with filter box, counts, most-used/A–Z, show-all, multi-select tags: built for 100+ topics/tags.
- The rich editor was wrapped in a `<label>`, so clicks forwarded to the first toolbar control. Now a plain div.
- Hijri date: Aladhan `gToH` API, cached per day, offline fallback to Umm al-Qura; admin day offset still applies. Demo event 'demo-today' shows during Jumada II 21–30.
- Nav: "QnA" and "Events" in the main nav. QnA/Events UI chrome is English.

## Round (3): nav, Events overlay, Hijri hero, ferka-distinct QnA

- Nav: desktop is full-width, single line (nowrap); search shrinks, extra controls hide below 1180px, search hides below 960px.
- Events banner: full overlay (about 55% of the screen) with dimmed backdrop. "Details" navigates to `/#did-you-know`, and DykSection scrolls to the hash after mount (verified: scrollY changes).
- Hijri date: big hero (Bengali + English + Gregorian in both languages) on Events page, compact DateBand on home. Source is the Aladhan gToH API (cached, 10 min failure cache), fallback Intl islamic-umalqura. No manual editing needed; admin can only set a day offset.
- Upcoming events list: next occurrences computed from Hijri month/day, shows Hijri date, Gregorian date and "in N days".
- QnA answers: grouped by ferka with tabs (All / per ferka + counts), a colour per ferka used on the group rail, chip and avatar, so a change of person/ferka is obvious.
- Follow-ups: each one is collapsible, plus Expand all / Collapse all for big threads.
- Question list: ferka chips, follow-up preview, Cards/Compact toggle.
- Known leftovers: real Aladhan response shape unverified from sandbox, admin flows tested on mock backend only, sidebar not load-tested with 100+ items, People manage list has no search box.

## Round (4): square look, banner motion, scale checks

- All QnA and Events lists, cards, boxes, inputs, buttons and chips are square (border-radius 0). Only real circles stay round (avatars, colour dots, close button).
- Banner motion: slide-down + backdrop fade, staged fade-up of date, title, text and button, drifting glow, pulsing button, floating particles. All off under prefers-reduced-motion. Verified animation names are active in a real browser.
- Sidebar load test with 162 topics, 222 tags, 48 people, 123 questions: filter works (11 hits for a prefix), "Show all" list scrolls inside a 360px box (page height 5115px -> 1072px), topic/tag selection filters the list, no console errors.
- Manage > People: search by name, role or ferka (shown when more than 8 people), "No match" state, 20 per page with "Show more".

## Round (5): minimal QnA, calendar, banner rules, landing, breadcrumbs

- QnA redesigned minimal (R&D agent spec: type + whitespace + hairlines, no cards/pills/boxes). New `qna-min.css` + `mq-*` markup. List = plain rows (title + one meta line). Question page = title, meta line, rating, plain text actions; answers grouped by ferka with a small coloured label (4 muted tones only); follow-ups folded behind a "N follow-ups ▸" text toggle with one indent. Admin tools are one "⋯" menu plus "+ Add answer / + Ask follow-up" text links.
- Rating exists only on the main question (answers have none).
- QnA quote banner is plain text and swipeable (touch or drag) with dots; auto-rotates every 9s.
- Events: no demo/preview any more. Banner shows for today's events, and for events marked "major" during the 3 days before. A visitor sees it again after 3 hours (per event and Hijri year), so events return every year.
- Banner icons are custom per event: pick from a set, or paste emoji/text/SVG/image link; direction (up/down/left/right/sway) and amount are editable.
- Hijri calendar on /events: 1 month on phones, 3 on wide screens, dots for events, tap a day for its events.
- Landing: hero buttons Bookshelf, Collections, QnA (teal), AI Agent (animated). Newest books wrap in a grid (5 rows desktop, 4 phone) with "See all books". Recent questions block. "What's inside" lists the new features.
- Book details show Book ID (short, click to copy the full ID).
- Breadcrumbs sitewide via `lib/crumbs.tsx` (CrumbsProvider in Layout; pages can set a custom trail, others get one from the URL).

## Round (5b)
- Hero: Collections button removed (Bookshelf, QnA, AI Agent remain).
- Landing AI Agent section reduced to a heading, one line and links to /ai-integration and /export (prompts and the 5-step guide removed from the landing page).
- QnA quote banner is back to the original framed design (eyebrow, title, quote, Copy/Share, dots), now swipeable.
