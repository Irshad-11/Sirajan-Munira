// Markdown/text documents served to AI agents. Neutral metadata only — no disclaimers.

const exLine = (e) => (e ? `“${e.words.replace(/ …$/, '')}” (${String(e.book).split(/\s+/).slice(0, 2).join(' ')}, p.${e.page}) → ${e.id ?? '<finding id>'}` : '(example unavailable)');

export function answerFormat(site, ex = []) {
  const a = ex[0], b = ex[1] || ex[0];
  return `## ANSWER FORMAT
Topic question ("what do the books say about X"): show only what these books contain. No intro, summary, opinion or disclaimer.
Group the findings under short sub-theme headings in the language of the user's question (Bengali by default). One line per finding, each id once:
“exact quote, max 15 words” (<short>, p.<pdf_page>) → <finding id>
- <short> = the "short" column of ${site}/index.tsv (first 1–2 words of the title), identical on every line of that book. Never a letter code.
- Quote = copied exactly from first_words in the book's index.tsv or from fetched text, never reworded. No exact text available (semantic hit): write “title only”.
- pdf_page and id come from the book's index.tsv (${site}/book/<key>/index.tsv), columns pdf_page and id. Page empty: "p.not recorded". The id is the full 36-character UUID: never shortened, prefixed or invented.
- No URLs unless the user asks for links; the reader pastes ids into the site's Find by ID.
- Only if you did not check everything, add one last line: Read N of M findings (N checked, M found in the books searched).
Collection JSON, only when asked, as a code block and nothing else: {"name":"short name","links":["<full permalink>"]}. Permalinks are copied from index.tsv or search results, never built (the id is the part after #). Bare ids instead if the user says so.

Example:
<sub-theme>
${exLine(a)}${b && b !== a ? '\n' + exLine(b) : ''}

## HOW TO SEARCH (cheapest first)
1. Read ${site}/index.tsv (books). 2. In each book's keywords file look up several word PREFIXES (Bengali inflects: নামাজ, নামাজের) and spellings/synonyms (${site}/synonyms.txt); note the finding numbers. 3. Read those rows of the book's index.tsv. 4. Open ${site}/f/<id>.txt only if the context is unclear. Read index and keyword files to their END marker ("NEXT:" = continues). Cover all books.`;
}

/** The one-URL way, for assistants that cannot download files or build query strings (ChatGPT, Gemini, Copilot). */
export function fastest(site) {
  return `## FASTEST: one URL per question (no downloads, no code)
Open ${site}/ai/ask/<question> — plain text with the best-matching findings (full text, book, original PDF page, ID), found by meaning: Bengali or English, a few words or a description of an event, spelling variants included. Percent-encode the question (space = %20). Example: ${site}/ai/ask/${encodeURIComponent('গাদীরে খুম')}  ·  ${site}/ai/ask/${encodeURIComponent('cloak hadith')}
More results: follow "MORE RESULTS:" at the end. That page already has everything needed to answer (text, page, ID): quote from its TEXT; the static-file method below is only for agents that want to read whole books. Full text of every finding in one file (fallback, nothing omitted): ${site}/ai/fulltext.txt. All findings as one list: ${site}/ai/catalog.txt. Short guide: ${site}/ai.txt`;
}

export function tiers(site) {
  return `Tools: browsing = follow the links; uploaded files only = use those; code execution = download the TSVs and grep by word prefix; API / GPT actions = ${site}/openapi.json.
Search API (JSON, same engine as /ai/ask): ${site}/ai-integration/search?q=<query>&mode=auto|exact|keyword|semantic&book=<key>&limit=20 (if next_offset is set, repeat with &offset=<next_offset>); ${site}/ai-integration/verify?text=<quote>&book=<key>. Percent-encode Bengali as UTF-8 first (space = %20).`;
}

export const moreFiles = (site) => `## Whole books, bulk, Q&A (use only when asked; larger than the index files)
- ${site}/book/<key>/full.txt | full.md | full.json: the whole book in ONE file (meta at top, every finding with its id, ends with END OF BOOK). ${site}/book/<key>/meta.json: ids, titles, pages, links only (small).
- ${site}/bulk.zip?books=<key or book id>,<key>&formats=txt,json,md,meta (or all=1): zip of several books (about 4 MB max; people can build bigger zips on ${site}/export).
- Q&A (প্রশ্নোত্তর): ${site}/qna/index.tsv (question id, title, topic, tags, answer count, follow_up_of, main), ${site}/qna/q/<question id>.txt|.json (one question with all answers), ${site}/qna/q/<question id>/thread.txt|.md|.json (the WHOLE conversation: question, answers, every follow-up and reply, attachments — use this to analyse or explain a question), ${site}/qna/ai.txt (how to analyse Q&A with an AI), ${site}/qna.txt|.json (everything). Each answer names who gave it, their designation and ferka (school). Answers are that person's view, not a finding: attribute by name, keep different ferkas apart, follow-up questions form a conversation (follow_up_of / FOLLOW-UP OF QUESTION ID: read the parent question and the answer it follows first), never merge answers from different ferkas into one view. Cite as: “short quote” (Person name, ferka) → Q:<question id> / A:<answer id>. Question ids are in qna/index.tsv, answer ids on the ANSWER ID: lines. Related findings in a question appear as finding ids.
`;

export const skillMd = (site, ex) => `---
name: sirajan-munira-research
description: Research the Sirājan Munīrā archive (Bengali findings from Arabic/Urdu books). Use when the user asks what the books say about a topic, wants findings with ids and original-PDF pages, or wants a collection JSON.
---

# Sirājan Munīrā

Site: ${site}

${fastest(site)}

${answerFormat(site, ex)}

## Files
- ${site}/index.tsv: books (short name, index and keywords URLs)
- ${site}/book/<key>/index.tsv: one line per finding: no, book, id, title, pdf_page, first_words, permalink
- ${site}/book/<key>/keywords.tsv: word → finding numbers
- ${site}/book/<key>/part-N.txt, ${site}/book/<key>.json: full text
- ${site}/f/<id>.txt: one finding. ${site}/collections/<id>.txt|.json: curated list, use only if the user names one
- <key> = ASCII book key (slug, or book-xxxxxxxx when the slug is Bengali)

${moreFiles(site)}
${tiers(site)}
`;

export const searchMd = (site) => `# Search — Sirājan Munīrā

## Easiest: one URL (any assistant)
${site}/ai/ask/<question> — plain text, ranked by meaning. It understands Bengali and English, inflected forms (নবীর, কারবালায়), spelling variants (গাদীর/গাদির, নামাজ/নামায), named topics in English (Ghadir, cloak hadith, Karbala) and events described in your own words. Each result has the finding's full text, book, original PDF page, ID and why it matched. Page 2: add ?page=2.

## Without any API (static files)
1. ${site}/index.tsv → book list. 2. \`${site}/book/<key>/keywords.tsv\` → word, count, finding numbers (parts chain through END markers). 3. Grep by word prefix and spelling variants; Bengali inflects. 4. Map numbers to rows in \`${site}/book/<key>/index.tsv\`. 5. Confirm with ${site}/f/<id>.txt.
Synonyms: ${site}/synonyms.txt. Spelling variants to try: ী/ি, ূ/ু, ড়/ঢ় written with or without nukta, য়, ো.

## With the API
GET ${site}/ai-integration/search — parameters: q (required; also accepted as query/question), mode (auto|exact|keyword|semantic), book (key), limit 1–50, offset. Results are ranked by relevance (0–1) and say what matched (understood_as, why). The server accepts raw or percent-encoded Bengali, but fetch tools often reject raw Bengali and spaces, so ALWAYS percent-encode UTF-8 (space = %20) and keep the URL exactly as built. If next_offset is not null, repeat with &offset=<next_offset>.
mode: auto | exact (whole phrase) | keyword (all words; word forms and spelling variants applied) | semantic (meaning: topic lexicon + embeddings; quote only text you can see)
OpenAPI: ${site}/openapi.json
`;

export const citationMd = (site) => `# Citation — Sirājan Munīrā

One line per finding: “short exact quote” (BookName, p.<PDF page>) → <finding id>

BookName = the "short" column of ${site}/index.tsv. Page is required ("p.not recorded" if missing). The id is the full 36-character id from the book's index.tsv (${site}/book/<key>/index.tsv), with no letter in front. No URLs unless the user asks for links; the reader pastes the id into the site search or opens ${site}/f/<id>. Quote exactly or label a paraphrase. Full rules: ${site}/llms.txt (ANSWER FORMAT).
`;
