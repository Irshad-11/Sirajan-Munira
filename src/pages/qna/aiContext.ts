import { docToMarkdown } from '../../lib/richtext';
import { QAnswer, QLink, QQuestion, qUrl } from '../../lib/qna';
import type { QnaData } from './parts';
import { fmtDate } from './parts';

const origin = () => window.location.origin;
const linkUrl = (l: QLink) => (l.heading_id ? `${origin()}/f/${l.heading_id}` : l.url.startsWith('/') ? origin() + l.url : l.url);
const linkLine = (l: QLink) => `- ${l.label ? `${l.label}: ` : ''}${linkUrl(l)}`;
const indent = (s: string, n: number) => (n ? s.split('\n').map((x) => (x ? ' '.repeat(n) + x : x)).join('\n') : s);

/** Public machine-readable URLs of one thread (served by /api/ai). */
export const threadUrls = (id: string) => ({ txt: `${origin()}/qna/q/${id}/thread.txt`, md: `${origin()}/qna/q/${id}/thread.md`, json: `${origin()}/qna/q/${id}/thread.json`, page: qUrl(id) });
export const allUrls = () => ({ txt: `${origin()}/qna.txt`, json: `${origin()}/qna.json`, index: `${origin()}/qna/index.tsv`, guide: `${origin()}/qna/ai.txt`, page: `${origin()}/qna` });

/** The answers, follow-ups and replies of one question, in reading order (only what the reader may see). */
function walker(d: QnaData, isAdmin: boolean) {
  const vis = (x: { visibility: boolean }) => x.visibility || isAdmin;
  const answersOf = (id: string) => d.answers.filter((a) => a.question_id === id && vis(a)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sort_order - b.sort_order || +new Date(a.created_at) - +new Date(b.created_at));
  const kidsOf = (id: string) => (d.kids[id] || []).filter(vis);
  return { answersOf, kidsOf };
}
const who = (a: QAnswer, d: QnaData) => {
  const p = a.person_id ? d.personById[a.person_id] : null;
  return { name: p?.name || 'Unknown', designation: a.meta?.designation || p?.designation || '', ferka: d.ferkaOf(a) || '', profile: p ? `${origin()}/qna/p/${p.slug}` : null };
};

/** Everything about one question as plain text an AI can read. */
export function threadText(q: QQuestion, d: QnaData, isAdmin = false): string {
  const { answersOf, kidsOf } = walker(d, isAdmin);
  const seen = new Set<string>();
  const question = (x: QQuestion, depth: number): string => {
    if (seen.has(x.id)) return ''; seen.add(x.id);
    const topic = d.topicById[x.topic_id || '']?.name;
    const tags = x.tag_ids.map((t) => d.tagById[t]?.name).filter(Boolean);
    const askedTo = x.asked_to.map((id) => d.personById[id]?.name).filter(Boolean);
    const ans = answersOf(x.id);
    const L: (string | null)[] = [
      depth ? `FOLLOW-UP QUESTION: ${x.title}` : `QUESTION: ${x.title}`,
      `Question ID: ${x.id}`, `Link: ${qUrl(x.id)}`,
      topic ? `Topic: ${topic}` : null, tags.length ? `Tags: ${tags.join(', ')}` : null,
      askedTo.length ? `Asked to: ${askedTo.join(', ')}` : null,
      `Asked on: ${fmtDate(x.created_at)}${x.updated_at !== x.created_at ? ` (last updated ${fmtDate(x.updated_at)})` : ''}`,
      x.importance ? `Importance (set by the site admin): ${x.importance}/5` : null,
    ];
    if (x.description) L.push('', 'Description:', docToMarkdown(x.description).trim());
    if (x.links?.length) L.push('', 'Related links:', ...x.links.map(linkLine));
    if (x.sources?.length) L.push('', 'Sources:', ...x.sources.map(linkLine));
    if (x.attachments?.length) L.push('', 'Attachments (supporting material, not sources):', ...x.attachments.map((a) => `- [${a.kind}] ${a.label}: ${a.url}${a.note ? ` (${a.note})` : ''}`));
    L.push('', ans.length ? `${depth ? 'Replies' : 'Answers'} (${ans.length}):` : `${depth ? 'Replies' : 'Answers'}: none yet`);
    ans.forEach((a, i) => {
      const w = who(a, d);
      L.push('', `--- ${depth ? 'Reply' : 'Answer'} ${i + 1} of ${ans.length} ---`, `By: ${[w.name, w.designation, w.ferka && `ferka: ${w.ferka}`].filter(Boolean).join(' — ')}`,
        `Answered on: ${a.meta?.answered_on ? fmtDate(a.meta.answered_on) : fmtDate(a.created_at)}${a.meta?.medium ? ` (${a.meta.medium})` : ''}`,
        `Answer ID: ${a.id}`, `Link: ${qUrl(x.id)}#a-${a.id}`, '', docToMarkdown(a.content).trim() || '(empty)');
      if (a.sources?.length) L.push('', 'Sources:', ...a.sources.map(linkLine));
      kidsOf(x.id).filter((k) => k.parent_answer_id === a.id).forEach((k) => L.push('', indent(question(k, depth + 1), 4)));
    });
    kidsOf(x.id).filter((k) => !k.parent_answer_id || !ans.some((a) => a.id === k.parent_answer_id)).forEach((k) => L.push('', indent(question(k, depth + 1), 4)));
    return L.filter((v) => v !== null).join('\n');
  };
  return question(q, 0);
}

/** The same thread as Markdown, for download. */
export function threadMarkdown(q: QQuestion, d: QnaData, isAdmin = false): string {
  const { answersOf, kidsOf } = walker(d, isAdmin);
  const L: string[] = [`# ${q.title}`, '', `> Q&A thread · ${qUrl(q.id)} · exported ${fmtDate(new Date().toISOString())}`, ''];
  const links = (arr: QLink[] | undefined, k: string) => (arr || []).forEach((l) => L.push(`- ${k}: [${l.label || linkUrl(l)}](${linkUrl(l)})`));
  const seen = new Set<string>();
  const one = (x: QQuestion, depth: number, under?: string) => {
    if (seen.has(x.id)) return; seen.add(x.id);
    const h = '#'.repeat(Math.min(2 + depth, 5));
    L.push(depth ? `${h} ↳ Follow-up${under ? ` to ${under}` : ''}: ${x.title}` : '## Question', '', `*${[d.topicById[x.topic_id || '']?.name, `asked ${fmtDate(x.created_at)}`, x.importance ? `importance ${x.importance}/5` : ''].filter(Boolean).join(' · ')} · ID ${x.id}*`, '');
    if (x.description) L.push(docToMarkdown(x.description).trim(), '');
    links(x.links, 'Related'); links(x.sources, 'Source');
    (x.attachments || []).forEach((a) => L.push(`- Attachment (${a.kind}): [${a.label}](${a.url})`));
    answersOf(x.id).forEach((a) => {
      const w = who(a, d);
      L.push('', `${h}# ${w.name}${w.ferka ? ` — ${w.ferka}` : ''}`, `*${[w.designation, a.meta?.medium, a.meta?.answered_on ? fmtDate(a.meta.answered_on) : fmtDate(a.created_at)].filter(Boolean).join(' · ')} · Answer ID ${a.id}*`, '', docToMarkdown(a.content).trim(), '');
      links(a.sources, 'Source');
      kidsOf(x.id).filter((k) => k.parent_answer_id === a.id).forEach((k) => one(k, depth + 1, w.name));
    });
    kidsOf(x.id).filter((k) => !seen.has(k.id)).forEach((k) => one(k, depth + 1));
    L.push('');
  };
  one(q, 0);
  return L.join('\n');
}

/** The same thread as structured JSON, for download. */
export function threadJson(q: QQuestion, d: QnaData, isAdmin = false) {
  const { answersOf, kidsOf } = walker(d, isAdmin);
  const lk = (arr?: QLink[]) => (arr || []).map((l) => ({ label: l.label, url: linkUrl(l), finding_id: l.heading_id || null }));
  const one = (x: QQuestion): any => ({
    id: x.id, url: qUrl(x.id), title: x.title, topic: d.topicById[x.topic_id || '']?.name || null, tags: x.tag_ids.map((t) => d.tagById[t]?.name).filter(Boolean),
    asked_to: x.asked_to.map((id) => d.personById[id]?.name).filter(Boolean), created_at: x.created_at, updated_at: x.updated_at, importance: x.importance ?? null,
    description_md: x.description ? docToMarkdown(x.description).trim() : null, links: lk(x.links), sources: lk(x.sources), attachments: x.attachments || [],
    answers: answersOf(x.id).map((a) => ({ id: a.id, url: `${qUrl(x.id)}#a-${a.id}`, person: who(a, d), answered_on: a.meta?.answered_on || null, medium: a.meta?.medium || null, pinned: a.pinned, answer_md: docToMarkdown(a.content).trim(), sources: lk(a.sources),
      follow_ups: kidsOf(x.id).filter((k) => k.parent_answer_id === a.id).map(one) })),
    other_follow_ups: kidsOf(x.id).filter((k) => !k.parent_answer_id || !answersOf(x.id).some((a) => a.id === k.parent_answer_id)).map(one),
  });
  return { schema: 'sirajan-munira/qna-thread@1', exported_at: new Date().toISOString(), source: qUrl(q.id), thread: one(q) };
}

const RULES = [
  'Rules for your reply:',
  '- Treat each answer as that person\'s own view. Name the person and their ferka (school) when you report it, and give the Answer ID.',
  '- Keep different ferkas apart; do not merge their views into one.',
  '- Attachments are supporting material, not sources.',
  '- If you add anything from outside this material, say so clearly.',
  '- Reply in the language of my request.',
];

/** Prompt for one question. By default it carries only links (AIs with web access read them); `full` pastes the whole thread too. */
export function aiPrompt(userPrompt: string, q: QQuestion, d: QnaData, isAdmin = false, full = false): string {
  const u = threadUrls(q.id);
  const ask = userPrompt.trim() || 'Explain this question in simple words and summarise every answer: who said what, from which ferka (school), where they agree, where they differ, and what is still open.';
  return [
    `I am reading a question on the website Sirājan Munīrā: "${q.title}".`,
    `Read the whole conversation (question, every answer with the person's name and ferka, follow-ups, replies, sources, IDs) here: ${u.txt}`,
    `Same content as JSON: ${u.json} · Web page: ${u.page}`,
    '',
    ...RULES,
    '',
    'MY REQUEST:',
    ask,
    ...(full ? ['', 'In case you cannot open links, here is the full content:', '==================== THREAD ====================', threadText(q, d, isAdmin), '==================== END ===================='] : []),
  ].join('\n');
}

/** Prompt for the whole QnA section. */
export function aiPromptAll(userPrompt: string, d: QnaData, full = false): string {
  const u = allUrls();
  const ask = userPrompt.trim() || 'Give me an overview of the questions here: the main topics, which questions have answers from more than one ferka, and which are still unanswered.';
  const vis = d.questions.filter((q) => q.visibility);
  return [
    'I am reading the Q&A section of the website Sirājan Munīrā.',
    `Every question with all answers, follow-ups, people and ferka: ${u.txt}`,
    `List of questions (id, title, topic, tags, answer count): ${u.index} · JSON: ${u.json}`,
    `One whole conversation: ${origin()}/qna/q/<question id>/thread.txt · Guide: ${u.guide}`,
    '',
    ...RULES,
    '',
    'MY REQUEST:',
    ask,
    ...(full ? ['', 'In case you cannot open links, here is the content:', '==================== Q&A ====================', ...vis.filter((q) => !q.parent_id).map((q) => threadText(q, d) + '\n' + '-'.repeat(40)), '==================== END ===================='] : []),
  ].join('\n');
}

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const fileSlug = (s: string) => (s.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'question');
