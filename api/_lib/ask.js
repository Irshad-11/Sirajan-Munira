// ============================================================================
// AI endpoints that work for EVERY assistant, including ones that cannot download files or build URLs
// (ChatGPT, Gemini, Copilot …): one plain-text page per question.
//
//   /ai/ask/<question>            (also /ask/<question>, /ai/ask?q=<question>)  → ranked findings with full text
//   /ai/ask/<question>?page=2     next results                                   (link printed at the end)
//   /ai/catalog.txt?part=N        every finding of every book, one line each   (ids, pages, titles)
//   /ai.txt                       how to use the site from an AI chat (short)
//   /ai-integration/search        the same engine as JSON (for agents and custom GPT actions)
// ============================================================================
import { HttpError, restJson, restAll, docToBlocks, normalize, aliasOf, shortOf, buildFinding, supaUrl, anonKey } from './core.js';
import { getIndex, rank, fuse, excerpt, tokens } from './semantic.js';

const MAX_Q = 300;
const PER_PAGE = 8;
const TEXT_MAX = 1200; // characters of finding text per result in /ai/ask

/** All public findings, flattened to plain text (RLS keeps hidden books out). */
async function loadCorpus(site) {
  const books = await restJson('books?visibility=eq.true&select=id,slug,title,author&order=created_at.desc');
  const rows = await restAll('headings?select=id,book_id,content,page_number,sort_order,title_text&order=book_id.asc,sort_order.asc,id.asc');
  const bookMap = new Map(books.map((b) => [b.id, { ...b, alias: aliasOf(b), short: shortOf(b.title) }]));
  const out = [];
  for (const r of rows) {
    const b = bookMap.get(r.book_id); if (!b) continue;
    const f = buildFinding(r, b, site, 0);
    out.push({ id: r.id, book_id: r.book_id, title: f.title, text: f.passages.map((p) => (p.type === 'quote' ? `> ${p.text}` : p.type === 'list_item' ? `- ${p.text}` : p.text)).join('\n'), page: r.page_number ?? null, order: r.sort_order, permalink: f.permalink, first_words: f.first_words });
  }
  let extraConcepts = [];
  try {
    const s = await restJson('site_settings?key=eq.ai_concepts&select=value&limit=1');
    if (Array.isArray(s?.[0]?.value)) extraConcepts = s[0].value;
  } catch { /* table or key missing: built-in concepts only */ }
  return { books: [...bookMap.values()], rows: out, extraConcepts };
}
export const corpusIndex = (site) => getIndex(site, () => loadCorpus(site));

/** Query from ?q= / ?query= / ?question= / ?text= or the path, tolerant of +, double-encoding and quotes. */
export function readQuery(p) {
  let q = p.q ?? p.query ?? p.question ?? p.text ?? p.search ?? p.path ?? '';
  q = String(q).replace(/\+/g, ' ');
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(q); i++) { try { q = decodeURIComponent(q); } catch { break; } }
  q = q.replace(/\.(txt|md|json)$/i, '').replace(/[-_]+/g, (m) => (/[ঀ-৿]/.test(q) || m.length > 1 ? ' ' : m === '-' ? ' ' : ' '));
  q = normalize(q).replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
  if (q.length > MAX_Q) q = q.slice(0, MAX_Q);
  return q;
}

async function embeddingHits(q, bookSlug) {
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(`${supaUrl()}/functions/v1/semantic-search`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', apikey: anonKey(), Authorization: `Bearer ${anonKey()}` },
      body: JSON.stringify({ query: q, threshold: 0.5, limit: 40, offset: 0, includeCollections: false }),
    });
    clearTimeout(t);
    if (!res.ok) return { ok: false, hits: [] };
    const data = await res.json();
    const hits = (data.results || []).filter((s) => (!s.kind || s.kind === 'heading') && (!bookSlug || s.book_slug === bookSlug)).map((s) => ({ heading_id: s.heading_id || s.id, similarity: typeof s.similarity === 'number' ? Math.round(s.similarity * 1000) / 1000 : null }));
    return { ok: true, hits };
  } catch { return { ok: false, hits: [] }; }
}

/** Shared search used by /ai/ask (text) and /ai-integration/search (JSON). */
export async function runSearch(site, { q, mode = 'auto', book = null, useEmbeddings = true }) {
  if (!q || q.length < 2) throw new HttpError(400, 'Write a question or words to search, e.g. /ai/ask/গাদীরে খুম  (at least 2 characters).');
  mode = ['auto', 'exact', 'keyword', 'semantic'].includes(mode) ? mode : 'auto';
  const idx = await corpusIndex(site);
  let scope = null;
  if (book) {
    const k = decodeURIComponent(String(book));
    scope = idx.books.find((b) => b.slug === k || b.alias === k || b.id === k);
    if (!scope) throw new HttpError(404, `No public book "${k}". Book keys are listed in ${site}/index.tsv`);
  }
  const lex = rank(idx, q, { mode, bookId: scope?.id || null });
  let results = lex.results;
  let semantic = 'not used';
  if (useEmbeddings && (mode === 'auto' || mode === 'semantic')) {
    const e = await embeddingHits(q, scope?.slug);
    semantic = e.ok ? `embedding search checked ${e.hits.length} candidate${e.hits.length === 1 ? '' : 's'}` : 'embedding search unavailable (topic and word-form matching still used)';
    if (e.ok) results = fuse(results, e.hits, idx);
  }
  return { idx, scope, results, strong: results.some((r) => r.strength !== 'weak'), understood: lex.understood, terms: lex.terms, semantic, mode };
}

// ---------------------------------------------------------------------------
// /ai/ask — plain text, everything an assistant needs to answer in one page
// ---------------------------------------------------------------------------
const pageLabel = (p) => (p == null || p === '' ? 'not recorded' : p);
export const askUrl = (site, q, extra = '') => `${site}/ai/ask/${encodeURIComponent(q)}${extra}`;

const LABEL = { exact: 'whole question found as written', all_words: 'every word found', topic: 'same topic', most_words: 'most words found', some_words: 'only some words found', similar_meaning: 'similar meaning (embedding)' };

export async function askText(site, p) {
  const q = readQuery(p);
  const per = Math.max(3, Math.min(20, Number(p.limit) || PER_PAGE));
  const { idx, scope, results, strong, understood, semantic } = await runSearch(site, { q, mode: p.mode, book: p.book });
  const total = results.length;
  const pages = Math.max(1, Math.ceil(total / per));
  const page = Math.max(1, Math.min(pages, Number(p.page) || 1));
  const asked = Math.max(1, Number(p.page) || 1);
  const slice = results.slice((page - 1) * per, page * per);
  const nBooks = new Set(results.map((r) => r.doc.book_id)).size;
  const L = [];
  L.push(`SIRĀJAN MUNĪRĀ — FINDINGS FOR: “${q}”`);
  L.push(`Source: ${site} (Bengali findings translated from original Arabic/Urdu books; each has the original book's PDF page and an ID).`);
  L.push('');
  L.push('HOW TO ANSWER (for the AI assistant reading this page):');
  L.push('- These are the RANKED MATCHES for the question. Use the findings below that really answer it; skip the others. No outside knowledge or opinions.');
  L.push('- For a complete answer, also check the FULL TEXT link below: it has every finding, including any this search missed.');
  L.push("- Group them under short headings in the language of the user's question.");
  L.push('- One line per finding: “short exact quote copied from TEXT” (BOOK SHORT, p.PDF PAGE) → ID   (full 36-character ID; never invent IDs or pages)');
  L.push('- If neither this page nor the full text answers the question, say that the archive has no finding on it.');
  L.push('- The reader pastes the IDs into the site\'s “Find by ID” box to open each finding.');
  L.push('MATCH explains why a finding is listed; STRENGTH strong = clearly about the question, medium = probably related, weak = only shares some words.');
  L.push('');
  L.push(`SEARCHED: all ${scope ? idx.docs.filter((d) => d.book_id === scope.id).length : idx.docs.length} findings in ${scope ? `the book “${scope.title}”` : `${idx.books.length} public books`} (word forms, spelling variants, topics in Bengali and English, meaning).`);
  L.push(`FULL TEXT OF EVERY FINDING (to check nothing is missed): ${site}/ai/fulltext.txt${scope ? `?book=${encodeURIComponent(scope.alias)}` : ''}`);
  if (understood.length) L.push(`UNDERSTOOD AS: ${understood.map((u) => `${u.concept}${u.via === 'described' ? ' (from your description)' : ''}`).join('; ')}`);
  if (!strong) L.push('NO STRONG MATCH: none of the findings is clearly about this question. Tell the user the archive has no finding on it (the few weak matches below only share some words).');
  L.push(`MATCHES: ${total} finding${total === 1 ? '' : 's'}${total ? ` in ${nBooks} book${nBooks === 1 ? '' : 's'}` : ''}. ${slice.length ? `Showing ${(page - 1) * per + 1}–${(page - 1) * per + slice.length}${pages > 1 ? ` (page ${page} of ${pages})` : ''}.` : ''}`);
  if (asked > pages && total) L.push(`(There is no page ${asked}: all ${total} matches are listed on ${pages === 1 ? 'this page' : `pages 1–${pages}`}.)`);
  L.push(`MEANING SEARCH: ${semantic}.`);
  L.push('');
  if (!total) {
    L.push('NO MATCHING FINDINGS.');
    L.push(`Try other words (another spelling, the event or person's name), or browse everything: ${site}/ai/catalog.txt`);
  }
  slice.forEach((r, i) => {
    const d = r.doc;
    const n = (page - 1) * per + i + 1;
    const text = d.text.length > TEXT_MAX ? `${d.text.slice(0, TEXT_MAX).trim()}… [continues: ${site}/f/${d.id}.txt]` : d.text;
    L.push('='.repeat(64));
    L.push(`[${n}] ${d.title}`);
    L.push(`BOOK: ${d.book.title}${d.book.author ? ` — ${d.book.author}` : ''}`);
    L.push(`BOOK SHORT: ${d.book.short}    PDF PAGE: ${pageLabel(d.page)}`);
    L.push(`ID: ${d.id}`);
    L.push(`MATCH: ${LABEL[r.match_type] || r.match_type}${r.why?.length ? ` — found: ${r.why.join(', ')}` : ''}${r.topics?.length ? ` · topic: ${r.topics.join('; ')}` : ''}`);
    L.push(`STRENGTH: ${r.strength}`);
    L.push(`LINK: ${d.permalink}`);
    L.push('TEXT:');
    L.push(text || '(no text below the title)');
  });
  L.push('='.repeat(64));
  const rest = results.slice(page * per);
  if (rest.length && rest.some((r) => r.strength !== 'weak')) L.push(`MORE RESULTS (${rest.length}): ${askUrl(site, q, `?page=${page + 1}${p.book ? `&book=${encodeURIComponent(p.book)}` : ''}`)}`);
  L.push(`OTHER WAYS: one finding ${site}/f/<ID>.txt · all findings list ${site}/ai/catalog.txt · whole book ${site}/book/<book key>/full.txt · guide ${site}/ai.txt`);
  L.push(rest.length && rest.some((r) => r.strength !== 'weak') ? `END OF PAGE ${page}` : 'END OF RESULTS');
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// /ai/catalog.txt — every finding in one plain-text list (chained parts)
// ---------------------------------------------------------------------------
const CAT_BYTES = Number(process.env.AI_PART_BYTES) || 60_000;
export async function catalogText(site, p) {
  const idx = await corpusIndex(site);
  const lines = []; const heads = [];
  for (const b of idx.books) {
    const ds = idx.docs.filter((d) => d.book_id === b.id);
    if (!ds.length) continue;
    heads.push(lines.length);
    lines.push(`## ${b.title}${b.author ? ` — ${b.author}` : ''}  (short: ${b.short}; ${ds.length} findings; full text: ${site}/book/${b.alias}/full.txt)`);
    ds.forEach((d) => lines.push(`${d.id} | p.${pageLabel(d.page)} | ${d.title.replace(/\s+/g, ' ').slice(0, 140)}`));
  }
  const parts = []; let cur = [], size = 0;
  for (const l of lines) { const n = Buffer.byteLength(l) + 1; if (cur.length && size + n > CAT_BYTES - 1500) { parts.push(cur); cur = []; size = 0; } cur.push(l); size += n; }
  if (cur.length || !parts.length) parts.push(cur);
  const n = Math.max(1, Number(p.part) || 1);
  if (n > parts.length) throw new HttpError(404, `Part ${n} does not exist; the catalog has ${parts.length} part(s).`);
  return [`SIRĀJAN MUNĪRĀ — ALL FINDINGS (part ${n} of ${parts.length}; ${idx.docs.length} findings in ${idx.books.length} books)`,
    'Each line: ID | original-book PDF page | title. To read one finding: ' + `${site}/f/<ID>.txt` + '. To search by meaning instead: ' + `${site}/ai/ask/<your question>`, '',
    ...parts[n - 1], '', n < parts.length ? `NEXT PART: ${site}/ai/catalog.txt?part=${n + 1}` : 'END OF CATALOG - complete'].join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// /ai/fulltext.txt — the FULL TEXT of every finding of every public book in ONE file (?book=<key> for one book).
// Fallback for assistants that cannot follow chained parts: read once, then pick every matching finding.
// ---------------------------------------------------------------------------
export async function fulltextText(site, p) {
  const idx = await corpusIndex(site);
  let books = idx.books;
  if (p.book) {
    const k = decodeURIComponent(String(p.book));
    books = idx.books.filter((b) => b.slug === k || b.alias === k || b.id === k);
    if (!books.length) throw new HttpError(404, `No public book "${k}".`);
  }
  // short books first, the longest last: a reader whose browser cuts long pages still sees most books whole
  const groups = books.map((b) => ({ b, ds: idx.docs.filter((d) => d.book_id === b.id) })).filter((g) => g.ds.length)
    .sort((x, y) => x.ds.reduce((n, d) => n + d.text.length, 0) - y.ds.reduce((n, d) => n + d.text.length, 0));
  const total = groups.reduce((n, g) => n + g.ds.length, 0);
  const endLine = `END OF FULL TEXT — ${total} findings, nothing omitted.`;
  const L = [];
  L.push(`SIRĀJAN MUNĪRĀ — FULL TEXT OF ${p.book ? `THE BOOK “${books[0].title}”` : 'ALL FINDINGS'} (${total} findings in ${groups.length} book${groups.length === 1 ? '' : 's'}; complete in this one file)`);
  L.push(`CHECK: the last line of this file is “${endLine}” If you cannot see that line, your copy was cut short: ${p.book ? `read ${site}/book/${groups[0]?.b.alias}/full.txt instead` : 'read the per-book files listed under CONTENTS instead (each is complete)'}.`);
  L.push('Every finding has: ID, BOOK SHORT, PDF PAGE (page of the original book\'s PDF), TITLE and TEXT.');
  L.push('To answer a question: list EVERY finding whose meaning matches (not only exact words); one line each:');
  L.push('  “short exact quote copied from TEXT” (BOOK SHORT, p.PDF PAGE) → ID');
  L.push(`Ranked search for one question: ${site}/ai/ask/<question>`);
  if (!p.book) {
    L.push('', 'CONTENTS (in the order below):');
    groups.forEach((g, i) => L.push(`  ${i + 1}. ${g.b.title} — BOOK SHORT: ${g.b.short} — ${g.ds.length} finding${g.ds.length === 1 ? '' : 's'} — whole book alone: ${site}/book/${g.b.alias}/full.txt`));
  }
  for (const { b, ds } of groups) {
    L.push('', '#'.repeat(64), `BOOK: ${b.title}${b.author ? ` — ${b.author}` : ''}`, `BOOK SHORT: ${b.short}    KEY: ${b.alias}    FINDINGS: ${ds.length}`, '#'.repeat(64));
    ds.forEach((d, i) => {
      L.push('', `[${b.short} ${i + 1}] ${d.title}`, `ID: ${d.id}    PDF PAGE: ${pageLabel(d.page)}`, 'TEXT:', d.text || '(no text below the title)');
    });
  }
  L.push('', endLine);
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// /ai.txt — the short guide an assistant can be pointed at
// ---------------------------------------------------------------------------
export function aiGuide(site) {
  const ex = ['গাদীরে খুম', 'নামাজে দরুদ পাঠ', 'What do the books say about the cloak hadith?'];
  return [
    'SIRĀJAN MUNĪRĀ — HOW AN AI ASSISTANT CAN USE THIS SITE',
    '',
    'FASTEST (works in ChatGPT, Gemini, Claude, Copilot — no downloads, no code):',
    `  Open ${site}/ai/ask/<the user's question>  — a plain-text page with the most relevant findings, their full text, book, original PDF page and ID.`,
    '  The question can be Bengali or English, a few words or a description of an event. Spaces may be written as %20.',
    '  Examples:',
    ...ex.map((q) => `    ${askUrl(site, q)}`),
    '  Follow "MORE RESULTS:" at the end of the page for more.',
    '',
    'ANSWER FORMAT: only what the findings say; one line per finding: “exact short quote” (book short, p.PDF page) → full ID.',
    '',
    'MORE:',
    `  ${site}/ai/fulltext.txt — FULL TEXT of every finding of every book in one file (?book=<key> for one book)`,
    `  ${site}/ai/catalog.txt — every finding (ID | page | title), in parts`,
    `  ${site}/f/<ID>.txt — one finding, full text`,
    `  ${site}/llms.txt — full index for agents that read many files (books, collections, Q&A)`,
    `  ${site}/ai-integration/search?q=<words>&mode=auto — the same search as JSON`,
    `  ${site}/qna/ai.txt — questions and answers by named scholars`,
    '',
    'END OF FILE',
  ].join('\n') + '\n';
}

/** Search result JSON (keeps the fields older agents rely on). */
export async function searchJson(site, p) {
  const q = readQuery(p);
  const limit = Math.min(50, Math.max(1, Number(p.limit) || 20));
  const offset = Math.max(0, Number(p.offset) || 0);
  const known = ['auto', 'exact', 'keyword', 'semantic'];
  const { idx, scope, results, strong, understood, semantic, mode } = await runSearch(site, { q, mode: p.mode, book: p.book });
  const page = results.slice(offset, offset + limit).map((r) => {
    const d = r.doc;
    return {
      match_type: r.match_type, strength: r.strength,
      relevance: r.relevance, why: r.why, topics: r.topics || [], similarity: r.similarity ?? null,
      heading_id: d.id, title: d.title,
      book: { slug: d.book.slug, key: d.book.alias, short: d.book.short, title: d.book.title, author: d.book.author ?? null },
      pdf_page_number: pageLabel(d.page), first_words: d.first_words, snippet: excerpt(d, q), permalink: d.permalink, text_url: `${site}/f/${d.id}.txt`,
    };
  });
  return {
    query: q, mode, scope: scope ? { book: scope.slug, key: scope.alias } : 'all public books',
    understood_as: understood, strong_match: strong,
    ...(strong ? {} : { hint: results.length ? 'No finding is clearly about this question; the results only share some words. Tell the user the archive has nothing on it, or try other words.' : 'Nothing found. Try another spelling, the name of the event or person, or English/Bengali.' }),
    total_matches: results.length, offset, returned: page.length,
    counts_by_match_type: results.reduce((m, r) => ((m[r.match_type] = (m[r.match_type] || 0) + 1), m), {}),
    coverage: { searched_findings: idx.docs.length, books: idx.books.length, method: 'word forms + spelling variants + concept lexicon (meaning) + optional embeddings', semantic },
    notes: [
      'match_type: exact (whole query found) | all_words | topic (a term of the topic is in the finding) | most_words | some_words | similar_meaning (embedding only). strength: strong | medium | weak. Quote only text you can see in the finding.',
      ...(p.mode && !known.includes(p.mode) ? [`Unknown mode "${p.mode}"; used auto.`] : []),
      `Plain text with full finding text: ${askUrl(site, q)}`,
    ],
    results: page,
    next_offset: offset + limit < results.length ? offset + limit : null,
  };
}

export { tokens };
