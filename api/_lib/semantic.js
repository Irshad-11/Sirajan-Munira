// ============================================================================
// Meaning-aware retrieval over every public finding (no embedding service needed).
//   - Bengali normalisation + light stemming (নবীর → নবী, কারবালায় → কারবালা, হুসাইনের → হুসাইন)
//   - spelling-variant folding (ী/ি, ূ/ু, ণ/ন, ষ/শ, য়/য …) and fuzzy matching by letter trigrams
//   - a concept lexicon (concepts.js + admin additions) that maps English words, transliterations and
//     descriptions of an event ("on the way back from the farewell hajj he stopped everyone…") to the topic
//   - BM25 ranking with title boost and exact-phrase bonus
//   - optional fusion with the embedding search (supabase/functions/semantic-search) when it answers
// The corpus is loaded once per warm serverless instance and refreshed every few minutes.
// ============================================================================
import { bnNormalize, bnFuzzy } from './bn.js';
import { CONCEPTS } from './concepts.js';

const TTL_MS = Number(process.env.AI_CORPUS_TTL_MS) || 5 * 60 * 1000;

// ---------------------------------------------------------------------------
// Text → tokens
// ---------------------------------------------------------------------------
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const cp = (s) => [...s].length;
/** Extra folding on top of bnFuzzy: য়→য, ড়→র, ঢ়→র, ৎ→ত, no chandrabindu/hasanta, Latin diacritics removed. */
export function fold(s) {
  return bnFuzzy(s)
    .normalize('NFD')                                  // য় → য + nukta, ā → a + macron …
    .replace(/[়ঁ্‌‍]/g, '') // nukta, chandrabindu, hasanta, ZWNJ, ZWJ
    .replace(/ৎ/g, 'ত')                     // ৎ → ত
    .replace(/[̀-ͯ]/g, '')                   // Latin diacritics
    .normalize('NFC')
    .replace(/[’'`]/g, '');
}
const BN_SUFFIXES = ['গুলোতে', 'গুলোকে', 'গুলোর', 'গুলিতে', 'গুলির', 'গুলো', 'গুলি', 'দেরকে', 'দেরও', 'দের', 'য়েরা', 'য়ের', 'েরা', 'ের', 'য়েও', 'য়ে', 'তেও', 'কেও', 'েই', 'কে', 'তে', 'টির', 'টার', 'টিকে', 'টাকে', 'টি', 'টা', 'রাই', 'রা', 'য়', 'র', 'ে', 'ও', 'ই']
  .map((x) => fold(x)).filter(Boolean).sort((a, b) => b.length - a.length);
const EN_SUFFIXES = ['ations', 'ation', 'ings', 'ing', 'edly', 'ed', 'ies', 'es', 's'];
export function stem(tok) {
  if (/^[a-z0-9]+$/.test(tok)) {
    if (tok.length <= 3) return tok;
    for (const s of EN_SUFFIXES) if (tok.endsWith(s) && tok.length - s.length >= 3) return s === 'ies' ? tok.slice(0, -3) + 'y' : tok.slice(0, -s.length);
    return tok;
  }
  for (const s of BN_SUFFIXES) if (tok.endsWith(s) && cp(tok) - cp(s) >= 3) return tok.slice(0, -s.length); // keep ≥ 3 letters (দুটি stays দুটি)
  return tok;
}
const STOP = new Set(['ও', 'এবং', 'কি', 'কী', 'কে', 'এই', 'সেই', 'যে', 'যা', 'যার', 'একটি', 'একটা', 'করে', 'করা', 'হয়', 'হয়', 'আছে', 'নিয়ে', 'নিয়ে', 'সম্পর্কে', 'বিষয়ে', 'বিষয়ে', 'বিষয়', 'বিষয়', 'কোন', 'কোনো', 'বলে', 'বলেছেন', 'দিয়ে', 'দিয়ে', 'থেকে', 'জন্য', 'মধ্যে', 'বই', 'বইয়ে', 'বইয়ে', 'বইগুলোতে', 'বইগুলো', 'বইতে', 'আমি', 'আমার', 'তার', 'তাঁর', 'তিনি', 'এক', 'একজন', 'কিছু', 'সব', 'সবাই', 'হলে', 'হলো', 'হল', 'না', 'নয়', 'নয়', 'বা', 'তো', 'যখন', 'তখন', 'পর', 'পরে', 'আগে', 'তাদের', 'তাঁদের', 'কোথায়', 'কোথায়', 'কেন', 'কিভাবে', 'কীভাবে', 'বলুন', 'জানতে', 'চাই', 'নেই', 'দেখান', 'খুঁজুন', 'খুঁজে', 'দাও', 'দিন', 'আছে', 'কী কী', 'লেখা', 'উল্লেখ', 'বলা', 'হয়েছে', 'হয়েছে', 'করেছেন', 'বলেছিলেন', 'বললেন', 'কারা', 'কাকে', 'কাদের', 'দেয়া', 'দেয়া', 'দেওয়া', 'যায়', 'যায়', 'যাবে', 'রাখলে', 'পড়ার', 'নিয়ম', 'আছেন', 'ছিলেন', 'কোথায়',
  'about', 'what', 'the', 'a', 'an', 'of', 'in', 'on', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'say', 'says', 'said', 'books', 'book', 'tell', 'me', 'find', 'show', 'and', 'or', 'to', 'for', 'with', 'by', 'from', 'who', 'which', 'how', 'why', 'when', 'where', 'there', 'any', 'some', 'all', 'please', 'give', 'list', 'findings', 'finding', 'related', 'regarding', 'concerning', 'that', 'this', 'it', 'its', 'be', 'has', 'have', 'had', 'they', 'them', 'he', 'she', 'his', 'her'].map(fold));

export function tokens(text, { keepStop = false } = {}) {
  const out = [];
  for (const w of (fold(text).match(WORD) || [])) {
    if (!keepStop && STOP.has(w)) continue;
    if (/^\d+$/.test(w) && w.length < 2) continue;
    const st = stem(w);
    if (!keepStop && STOP.has(st)) continue;
    if (cp(st) < 2) continue;
    out.push(st);
  }
  return out;
}
const trigrams = (t) => { const s = `_${t}_`; const a = [...s]; const g = new Set(); for (let i = 0; i + 3 <= a.length; i++) g.add(a.slice(i, i + 3).join('')); return g; };
const jaccard = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };

// ---------------------------------------------------------------------------
// Concepts (built-in + admin-defined in site_settings "ai_concepts")
// ---------------------------------------------------------------------------
function prepConcepts(list) {
  return list.filter((c) => c && Array.isArray(c.terms)).map((c) => ({
    id: String(c.id || c.label || c.terms[0]), label: String(c.label || c.terms[0]), related: Array.isArray(c.related) ? c.related : [],
    terms: c.terms.map((t) => ({ raw: t, f: fold(t), toks: tokens(t, { keepStop: true }) })).filter((t) => t.toks.length),
    cues: (c.cues || []).map((t) => ({ raw: t, f: fold(t), toks: tokens(t, { keepStop: true }) })).filter((t) => t.toks.length),
  }));
}
const BUILTIN = prepConcepts(CONCEPTS);
const ONE_LETTER = ['র', 'ে', 'ও', 'ই', 'য'].map((x) => fold(x)).filter(Boolean);
const GENERAL = new Set(['prophet', 'sahaba', 'hadith', 'quran', 'iman', 'jannah', 'afzal', 'hajj']);
const PERSONS = new Set(['ali', 'fatima', 'hasan', 'husayn', 'hasanayn', 'ahlulbayt']);

/** Which concepts a query is about, and the extra weighted terms that brings in. */
export function expandQuery(q, concepts = BUILTIN) {
  const fq = ` ${fold(q).replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')} `;
  const qt = new Set(tokens(q, { keepStop: true }));
  const has = (t) => (t.toks.length > 1 ? fq.includes(` ${t.f} `) || t.toks.every((x) => qt.has(x)) : qt.has(t.toks[0]) || [...qt].some((x) => cp(t.toks[0]) >= 4 && x.startsWith(t.toks[0])));
  const hits = [];
  for (const c of concepts) {
    const named = c.terms.filter(has);
    const cued = c.cues.filter(has);
    if (named.length || cued.length >= 2) hits.push({ c, named, cued, strength: named.length ? 1 : Math.min(0.85, 0.35 + cued.length * 0.15) });
  }
  for (const h of [...hits]) for (const id of h.c.related) {
    const c = concepts.find((x) => x.id === id);
    if (c && !hits.some((x) => x.c === c)) hits.push({ c, named: [], cued: [], strength: h.strength * 0.5, related: true });
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Corpus + index
// ---------------------------------------------------------------------------
let cache = null;
export function clearCorpusCache() { cache = null; }

/**
 * @param loader async () => ({ books: [{id, slug, title, author, alias}], rows: [{id, book_id, title, text, passages, page, order}], extraConcepts: [] })
 */
export async function getIndex(site, loader) {
  if (cache && cache.site === site && Date.now() - cache.at < TTL_MS) return cache.idx;
  if (cache?.pending) return cache.pending;
  const pending = (async () => {
    const data = await loader();
    const idx = buildIndex(data);
    cache = { site, at: Date.now(), idx };
    return idx;
  })();
  cache = { ...(cache || {}), pending };
  try { return await pending; } finally { if (cache?.pending === pending) delete cache.pending; }
}

export function buildIndex({ books, rows, extraConcepts = [] }) {
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const docs = [];
  const post = new Map(); // term → Map(docIndex → weighted tf)
  const surface = new Map(); // term → a real word from the text (shown in "why")
  const learn = (text) => { for (const w of (bnNormalize(text).match(WORD) || [])) { const st = stem(fold(w)); const o = surface.get(st); if (!o || cp(w) < cp(o)) surface.set(st, w); } }; // shortest real form: আলী, not আলীও
  for (const r of rows) {
    if (!bookMap.has(r.book_id)) continue;
    const titleToks = tokens(r.title);
    const bodyToks = tokens(r.text);
    const d = { ...r, book: bookMap.get(r.book_id), ftext: ` ${fold(`${r.title} ${r.text}`).replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')} `, len: titleToks.length * 2 + bodyToks.length };
    const i = docs.push(d) - 1;
    const add = (t, w) => { let m = post.get(t); if (!m) post.set(t, (m = new Map())); m.set(i, (m.get(i) || 0) + w); };
    titleToks.forEach((t) => add(t, 2.5));
    bodyToks.forEach((t) => add(t, 1));
    learn(r.title); learn(r.text);
  }
  const vocab = [...post.keys()];
  const tri = new Map();
  vocab.forEach((t) => { if (cp(t) >= 3) trigrams(t).forEach((g) => { let s = tri.get(g); if (!s) tri.set(g, (s = [])); s.push(t); }); });
  const avg = docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1);
  return { docs, post, vocab, tri, avg, books, surface, concepts: [...BUILTIN, ...prepConcepts(extraConcepts)], builtAt: new Date().toISOString() };
}

/** Index terms that match a query term: itself, longer forms that start with it, and close spellings. */
function matchTerms(idx, t) {
  const out = new Map();
  if (idx.post.has(t)) out.set(t, 1);
  // one-letter endings (র, ে, ও, ই, য) are ambiguous: চাদর→"চাদ" but চাদরের→"চাদর". Accept either side.
  if (cp(t) >= 3 && !/^[a-z0-9]+$/.test(t)) {
    for (const e of ONE_LETTER) { const v = t + e; if (idx.post.has(v) && !out.has(v)) out.set(v, 0.95); }
    for (const e of ONE_LETTER) if (t.endsWith(e) && cp(t) >= 4) { const v = t.slice(0, -e.length); if (idx.post.has(v) && !out.has(v)) out.set(v, 0.95); }
  }
  // a longer word that only starts with the query (remainder begins with a consonant) is another word: মুসা ≠ মুসাফি(র)
  if (cp(t) >= 4) for (const v of idx.vocab) if (v !== t && v.startsWith(t) && cp(v) - cp(t) <= 2 && !/^[\u0995-\u09B9\u09DC-\u09DF]/.test(v.slice(t.length))) out.set(v, Math.max(out.get(v) || 0, 0.8)); // মুসা ≠ মুসাফির, গ্রহ ≠ গ্রহণ
  // verbal nouns ending in -া reach the verb forms: ভালোবাসা → ভালোবাসি / ভালোবাসো / ভালোবাসবে
  if (cp(t) >= 6 && t.endsWith('া')) { const r = t.slice(0, -1); for (const v of idx.vocab) if (v !== t && v.startsWith(r) && cp(v) - cp(r) <= 2 && !out.has(v)) out.set(v, 0.85); }
  if (cp(t) >= 5 && out.size < 3) {
    const g = trigrams(t); const seen = new Map();
    g.forEach((x) => (idx.tri.get(x) || []).forEach((v) => seen.set(v, (seen.get(v) || 0) + 1)));
    const first = [...t][0];
    for (const [v, n] of seen) {
      if (n < 2 || out.has(v) || Math.abs(cp(v) - cp(t)) > 3 || [...v][0] !== first) continue; // same first letter: আশুরা ≠ শুরা
      const sim = jaccard(g, trigrams(v));
      if (sim >= 0.5) out.set(v, Math.max(out.get(v) || 0, 0.55 * sim + 0.2));
    }
  }
  return out;
}

/**
 * Ranked search. Returns { results: [{doc, score, relevance, strength, match_type, why[]}], strong, understood, terms }
 * mode: auto | exact | keyword | semantic (= meaning only)
 * strength: strong (whole phrase, every word, or a topic term found in the finding), medium, weak (only some common words).
 */
export function rank(idx, q, { mode = 'auto', bookId = null } = {}) {
  const N = idx.docs.length || 1;
  const k1 = 1.2, b = 0.75;
  const fq = fold(q).replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
  const qTok = [...new Set(tokens(q))];
  const concepts = mode === 'exact' ? [] : expandQuery(q, idx.concepts);
  // what kind of evidence a concept hit is: a specific topic/event, a person (strong only if no event was asked),
  // or general vocabulary / an English→Bengali word bridge (counts like a matched word, never as a topic)
  const kind = (c) => (GENERAL.has(c.id) || c.id.startsWith('w-') ? 'word' : PERSONS.has(c.id) ? 'person' : 'topic');
  const eventAsked = concepts.some((h) => !h.related && kind(h.c) === 'topic');
  // the question's own words that are not part of a named topic (e.g. "love" in "love for the Ahl al-Bayt"):
  // a finding reached only through a RELATED person (Ali, Fatima, …) counts as on-topic only if it also has one of them
  const fixedToks = new Set(concepts.filter((h) => !h.related && !h.c.id.startsWith('w-')).flatMap((h) => h.named.flatMap((t) => t.toks)));
  const qualifiers = new Set(qTok.filter((t) => !fixedToks.has(t)));
  const inScope = (d) => !bookId || d.book_id === bookId;
  const state = new Map(); // di → { score, words:Set(query word), found:Set(surface), topic:Set(concept label), topicTitle }
  const st = (di) => { let o = state.get(di); if (!o) state.set(di, (o = { score: 0, words: new Set(), found: new Set(), topic: new Set(), topicTitle: false, phrase: false })); return o; };
  const bm = (tf, d) => (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.len) / idx.avg));
  const idfOf = (n) => Math.log(1 + (N - n + 0.5) / (n + 0.5));
  // 1. the reader's own words (very common words count less)
  for (const t of qTok) {
    for (const [v, sim] of matchTerms(idx, t)) {
      const p = idx.post.get(v); if (!p) continue;
      const common = p.size / N > 0.3 ? 0.35 : 1;
      const idf = idfOf(p.size);
      for (const [di, tf] of p) {
        const d = idx.docs[di]; if (!inScope(d)) continue;
        const o = st(di); o.score += common * sim * idf * bm(tf, d); o.words.add(t); o.found.add(idx.surface.get(v) || v);
      }
    }
  }
  // 2. topic terms of the concepts the question is about — credited only when the finding really contains them
  if (mode !== 'keyword') for (const h of concepts) {
    const w = 0.9 * h.strength;
    // a word bridge only stands in for a question word when the question used a non-Bengali (English) word for it
    const bridges = h.named.some((t) => /^[a-z0-9 ]+$/.test(t.f));
    const qBridge = bridges && h.named.some((t) => t.toks.some((x) => qualifiers.has(x))); // e.g. English "love" → ভালোবাসা
    for (const t of h.c.terms) {
      if (t.toks.length === 1) for (const [v, sim] of matchTerms(idx, t.toks[0])) {
        if (sim < 0.9) continue;
        const p = idx.post.get(v); if (!p) continue;
        const idf = idfOf(p.size);
        for (const [di, tf] of p) {
          const d = idx.docs[di]; if (!inScope(d)) continue;
          const o = st(di); const k = kind(h.c);
          o.score += (k === 'word' ? 0.6 : 1) * w * idf * bm(tf, d); o.found.add(idx.surface.get(v) || t.raw);
          if (k === 'word') { if (bridges) { o.bridge = (o.bridge || 0) + 1; h.named.forEach((t) => t.toks.forEach((x) => qTok.includes(x) && (o.bw ||= new Set()).add(x))); } if (qBridge) o.qBridge = true; continue; }
          if (h.related && k === 'person') { (o.rel ||= new Set()).add(h.c.label); continue; }
          o.topic.add(h.c.label);
          if ((k === 'topic' || !eventAsked) && tokens(d.title).includes(v)) o.topicTitle = true;
        }
      }
      else {
        for (let di = 0; di < idx.docs.length; di++) {
          const d = idx.docs[di]; if (!inScope(d) || !d.ftext.includes(` ${t.f}`)) continue;
          const o = st(di); const k = kind(h.c); o.score += (k === 'word' ? 1.5 : 3) * w; o.found.add(t.raw);
          if (k === 'word') { if (bridges) { o.bridge = (o.bridge || 0) + 1; h.named.forEach((t) => t.toks.forEach((x) => qTok.includes(x) && (o.bw ||= new Set()).add(x))); } if (qBridge) o.qBridge = true; continue; }
          if (h.related && k === 'person') { (o.rel ||= new Set()).add(h.c.label); continue; }
          o.topic.add(h.c.label);
          if ((k === 'topic' || !eventAsked) && ` ${fold(d.title)}`.includes(` ${t.f}`)) o.topicTitle = true;
        }
      }
    }
  }
  // 3. the whole question as a phrase
  if (fq.length >= 3) for (let di = 0; di < idx.docs.length; di++) {
    const d = idx.docs[di]; if (!inScope(d)) continue;
    const at = d.ftext.indexOf(` ${fq}`); if (at < 0) continue;
    // a word ending may follow (মুসার), but not a longer word (মুসা ≠ মুসাফির)
    const tail = d.ftext.slice(at + fq.length + 1).split(' ')[0];
    if (cp(tail) > 2 && !d.ftext.includes(` ${fq} `)) continue;
    { const o = st(di); o.score += d.ftext.includes(` ${fq} `) ? 6 : 4; o.phrase = true; }
  }
  const main = qTok.length;
  for (const [di, o] of [...state.entries()]) {
    if (!o.rel) continue;
    if (o.qBridge || [...o.words].some((w) => qualifiers.has(w))) o.rel.forEach((l) => o.topic.add(l));
    else if (!o.topic.size && !o.words.size && !o.phrase && !o.bridge) state.delete(di);
  }
  let res = [...state.entries()].map(([di, o]) => {
    if (o.topicTitle) o.score *= 1.6; // the finding is ABOUT the topic, not just mentioning it
    const cover = main ? Math.min(1, new Set([...o.words, ...(o.bw || [])]).size / main || (o.bridge ? 1 / main : 0)) : 0;
    const match_type = o.phrase ? 'exact' : main && cover >= 1 ? 'all_words' : o.topic.size ? 'topic' : cover >= 0.6 ? 'most_words' : 'some_words';
    const strength = o.phrase || (main && cover >= 1) || o.topicTitle ? 'strong' : o.topic.size || cover >= 0.6 ? 'medium' : 'weak';
    return { doc: idx.docs[di], score: o.score, match_type, strength, why: [...o.found].slice(0, 8), topics: [...o.topic] };
  });
  if (mode === 'exact') res = res.filter((r) => r.match_type === 'exact');
  if (mode === 'keyword') res = res.filter((r) => r.match_type === 'exact' || r.match_type === 'all_words');
  const order = { strong: 0, medium: 1, weak: 2 };
  res.sort((a, z) => order[a.strength] - order[z.strength] || z.score - a.score);
  const strong = res.some((r) => r.strength !== 'weak');
  const top = Math.max(0, ...res.map((r) => r.score));
  // weak results only when nothing better exists, and then at most 3; drop the long tail
  res = res.filter((r) => (r.strength === 'weak' ? !strong || r.score >= top * 0.3 : true)).filter((r, i) => i < 3 || r.score >= top * 0.15);
  if (!strong) res = res.slice(0, 3);
  res.forEach((r) => { r.relevance = top ? Math.round((r.score / top) * 100) / 100 : 0; });
  const seen = new Set();
  const understood = concepts.filter((h) => !h.related && !seen.has(h.c.label) && seen.add(h.c.label)).map((h) => ({ concept: h.c.label, via: h.named.length ? 'named' : 'described', words: [...new Set([...h.named, ...h.cued].map((t) => t.raw))].slice(0, 6) }));
  return { results: res, strong, understood, terms: qTok };
}

/** Blend embedding hits ({heading_id, similarity 0..1}) into the ranking. Word/topic matches keep the lead; a good
 *  similarity lifts a result; embedding-only hits need similarity ≥ 0.7 and join after the strong results (max 5). */
export function fuse(lexical, semanticHits, idx, minSim = 0.6) {
  const good = (semanticHits || []).filter((h) => typeof h.similarity === 'number' && h.similarity >= minSim);
  if (!good.length) return lexical;
  const byId = new Map(lexical.map((r) => [r.doc.id, r]));
  const extra = [];
  for (const h of good) {
    const r = byId.get(h.heading_id);
    if (r) { r.similarity = h.similarity; if (h.similarity >= 0.72 && r.strength === 'weak') r.strength = 'medium'; continue; }
    if (h.similarity < 0.7 || extra.length >= 5) continue;
    const d = idx.docs.find((x) => x.id === h.heading_id);
    if (d) extra.push({ doc: d, score: 0, relevance: null, match_type: 'similar_meaning', strength: h.similarity >= 0.8 ? 'medium' : 'weak', why: ['similar meaning (embedding search)'], topics: [], similarity: h.similarity });
  }
  const strongLex = lexical.filter((r) => r.strength !== 'weak');
  const rest = lexical.filter((r) => r.strength === 'weak');
  return [...strongLex, ...extra.filter((x) => x.strength === 'medium'), ...rest, ...extra.filter((x) => x.strength === 'weak' && !strongLex.length)];
}

/** A readable excerpt around the best matching words. */
export function excerpt(d, q, max = 280) {
  const text = d.text || '';
  if (text.length <= max) return text;
  const words = tokens(q).filter((t) => cp(t) >= 3);
  const lower = fold(text);
  let at = -1;
  for (const w of words) { const i = lower.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const start = at < 0 ? 0 : Math.max(0, at - 80);
  return (start ? '…' : '') + text.slice(start, start + max).trim() + (start + max < text.length ? '…' : '');
}

export { bnNormalize };
