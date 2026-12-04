// Extra exports: whole-book files (txt/json/md/meta), bulk zip, and the Q&A endpoints.
import { deflateRawSync } from 'node:zlib';
import { HttpError, restJson, restAll, loadBook, renderBookFull, renderBookJson, aliasOf, bookUrls, citationFor } from './core.js';

// ---------------------------------------------------------------------------
// Markdown for a whole book (every finding carries its ID + permalink)
// ---------------------------------------------------------------------------
export function renderBookMd(model, site) {
  const b = model.book, total = model.findings.length, u = bookUrls(site, b.slug, b.alias);
  const L = [`# ${b.title}`, '',
    b.author ? `- **Author:** ${b.author}` : null, b.publisher ? `- **Publisher:** ${b.publisher}` : null,
    `- **Book key:** ${b.alias}`, `- **Book ID:** ${b.id}`, `- **Website:** ${u.website}`,
    `- **Original PDF:** ${b.original_source_pdf_url || 'not available'}`,
    `- **Content version:** ${model.version.content_version} (updated ${model.version.last_updated || 'unknown'})`,
    `- **Total findings:** ${total}`, '', '> Each finding has a unique **ID**. Open `<site>/f/<ID>` to land on the exact heading.', '', '---', ''].filter((x) => x !== null);
  model.findings.forEach((f) => {
    L.push(`## [${f.order}/${total}] ${f.title}`, '', `- **ID:** \`${f.heading_id}\``, `- **PDF page:** ${f.pdf_page_number ?? 'not recorded'}`, `- **Link:** ${f.permalink}`, '');
    f.passages.forEach((p) => L.push(p.type === 'quote' ? `> ${p.text}` : p.type === 'list_item' ? `- ${p.text}` : p.text, ''));
    L.push('---', '');
  });
  L.push(`END OF BOOK - complete (${total} findings)`, '');
  return L.join('\n');
}

/** Light metadata only: ids, titles, pages, links (no body text). */
export function renderBookMeta(model, site) {
  const b = model.book;
  return JSON.stringify({
    schema: 'sirajan-munira/book-meta@1', book: { ...b, urls: bookUrls(site, b.slug, b.alias) }, version: model.version,
    findings: model.findings.map((f) => ({ id: f.heading_id, order: f.order, level: f.level, title: f.title, pdf_page_number: f.pdf_page_number, first_words: f.first_words, permalink: f.permalink, updated_at: f.updated_at })),
  }, null, 1);
}

// ---------------------------------------------------------------------------
// Minimal ZIP writer (deflate) — enough for text/JSON files
// ---------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(entries) {
  const locals = [], centrals = []; let offset = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'), raw = Buffer.from(e.data), comp = deflateRawSync(raw), crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += lh.length + name.length + comp.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

const FORMATS = { txt: 'txt', json: 'json', md: 'md', meta: 'meta.json' };
export const MAX_BULK_BOOKS = 60;
export const MAX_BULK_BYTES = 4_200_000; // Vercel functions cap responses near 4.5 MB

/** books = comma/space/newline separated slugs, aliases or book IDs. all=1 → every public book. */
export async function bulkZip(site, { books = '', formats = 'txt,json', all }) {
  const wanted = String(formats).split(/[,\s]+/).filter((f) => FORMATS[f]);
  if (!wanted.length) throw new HttpError(400, 'formats must include at least one of: txt, json, md, meta');
  let keys = String(books).split(/[\n,\s]+/).map((k) => k.trim()).filter(Boolean);
  if (all === '1' || all === 'true') keys = (await restJson('books?visibility=eq.true&select=slug&order=created_at.desc')).map((b) => b.slug);
  keys = [...new Set(keys)];
  if (!keys.length) throw new HttpError(400, 'Give books=<slug|id>,<slug|id> or all=1.');
  if (keys.length > MAX_BULK_BOOKS) throw new HttpError(400, `At most ${MAX_BULK_BOOKS} books per zip.`);
  const files = [], manifest = [], missing = [], seenIds = new Set();
  for (const k of keys) {
    let m; try { m = await loadBook(k, site); } catch (e) { if (e instanceof HttpError && e.status === 404) { missing.push(k); continue; } throw e; }
    if (seenIds.has(m.book.id)) continue; seenIds.add(m.book.id);
    const a = m.book.alias;
    for (const f of wanted) {
      const body = f === 'txt' ? renderBookFull(m, site) : f === 'json' ? renderBookJson(m, site) : f === 'md' ? renderBookMd(m, site) : renderBookMeta(m, site);
      files.push({ name: `${a}/${a}.${FORMATS[f]}`, data: body });
    }
    manifest.push({ key: a, id: m.book.id, title: m.book.title, findings: m.findings.length, content_version: m.version.content_version });
  }
  if (!files.length) throw new HttpError(404, `No public book found for: ${missing.join(', ')}`);
  files.unshift({ name: 'manifest.json', data: JSON.stringify({ schema: 'sirajan-munira/bulk@1', site, generated_at: new Date().toISOString(), formats: wanted, books: manifest, not_found: missing }, null, 1) });
  const buf = zip(files);
  if (buf.length > MAX_BULK_BYTES) throw new HttpError(413, `Zip is ${(buf.length / 1e6).toFixed(1)} MB; the server limit is about 4 MB. Request fewer books or use the Export page (it builds the zip in your browser, no limit).`);
  return buf;
}

// ---------------------------------------------------------------------------
// Q&A
// ---------------------------------------------------------------------------
let SITE_FOR_MD = '';
export function setMdSite(s) { SITE_FOR_MD = s || ''; }
function inlineMd(nodes = []) {
  return nodes.map((n) => {
    if (n.type === 'hardBreak') return '\n';
    if (n.type !== 'text') return '';
    let t = n.text || '';
    const m = n.marks || [];
    if (m.some((x) => x.type === 'bold')) t = `**${t}**`;
    if (m.some((x) => x.type === 'italic')) t = `*${t}*`;
    const l = m.find((x) => x.type === 'link');
    if (m.some((x) => x.type === 'code')) t = `\`${t}\``;
    let h = l?.attrs?.href || '';
    if (h.startsWith('/') && SITE_FOR_MD) h = SITE_FOR_MD.replace(/\/$/, '') + h;
    return h ? `[${t}](${h})` : t;
  }).join('');
}
export function richMd(node) {
  if (!node) return '';
  const kids = () => (node.content || []).map(richMd);
  switch (node.type) {
    case 'doc': return kids().filter(Boolean).join('\n\n');
    case 'paragraph': return inlineMd(node.content);
    case 'heading': return `${'#'.repeat(Math.min(6, (node.attrs?.level || 2) + 2))} ${inlineMd(node.content)}`;
    case 'blockquote': return kids().join('\n\n').split('\n').map((x) => `> ${x}`).join('\n');
    case 'bulletList': return (node.content || []).map((li) => `- ${(li.content || []).map(richMd).join('\n  ').replace(/\n  - /g, '\n  - ')}`).join('\n');
    case 'orderedList': return (node.content || []).map((li, i) => `${i + 1}. ${(li.content || []).map(richMd).join(' ')}`).join('\n');
    case 'horizontalRule': return '---';
    default: return Array.isArray(node.content) ? kids().join('\n\n') : '';
  }
}

const fixLink = (l, site) => {
  if (l.heading_id) return { label: l.label || 'Finding', id: l.heading_id, url: `${site}/f/${l.heading_id}` };
  const u = String(l.url || ''); return { label: l.label || u, url: u.startsWith('/') ? site + u : u };
};

export async function loadQna(site) {
  setMdSite(site);
  let qs;
  try { qs = await restAll('qna_questions?visibility=eq.true&select=*&order=created_at.desc'); }
  catch { throw new HttpError(404, 'Q&A is not enabled on this site yet (qna tables missing).'); }
  const [topics, tags, people, answers] = await Promise.all([
    restJson('qna_topics?select=*&order=sort_order.asc'), restJson('qna_tags?select=*'), restAll('qna_people?visibility=eq.true&select=*'),
    restAll('qna_answers?visibility=eq.true&select=*&order=sort_order.asc,created_at.asc'),
  ]);
  const T = Object.fromEntries(topics.map((t) => [t.id, t])), G = Object.fromEntries(tags.map((t) => [t.id, t])), P = Object.fromEntries(people.map((p) => [p.id, p]));
  const visQ = new Set(qs.map((q) => q.id)), visA = new Set(answers.map((a) => a.id));
  const questions = qs.map((q) => ({
    id: q.id, title: q.title, url: `${site}/qna/q/${q.id}`, topic: T[q.topic_id]?.name ?? null, tags: (q.tag_ids || []).map((t) => G[t]?.name).filter(Boolean),
    pinned: !!q.pinned, is_main: q.is_main !== false, follow_up_of: visQ.has(q.parent_id) ? q.parent_id : null, follow_up_to_answer: visA.has(q.parent_answer_id) ? q.parent_answer_id : null, asked_to: (q.asked_to || []).map((id) => P[id]?.name).filter(Boolean), created_at: q.created_at, updated_at: q.updated_at, importance: q.importance ?? null,
    description_md: richMd(q.description), links: (q.links || []).map((l) => fixLink(l, site)), sources: (q.sources || []).map((l) => fixLink(l, site)),
    attachments: (q.attachments || []).map((x) => ({ label: x.label, url: x.url, kind: x.kind, note: x.note || null })),
    answers: answers.filter((a) => a.question_id === q.id).map((a) => {
      const p = P[a.person_id];
      return { id: a.id, url: `${site}/qna/q/${q.id}#a-${a.id}`, person: p ? { id: p.id, name: p.name, designation: (a.meta && a.meta.designation) || p.designation, ferka: (a.meta && a.meta.ferka) || p.ferka, profile: `${site}/qna/p/${p.slug}` } : null,
        pinned: !!a.pinned, answered_on: (a.meta && a.meta.answered_on) || null, medium: (a.meta && a.meta.medium) || null, updated_at: a.updated_at, answer_md: richMd(a.content), sources: (a.sources || []).map((l) => fixLink(l, site)) };
    }),
  }));
  return { schema: 'sirajan-munira/qna@1', site, generated_at: new Date().toISOString(), counts: { questions: questions.length, answers: questions.reduce((n, q) => n + q.answers.length, 0) },
    topics: topics.map((t) => t.name), tags: tags.map((t) => t.name),
    people: people.map((p) => ({ id: p.id, name: p.name, designation: p.designation, ferka: p.ferka, bio: p.bio, links: p.links, profile: `${site}/qna/p/${p.slug}` })), questions };
}

const oneLine = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
export function qnaIndexTsv(m) {
  return ['#id\ttitle\ttopic\ttags\tanswers\tupdated\turl\tfollow_up_of\tmain', ...m.questions.map((q) => [q.id, oneLine(q.title), oneLine(q.topic || ''), oneLine(q.tags.join(',')), q.answers.length, q.updated_at, q.url, q.follow_up_of || '', q.is_main ? 'yes' : 'no'].join('\t')), '# END OF INDEX', ''].join('\n');
}
export function qnaQuestionTxt(q) {
  const L = [`# Q: ${q.title}`, `QUESTION ID: ${q.id}`, `LINK: ${q.url}`, q.topic ? `TOPIC: ${q.topic}` : null, q.follow_up_of ? `FOLLOW-UP OF QUESTION ID: ${q.follow_up_of}${q.follow_up_to_answer ? ` (to ANSWER ID ${q.follow_up_to_answer})` : ''}` : null, q.asked_to?.length ? `ASKED TO: ${q.asked_to.join(', ')}` : null, q.tags.length ? `TAGS: ${q.tags.join(', ')}` : null, `UPDATED: ${q.updated_at}`, q.importance ? `IMPORTANCE: ${q.importance}/5` : null, ''].filter((x) => x !== null);
  if (q.description_md) L.push(q.description_md, '');
  q.links.forEach((l) => L.push(`RELATED: ${l.label} — ${l.url}${l.id ? ` (finding ID ${l.id})` : ''}`));
  q.sources.forEach((l) => L.push(`SOURCE: ${l.label} — ${l.url}`));
  (q.attachments || []).forEach((x) => L.push(`ATTACHMENT (${x.kind}, supporting material, not a source): ${x.label} — ${x.url}${x.note ? ` (${x.note})` : ''}`));
  q.answers.forEach((a, i) => {
    L.push('', `## Answer ${i + 1}${a.person ? ` — ${a.person.name}${a.person.designation ? `, ${a.person.designation}` : ''}${a.person.ferka ? ` [${a.person.ferka}]` : ''}` : ''}`, `ANSWER ID: ${a.id}`, `LINK: ${a.url}`, a.answered_on ? `ANSWERED ON: ${a.answered_on}${a.medium ? ` (${a.medium})` : ''}` : null, '', a.answer_md);
    a.sources.forEach((l) => L.push(`SOURCE: ${l.label} — ${l.url}`));
  });
  return L.filter((x) => x !== null).join('\n') + '\n';
}
export const qnaFullTxt = (m) => `# Sirājan Munīrā — প্রশ্নোত্তর (Q&A)\nQUESTIONS: ${m.counts.questions}  ANSWERS: ${m.counts.answers}\nEach answer lists who gave it and their ferka (school). Follow-up questions are separate entries: FOLLOW-UP OF QUESTION ID links them into a conversation (read parent first). Cite by Question ID / Answer ID.\n\n${'='.repeat(60)}\n\n` + m.questions.map(qnaQuestionTxt).join('\n' + '-'.repeat(60) + '\n\n') + '\nEND OF Q&A - complete\n';

// ---------------------------------------------------------------------------
// One whole thread: the question, then every follow-up (and its replies) under the answer it follows, in reading order.
// ---------------------------------------------------------------------------
export function qnaThread(m, id) {
  const byId = Object.fromEntries(m.questions.map((q) => [q.id, q]));
  let root = byId[id];
  if (!root) return null;
  const kids = {}; m.questions.forEach((q) => { if (q.follow_up_of) (kids[q.follow_up_of] ||= []).push(q); });
  Object.values(kids).forEach((a) => a.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at))));
  const out = []; const seen = new Set();
  const walk = (q, depth, under) => { if (seen.has(q.id)) return; seen.add(q.id); out.push({ ...q, depth, follow_up_under: under }); (kids[q.id] || []).forEach((k) => walk(k, depth + 1, k.follow_up_to_answer ? (q.answers.find((a) => a.id === k.follow_up_to_answer)?.person?.name || null) : null)); };
  walk(root, 0, null);
  const people = new Set(); out.forEach((q) => q.answers.forEach((a) => a.person && people.add(a.person.name)));
  return { schema: 'sirajan-munira/qna-thread@1', site: m.site, generated_at: m.generated_at, root_id: root.id, url: root.url,
    counts: { questions: out.length, follow_ups: out.length - 1, answers: out.reduce((n, q) => n + q.answers.length, 0) }, people: [...people], questions: out };
}
const THREAD_HEAD = (t) => `# Sirājan Munīrā — Q&A thread\nROOT QUESTION ID: ${t.root_id}\nLINK: ${t.url}\nQUESTIONS IN THREAD: ${t.counts.questions} (${t.counts.follow_ups} follow-ups)  ANSWERS: ${t.counts.answers}\nPEOPLE: ${t.people.join(', ') || '-'}\nHOW TO READ: the root question comes first. Each follow-up below names the question and the answer it follows (FOLLOW-UP OF / to ANSWER ID); its replies come right after it. Answers are each person's own view: attribute by name and ferka (school), keep different ferkas apart, cite Question ID / Answer ID. ATTACHMENTS are supporting material, not sources.\n`;
export function qnaThreadTxt(t) {
  return THREAD_HEAD(t) + '\n' + '='.repeat(60) + '\n\n' + t.questions.map((q) => (q.depth ? `[FOLLOW-UP, LEVEL ${q.depth}${q.follow_up_under ? `, asked after ${q.follow_up_under}'s answer` : ''}]\n` : '') + qnaQuestionTxt(q)).join('\n' + '-'.repeat(60) + '\n\n') + '\nEND OF THREAD - complete\n';
}
export function qnaThreadMd(t) {
  const L = [`# ${t.questions[0].title}`, '', `> Q&A thread from Sirājan Munīrā · ${t.url}  `, `> ${t.counts.answers} answers · ${t.counts.follow_ups} follow-ups · people: ${t.people.join(', ') || '-'}`, ''];
  t.questions.forEach((q) => {
    const h = q.depth ? '#'.repeat(Math.min(2 + q.depth, 5)) : '##';
    if (q.depth) L.push(`${h} Follow-up${q.follow_up_under ? ` to ${q.follow_up_under}` : ''}: ${q.title}`, ''); else L.push('## Question', '');
    L.push(`*Question ID ${q.id}${q.topic ? ` · ${q.topic}` : ''}${q.importance ? ` · importance ${q.importance}/5` : ''} · ${String(q.created_at).slice(0, 10)}*`, '');
    if (q.description_md) L.push(q.description_md, '');
    [...q.links.map((l) => ['Related', l]), ...q.sources.map((l) => ['Source', l])].forEach(([k, l]) => L.push(`- ${k}: [${l.label || l.url}](${l.url})`));
    (q.attachments || []).forEach((x) => L.push(`- Attachment (${x.kind}): [${x.label}](${x.url})`));
    q.answers.forEach((a) => {
      L.push('', `${h}# ${a.person ? a.person.name : 'Answer'}${a.person?.ferka ? ` — ${a.person.ferka}` : ''}`, `*${[a.person?.designation, a.medium, a.answered_on].filter(Boolean).join(' · ')} · Answer ID ${a.id}*`, '', a.answer_md || '');
      a.sources.forEach((l) => L.push(`- Source: [${l.label || l.url}](${l.url})`));
    });
    L.push('');
  });
  return L.join('\n') + '\n';
}
export const qnaAiGuide = (site) => `# Analyse Sirājan Munīrā Q&A with an AI
Every public question has plain-text and JSON versions an AI with web access can read directly:
- ${site}/qna/q/<question id>/thread.txt  whole conversation: question, answers, every follow-up and reply, attachments (best for AI)
- ${site}/qna/q/<question id>/thread.md   the same as Markdown;  /thread.json  structured
- ${site}/qna/q/<question id>.txt | .json  that one question only
- ${site}/qna.txt | ${site}/qna.json        every question;  ${site}/qna/index.tsv  list of questions
On the website, "Ask AI" on a question (or on the QnA page) copies a ready prompt with these links.
Rules: answers are each person's own view; name the person and ferka (school); keep different ferkas apart; cite Question ID / Answer ID; attachments are supporting material, not sources.
END
`;
