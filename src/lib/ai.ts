// ---------------------------------------------------------------------------
// AI integration helpers: URLs + copy-paste prompts.
// Prompts are intentionally SHORT: they point the AI at plain-text endpoints
// (llms.txt, SKILL.md) and let it read the rules itself, so they never go stale.
// ---------------------------------------------------------------------------

export const siteOrigin = () =>
  typeof window !== 'undefined' ? window.location.origin : 'https://sirajan-munira.vercel.app';

export const aiUrls = (origin = siteOrigin()) => ({
  llms: `${origin}/llms.txt`,
  skill: `${origin}/ai-integration/SKILL.md`,
  search: `${origin}/ai-integration/SEARCH.md`,
  citation: `${origin}/ai-integration/CITATION.md`,
  guide: `${origin}/ai-integration`,
  index: `${origin}/index.tsv`,
  readers: `${origin}/#guide`,
  openapi: `${origin}/openapi.json`,
  searchApi: `${origin}/ai-integration/search`,
  verifyApi: `${origin}/ai-integration/verify`,
});

const safeKey = (slug: string) => (/^[\x21-\x7e]+$/.test(slug) && !/[?#%]/.test(slug) ? slug : encodeURIComponent(slug));

export const bookAiUrls = (slug: string, origin = siteOrigin()) => {
  const base = `${origin}/book/${safeKey(slug)}`;
  return {
    page: base, txt: `${base}.txt`, json: `${base}.json`, index: `${base}/index.tsv`, keywords: `${base}/keywords.tsv`,
    dlTxt: `${base}/download?format=txt`, dlJson: `${base}/download?format=json`,
  };
};

/** One plain-text page per question: the server finds the findings by meaning (works for ChatGPT/Gemini, no downloads). */
export const askUrl = (q: string, origin = siteOrigin(), opts: { book?: string | null; page?: number } = {}) => {
  const qs = [opts.page && opts.page > 1 ? `page=${opts.page}` : '', opts.book ? `book=${encodeURIComponent(opts.book)}` : ''].filter(Boolean).join('&');
  return `${origin}/ai/ask/${encodeURIComponent(q.trim().replace(/\s+/g, ' '))}${qs ? `?${qs}` : ''}`;
};

export type AiTarget = 'chatgpt' | 'gemini' | 'claude' | 'other';
export const AI_TARGETS: { id: AiTarget; name: string; hint: string }[] = [
  { id: 'chatgpt', name: 'ChatGPT', hint: 'Opens the link in your prompt (turn on Search if it asks).' },
  { id: 'gemini', name: 'Gemini', hint: 'Reads links written in the prompt.' },
  { id: 'claude', name: 'Claude', hint: 'Fetches the link; can read more files if needed.' },
  { id: 'other', name: 'Other / agent', hint: 'Agents that can run code or read many files.' },
];

/**
 * Prompt for one question, tailored to the assistant. ChatGPT and Gemini cannot build URLs or download files, so the
 * question is already inside the link; the page they open is plain text with the findings' full text, pages and IDs.
 */
export function askPrompt(opts: { q: string; target: AiTarget; origin?: string; bookSlug?: string | null; bookTitle?: string | null }) {
  const origin = opts.origin || siteOrigin();
  const q = opts.q.trim();
  if (!q) return `Type your question first — the link in this prompt is built from it.`;
  const p1 = askUrl(q, origin, { book: opts.bookSlug });
  const p2 = askUrl(q, origin, { book: opts.bookSlug, page: 2 });
  const scope = opts.bookSlug ? ` (only the book “${opts.bookTitle || opts.bookSlug}”)` : '';
  const rules = `How to answer:
- Use ONLY the findings on that page${scope}; no outside knowledge.
- Group them under short headings. For each finding: “exact short quote” (book short name, p.PDF page) → full ID.
- Copy quotes and IDs exactly; if nothing on the page answers my question, say so.
- Answer in the language of my question.`;
  if (opts.target === 'gemini') {
    return `Read these two plain-text pages from the Sirājan Munīrā archive (Bengali findings from original Arabic/Urdu books). They already contain the findings that match my question, with full text, book, original PDF page and ID:
1. ${p1}
2. ${p2}

${rules}

My question: ${q}`;
  }
  if (opts.target === 'other') {
    return `${searchPrompt({ query: q, bookSlug: opts.bookSlug, bookTitle: opts.bookTitle, origin })}

Fastest start: ${p1}`;
  }
  return `Open this link and read the whole page (plain text made for AI assistants; it lists the findings from the Sirājan Munīrā archive that match my question, with full text, book, original PDF page and ID):
${p1}
If the page ends with "MORE RESULTS:", open that link too.${opts.target === 'claude' ? `
If you need more context, ${origin}/llms.txt explains every other file.` : ''}

${rules}

My question: ${q}`;
}

export const collectionAiUrls = (id: string, origin = siteOrigin()) => ({
  page: `${origin}/collections/${id}`, txt: `${origin}/collections/${id}.txt`, json: `${origin}/collections/${id}.json`,
});

export const QUESTION_PLACEHOLDER = '[WRITE YOUR QUESTION HERE]';

const RULES = `Rules (full version: ANSWER FORMAT at the top of llms.txt):
- Cite every finding with its full permalink, book, PDF page ("not recorded" if missing) and first words.
- Say how many findings you actually read out of the total; if a file could not be opened or was cut off, say so — never guess or claim a complete search you did not do.
- Keep exact quotes separate from your own summary. Answer in the language of my question (Bengali by default).`;

const ASK = (q?: string) => `MY QUESTION:
${q?.trim() || QUESTION_PLACEHOLDER}
${q?.trim() ? '' : '(If the line above still shows the placeholder, reply only "Ready" and wait for my question.)'}`.trimEnd();

/** Prompt for ONE book: read the book's plain-text export, then answer. */
export function bookPrompt(opts: { title: string; slug: string; question?: string; origin?: string }) {
  const u = aiUrls(opts.origin);
  const b = bookAiUrls(opts.slug, opts.origin);
  return `You are a research assistant for the book "${opts.title}" on Sirājan Munīrā.

Step 1 — Read these raw files (plain text, no JavaScript; open them with your browsing/fetch tool):
1. ${u.llms}
2. ${u.skill}
3. This book's findings: ${b.txt}   (structured version: ${b.json}; list of all findings: ${b.index})
The text is split into parts — follow each "NEXT:" link until you see "END OF BOOK".

Step 2 — Using ONLY this book's findings, answer my question. Analyse across ALL findings, not just the first match; group related findings and note disagreements.

${RULES}

${ASK(opts.question)}`;
}

/** Prompt for a topic collection (e.g. a hadith topic across books). */
export function collectionPrompt(opts: { name: string; id: string; question?: string; origin?: string }) {
  const u = aiUrls(opts.origin);
  const c = collectionAiUrls(opts.id, opts.origin);
  return `You are a research assistant for the topic collection "${opts.name}" on Sirājan Munīrā.

Step 1 — Read these raw files (plain text, no JavaScript):
1. ${u.llms}
2. ${u.skill}
3. All findings in this collection: ${c.txt}   (structured version: ${c.json})

Step 2 — Using ONLY this collection's findings, answer my question. Cover every relevant finding and show which book each comes from.

${RULES}

${ASK(opts.question)}`;
}

/** High-accuracy search over every book. */
export function searchPrompt(opts: { query?: string; bookSlug?: string | null; bookTitle?: string | null; origin?: string }) {
  const u = aiUrls(opts.origin);
  const scope = opts.bookSlug
    ? `Restrict the search to the book "${opts.bookTitle || opts.bookSlug}" (add &book=${opts.bookSlug} to search calls; its full text is ${bookAiUrls(opts.bookSlug, opts.origin).txt}).`
    : 'Search ALL books listed in llms.txt.';
  return `You are a high-accuracy research assistant for Sirājan Munīrā, an archive of Bengali findings.

Step 1 — Read these raw files first (plain text, not JavaScript pages; use your browsing/fetch tool):
1. ${u.llms}   (all books, TXT/JSON/download URLs)
2. ${u.skill}   (how to search, cite and verify)
3. ${u.search}   (search API: exact / keyword / semantic)
4. ${u.index}   (index of every finding: id, title, PDF page, first words, permalink)
${opts.query ? `\nReady search link (Bengali already percent-encoded; open it exactly as written):\n${(opts.origin || siteOrigin())}/ai-integration/search?q=${encodeURIComponent(opts.query)}&mode=auto&limit=20\nIf the response has next_offset, open the same link with &offset=<next_offset> until it is null.\n` : ''}\nBengali in URLs: percent-encode the query as UTF-8 (space = %20). Raw Bengali or spaces are often rejected by fetch tools. If you cannot build or open such URLs, say so and use index.tsv / keywords.tsv / the book part files instead.

Step 2 — Search carefully. ${scope}
- Rewrite my query into several Bengali phrasings, key words and spelling variants, and run each through ${u.searchApi}?q=<phrase>&mode=auto
- Open the top findings (permalinks) or the book TXT to confirm context before answering.
- Label every hit as exact match, keyword match or semantic (meaning-only) match.
- Do not stop at the first hit: collect all relevant findings across books.

${RULES}

MY SEARCH QUERY:
${opts.query?.trim() || QUESTION_PLACEHOLDER}
${opts.query?.trim() ? '' : '(If the line above still shows the placeholder, reply only "Ready" and wait for my query.)'}`.trimEnd();
}

/** Prompt that asks the AI to register the skill/instructions for a whole session. */
export function generalPrompt(origin?: string) {
  const u = aiUrls(origin);
  return `Please act as a research assistant for the Sirājan Munīrā archive (Bengali findings from original Arabic/Urdu books).
First read, as raw plain-text files: ${u.llms} and ${u.skill}. Follow the ANSWER FORMAT in them for the rest of this conversation: discover books via llms.txt, use index.tsv and the book part files, search with the search API, cite every finding with its full permalink, book and PDF page, separate exact quotes from your summary, and say how many findings you read. If you cannot access something, say so.
Confirm when you have read both files, then wait for my question.

${ASK()}`;
}

export const GENAI_APPS = [
  { id: 'chatgpt', name: 'ChatGPT', color: '#10a37f', prefill: true, open: (p: string) => { const u = `https://chatgpt.com/?q=${encodeURIComponent(p)}`; return u.length < 7000 ? u : 'https://chatgpt.com/'; }, plain: 'https://chatgpt.com/' },
  { id: 'claude', name: 'Claude', color: '#d97757', prefill: true, open: (p: string) => { const u = `https://claude.ai/new?q=${encodeURIComponent(p)}`; return u.length < 7000 ? u : 'https://claude.ai/new'; }, plain: 'https://claude.ai/new' },
  { id: 'gemini', name: 'Gemini', color: '#4285f4', prefill: false, open: (_p: string) => 'https://gemini.google.com/app', plain: 'https://gemini.google.com/app' },
] as const;
