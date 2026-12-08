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

## Round (6): QnA v2, importance, banner timing, calendar views

- **Events banner waits for the splash.** `src/lib/splashGate.ts`: the splash reports when it is gone; the banner opens 2.5 s later (`BANNER_DELAY_MS` in `Dyk.tsx`). With no splash (second visit in the same tab) it still waits 2.5 s after the page opens. Verified: no banner during the splash; it appears about 2.5 s after the splash ends.
- **Calendar views** on /events: Hijri (Hijri big, English date small) or English (English big, Hijri date small). Choice remembered (`sm_cal_view`). Event days are filled with a light tint of the event's colour instead of dots; today has an outline.
- **Public rating removed.** Stars and `rate()` are gone from the app; `qna_rate()` and the `qna_rating_stats` view are dropped by the migration. Replaced by **Importance (1–5)**, set only by the admin (question toolbar or question form), shown to everyone as 5 small dots; the list can sort by "Most important". API exports carry `importance` instead of `rating`.
  **Run once:** `supabase/migrations/20261204_qna_importance.sql` (adds `qna_questions.importance`, drops visitor rating, copies the old average rating into importance where empty).
- **QnA question page redesigned** after two independent reviewer passes (desktop/IA and mobile) and a third judge round:
  - Order: kicker "Question · topic" → title → one meta line (asked, answers, follow-ups, updated, importance) → "Asked to" with avatars → description (6 lines, "Read more") → links/sources/tags → Ask AI · Copy link · Save.
  - "N Answers" heading with an avatar stack and names of everyone who answered; "Answers from: Sunni (2) · Shia (1)" jump line when there is more than one ferka.
  - Answer: 32px avatar, name, ferka (shown on the answer only when there is a single ferka; otherwise the group heading carries it), second line designation · medium · date (the date is the permalink). "Copy link" appears on hover (desktop).
  - Follow-up: rail + "Q" mark + "↳ Follow-up to <person> · date · awaiting reply"; description muted and clamped; replies inside the rail are compact (22px avatar, "Reply", name, date). Folded only when there are more than 2. Deeper than 2 levels → "Continue this thread".
  - **Tabs vs stacked:** both were built and screenshotted; all three reviewers chose stacked groups (tabs hide the comparison, overflow on phones, leave readers filtered without noticing). Tabs code removed.
  - Admin: visible toolbar under the question (Add answer, Edit question, Importance, ⋯ for pin/hide/history/delete/loose follow-up); "Ask follow-up" link under each answer; "Add reply" under each follow-up; "New question" button on the list.
- **Ask AI** box (top action and again at the end of the thread): prompt textarea + "Copy prompt + full question". The copied text has reply rules, the reader's request, and the whole thread (question, description, links, every answer with person/designation/ferka/date/medium/sources/IDs, follow-ups and replies nested) plus the `.txt` link. `src/pages/qna/aiContext.ts`.
- QnA banner: Copy quote / Share buttons removed. List rows: topic · date · answers (or "Not answered yet") · follow-ups · importance dots, then avatars + names + ferka.

## Round (7): QnA v3 — scale, side rails, AI, notes, planned follow-ups

**Run once:** `supabase/migrations/20261205_qna_v3.sql` (after `20261204_qna_importance.sql`). Adds `qna_questions.attachments` (public), tables `qna_planned` and `qna_notes` (admin only, RLS). Without it the site still works; adding attachments/notes/planned items asks you to run it.

- **Importance:** one star filled to value/5 plus "4/5".
- **⋯ menus** close on outside tap, Escape, or after choosing. **Read less** returns you to where the text is cut.
- **Reply form:** a reply to a follow-up starts with the person it was asked to; designation/ferka/medium come from their profile, else from the answer being followed up. Designation and ferka fields suggest every value already used; a new value is accepted and, if the profile lacks it, saved to the profile.
- **Sources** under questions/answers are a small numbered list (icon, title, domain). Pinned = pin icon + slim accent mark.
- **Big threads** (tested with 107 follow-ups): 6+ follow-ups under an answer fold to "▸ 66 follow-ups · 84 replies · last …"; open shows 2, then batches of 10, with "▴ Collapse" at the bottom; indentation happens once (deeper levels sit flat: "Follow-up · reply to X"); deeper than 3 levels → "Continue this thread"; long reply chains show first + last; "Open all follow-ups · Close all". Deep links (`#a-…`, `#q-…`, also in-page hash changes) unfold their whole path, mark the target until you scroll, and suppress the events banner.
- **Side rails (≥1200px):** left = Attachments (supporting material, not sources; documents/images/links/audio-video; admin adds by URL, upload or drop; reorder/remove on hover; image lightbox). Right = "In this thread" outline (answers in page order with ↳ follow-up counts, current one highlighted) + "Sources & links" (deduplicated across question, answers, follow-ups, replies and links inside the text; "used N× · in Name ×k"; click jumps there and unfolds; click again for the next place). Below 1200px: "All sources / All attachments" buttons and a floating thread bar ("Answer 1 of 3 · name") open a right drawer (tablet) or bottom sheet (phone) with Outline | Sources | Attachments; the page behind is locked.
- **Ask AI:** on every question (top and end of thread) and on the QnA page for all questions. Animated sparkle icon (subtle; still when reduced motion). The copied prompt carries public links an AI with web access reads (`/qna/q/<id>/thread.txt|.md|.json`, or `/qna.txt`, `/qna/index.tsv`); optional "paste the full text"; one-click "open in ChatGPT / Claude / Perplexity".
- **New public endpoints:** `/qna/q/<id>/thread.txt|.md|.json` (whole conversation incl. follow-ups, replies, attachments) and `/qna/ai.txt` (guide). Documented in llms.txt, SKILL.md, openapi.json, the AI Integration page and the Export page. Attachments appear in all Q&A exports, marked "supporting material, not a source".
- **Export menu** on a question: copy whole thread, download .md, download .json, open .txt.
- **Admin Notes** (`/qna/notes`): quick thoughts, first line = title; press **N** anywhere in QnA (or "Quick note"); link to a question, pin, archive, search, "Make question" (prefilled form; note becomes "used"). Notes linked to a question show folded on that question with "Make follow-up".
- **Planned follow-ups** (admin only, folded under the admin toolbar): add titles (optionally "for" a person); "Ask" opens the follow-up form prefilled under that person's answer; once posted it is ticked with a link.
- **Management is distributed:** People page `/qna/people` (public directory; admin adds people), each profile has Edit / Hide / Delete for the admin; topics and tags are renamed/deleted/added right in the QnA sidebar (pencil, +); banner quotes are edited on the banner; `/qna/manage` is now just "Topics & tags" in bulk.
- **Calendar** toggle reads Hijri / Gregorian.
- UX was checked over 4 review rounds by independent AI reviewers with screenshots. (The review screenshots in `docs/` were removed from the package in v11.)

## Round v11.26.34 — mobile QnA, login protection, backend backup, AI for every assistant

**Run once:** `supabase/migrations/20261208_v11_security_backup.sql` (after the earlier migrations). Without it the site still works: the lock and the 3-day limit then work per browser only, the Backup page shows row counts instead of the live schema, and analytics has no device/source context.

- **QnA on phones.** Nothing can widen the page sideways any more: long links and editor content wrap, and `html`/`.app-shell` use `overflow-x: clip` as a safety net (clip, not hidden, so sticky bars and window scrolling keep working). Every "⋯"/Export menu is placed by `placeMenu()` (parts.tsx) where it fits — below, above, then left/right of the button — and always inside the screen (a menu used to open at x = −46 px). Verified by a crawler that taps every control at 360 px and checks `scrollWidth` and element bounds.
- **Quote banner** stacks all quotes in one grid cell, so its height is the longest quote's and the page never jumps when quotes change (measured: same height for every quote).
- **Question page action row:** Ask AI · Link · Save · Export · ⋯ on one line, also at 360 px. The ⋯ holds All sources / attachments / outline (below 1200 px), Copy question ID and, for the admin, the former toolbar menu (pin, hide, history, delete …).
- **Ask AI** uses the same crossfading ChatGPT › Gemini › Claude logos as the AI Integration page and llms.txt menu, plus a slow colourful glare through the text (`.ai-glare`, still under reduced motion).
- **Analytics** rebuilt: time ranges with comparison to the previous period, plain-language "What stands out", daily views + readers chart, most read books / findings / QnA questions / collections with names and links, weekday × hour heat map (Dhaka time), devices, referring sites, reader loyalty, content health (missing PDF pages, empty books, unanswered questions, unread messages) and findings added per month. Events now carry optional `meta` (device class, referrer host, language, path; no personal data); QnA and Events views are tracked.
- **Backend Backup page** (`/admin/backup`, admin only, More menu): how the backend runs, live schema (`sm_schema_info()`), step-by-step Ubuntu backup → restore → verify with scripts in `scripts/backup/` (Supabase CLI dumps + pg_dump, every Storage file with SHA-256 manifest, Edge Function code, secrets file, row counts; `restore-local.sh` brings it up in a local Supabase and writes `.env.backup-local` so `npx vite --mode backup-local` runs the site on it; `verify-local.sh` compares everything). Quick browser backup (JSON of all tables, ZIP of linked files, import) moved here from Analytics. Tested: backup.sh against a local Postgres + Storage mock, restore-plain-postgres.sh, verify-local.sh.
- **Login protection** (`/admin/security`, More menu): sessions with device, IP, start, last activity, expiry; total and failed logins with time, device and IP; remote logout of one or all other devices; 3-day maximum; 3 tries per device id *and* per IP, then 10 min lock doubling per further failure (cap ≈ 7 days, reset after success or 24 h quiet). Enforcement: SECURITY DEFINER RPCs + restrictive RLS policies (`sm_guard_*`) so an ended/expired session cannot write or read admin-only tables even before its JWT expires; its auth session row is deleted so it cannot refresh. Optional `sm_access_token_hook`. Tested in PostgreSQL 16 with a Supabase-like auth stub (12 scenarios) and in the browser (lock countdown, remote logout notice).
  Rejected: client-only lock (bypassable), Supabase "time-box sessions" (paid plan), password-verification hook (Team plan).
- **Landing:** reader's guide has an "AI Integration" step after Semantic search with an animated walk-through (question → copy prompt → ChatGPT/Gemini/Claude → AI reads the link → IDs → Find by ID) and links to the pages to visit. "What's inside" cards show their own icon large in the background, drifting.
- **Print / PDF:** designed cover (site logo, book cover, original author, "Findings — selection & Bengali translation: Irshad Hossain", site and link, date), page numbers in the footer, Book details with each source as a link plus its full raw URL, TOC columns "Original Book PDF Page Number" and "Page in this PDF" (computed from the real A4 layout before printing — checked against the generated PDF: 0 mismatches for a 42-finding book), closing "About these findings" page. The book page's Sources list also shows the raw URL under each link.
- **AI for every assistant:** `/ai/ask/<question>` (also `/ask/…`, `?page=2`) returns plain text with the best findings, their full text, book, PDF page, ID and why they matched — so ChatGPT and Gemini, which cannot download files or build URLs, get everything from the one link the site puts in the prompt. New retrieval engine (`api/_lib/semantic.js`): Bengali stemming, spelling-variant folding, trigram fuzzy matching, a concept lexicon (`concepts.js`; admins can add groups in `site_settings.ai_concepts`) that maps English names and *described events* to topics, BM25 ranking, fusion with the embedding search when available. `/ai-integration/search` uses it (ranked, `understood_as`, `relevance`, accepts `query=`/`question=`), `/ai/catalog.txt` lists every finding, `/ai.txt` is the short guide; llms.txt/SKILL.md/SEARCH.md/openapi lead with the one-link method. TSV files are served as text/plain inline. Known AI crawlers (ChatGPT-User, Claude-User, Perplexity, GoogleOther …) opening a normal page link (`/book/…`, `/f/…`, `/qna/q/…`, `/search?q=`) get the plain-text version (Vercel `has` rewrites; Googlebot/Bingbot untouched). The site's prompts are tailored per assistant (AI Integration page "Ask with one link", Search page popover).
- Version v11.26.34 (package 1.1.0), service worker cache `sm-v4`. `docs/` (old review screenshots) removed from the package.

## Round v11.26.35 — follow-up fixes

- **Book page Sources:** only the label is shown, as the link, with a small copy button for the address. The raw URL is printed only in the PDF (Book details).
- **Print TOC headers:** "Original PDF page" and "This PDF page" in normal case (small, with a one-line note under the table) instead of the long upper-case header; each finding's label reads "Original PDF page N".
- **Search with AI prompt:** step 1 is the search link for the question (`/ai/ask/…`), step 2 the full text of the findings as fallback and completeness check: `/ai/fulltext.txt` (new: every finding of every public book, complete, in one file; `?book=<key>` for one book) and, if that file is too long for the assistant, each book's `/book/<key>/full.txt`. The assistant is told to list *all* matching findings from both readings. Ask pages, ai.txt and llms.txt point to the full text too.
- **Ask AI label:** one base colour (site accent); every ~5 s a soft accent → blue → violet glare sweeps through once (no rainbow).
- Version v11.26.35 (package 1.1.1), service worker cache `sm-v5`.
- **Full-text file layout:** `/ai/fulltext.txt` opens with a CONTENTS list (each book, its short name, count and own full-text link), puts short books first and the longest last, and states its exact last line so an assistant can tell when its copy was cut short (then it reads the per-book files). Per-book `full.txt` now carries `BOOK SHORT`.
- **Search page wording:** `/ai/ask` calls its list "ranked matches" and points to the full text for completeness, so it no longer contradicts the prompt. Prompts ask for up to 20 matches on one page (`?limit=20`).
- **Search recall:** a question about the Ahl al-Bayt with another word (e.g. love) also reaches findings about Ali, Fatima, Hasan, Husayn and the Shura 23 verse that contain that word; verbal nouns reach verb forms (ভালোবাসা → ভালোবাসি/ভালোবাসবে); English questions count each bridged word; a longer word that only starts with the query no longer matches (মুসা ≠ মুসাফির, also in phrase matching).
- **UI:** the AI popover stays inside the window on desktop (scrolls inside, re-places when its content grows); search highlights never split a Bengali letter; copy icon and prompt links have larger tap targets; pinned-question bar no longer touches the title; printed finding labels in normal case.

## Round v11.26.36: local backend without Supabase (`backend/`)

- **Approach:** PostgREST (the program Supabase uses for `/rest/v1`) plus a FastAPI gateway on one address that answers the Supabase paths (`/rest/v1`, `/auth/v1`, `/storage/v1`, `/functions/v1`). supabase-js and the site run unchanged; only `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` differ. No Docker, no nginx. PostgREST v12.2.3 is downloaded by `run.py` on first start (checksum-verified).
- **Switch:** `npm run dev` uses Supabase (`.env`/`.env.local`); `npm run dev:local` uses Vite mode `localbackend`, which reads `.env.localbackend.local`, written by `manage.py setup`. The footer shows "Local backend" in that mode.
- **Auth:** uses Supabase's own tables (`auth.users`, `auth.sessions`, `auth.refresh_tokens`), so passwords (bcrypt) and the login-security feature (sessions, remote logout, 3-day limit, `sm_access_token_hook`) work unchanged. JWT claims match Supabase's (role, sub, session_id …). Refresh tokens rotate, with Supabase's 10-second reuse window.
- **Storage:** files on disk (`backend/storage_data/<bucket>/…`). Public buckets read at the same URL shape. Writes need an admin whose session passes `sm_session_ok()`, or the service key. `storage.objects` is kept in step when present.
- **Import:** `manage.py init-db --from-backup` restores `db/full.dump`, switches off Supabase-only event triggers, adds the Supabase compatibility objects, copies the files (checksums) and rewrites stored file links. **Backups now keep privileges** (`backup.sh` dropped `--no-privileges`), so an import gets Supabase's exact grants. An older backup gets Supabase's defaults plus the repository's GRANT/REVOKEs, and the semantic-index writer functions are closed to visitors.
- **`--fresh`:** the repository's SQL lacks parts of the live database (`20260924_search_pagination.sql` is empty: `headings.title_text/search_text`, `categories.visibility`, `site_settings`, `sm_keyword_search`, stats/counter RPCs). `backend/sql/fresh_extras.sql` recreates them, for fresh databases only.
- **Verified:** 29/29 supabase-js checks on a fresh and on an imported database (with and without privileges); a crawl of all public and admin pages had 0 backend errors; screenshots of login security, backup page and search on the local backend.
- Version v11.26.36 (package 1.1.2), service worker cache `sm-v6`.
- **Hardening after an independent clean-room test:**
  - Each database gets its own PostgREST login role (`AUTHENTICATOR_ROLE`). Roles are shared by the whole PostgreSQL server, so a second setup used to break the first.
  - `X-Forwarded-For` is trusted only with `TRUST_PROXY=true`, and IPs are validated (junk caused a 500).
  - `apikey` is required on every API path except public file links, as on Supabase. Only Bearer tokens are passed on, and the key never reaches PostgREST's query string.
  - At most 10 wrong passwords per 5 minutes per address and per email. Unknown emails take the same time as known ones.
  - The session row is created only after every check passed. A reused refresh token (outside the 10-second window) deletes the whole token family.
  - Email change through the API is refused; the owner uses `manage.py set-email`.
  - The DB pool checks connections, so a re-import while running recovers by itself.
  - `--force` keeps old files in `storage_data.old-*`. `check` flags missing site parts (`add-missing`).
