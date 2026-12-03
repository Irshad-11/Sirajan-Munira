import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pin, EyeOff, Eye, Bookmark, BookmarkCheck, Pencil, Trash2, Plus, MoreHorizontal, History, Link2, Loader2, X, CornerDownRight, GitBranch, MessageSquarePlus, ListPlus, ArrowUpRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useAdmin } from '../../lib/context';
import { RichTextView, docToMarkdown, docToPlainText } from '../../lib/richtext';
import { QAnswer, QHistory, QQuestion, deleteAnswer, deleteQuestion, listHistory, qUrl, savedQuestions, setFlag, toggleSaved } from '../../lib/qna';
import { Crumbs, Avatar, CopyBtn, IdChip, LinkButtons, Stars, fmtDate, fmtDateTime, useQna, QnaData } from './parts';
import { AnswerForm, QuestionForm } from './QnaForms';

const MAX_DEPTH = 3;
/** Global expand/collapse for follow-ups: mode + a counter so each branch reacts to the button. */
const FoldCtx = createContext<{ mode: 'auto' | 'open' | 'closed'; tick: number }>({ mode: 'auto', tick: 0 });

function FoldBar() {
  const set = useContext(FoldSetCtx);
  return <p className="mq-fold"><button className="mq-lk" onClick={() => set('open')}>Expand all</button> · <button className="mq-lk" onClick={() => set('closed')}>Collapse all</button></p>;
}
const FoldSetCtx = createContext<(m: 'open' | 'closed') => void>(() => {});

function HistoryModal({ entity, id, onClose }: { entity: 'question' | 'answer'; id: string; onClose: () => void }) {
  const [rows, setRows] = useState<QHistory[] | null>(null);
  useEffect(() => { listHistory(entity, id).then(setRows).catch(() => setRows([])); }, [entity, id]);
  const label: Record<string, string> = { create: 'Created', update: 'Edited', visibility: 'Visibility / pin changed', delete: 'Deleted' };
  return (
    <div className="qn-modal" role="dialog" aria-label="Edit history" onClick={onClose}>
      <div className="qn-modal__box" onClick={(e) => e.stopPropagation()}>
        <button className="qn-modal__x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        <h3>Edit history</h3>
        {!rows ? <p className="qn-state"><Loader2 size={15} className="spin" /> Loading…</p> : rows.length === 0 ? <p className="qn-state">No changes yet.</p> : (
          <ol className="qn-hist">
            {rows.map((r) => {
              const s = r.snapshot || {};
              const text = s.title || (s.content ? docToPlainText(s.content).slice(0, 220) : '');
              return <li key={r.id}><time>{fmtDateTime(r.changed_at)}</time><b>{label[r.action] || r.action}</b>{text && <p>Before: {text}</p>}</li>;
            })}
          </ol>
        )}
      </div>
    </div>
  );
}

type Composer = { kind: 'answer' } | { kind: 'follow'; answerId: string | null } | { kind: 'edit-q' } | { kind: 'edit-a'; id: string } | null;

function AnswerBlock({ a, d, q, isAdmin, onChanged, onFollow, onEdit }: { a: QAnswer; d: QnaData; q: QQuestion; isAdmin: boolean; onChanged: () => void; onFollow: () => void; onEdit: () => void }) {
  const p = a.person_id ? d.personById[a.person_id] : null;
  const [hist, setHist] = useState(false);
  const url = `${qUrl(q.id)}#a-${a.id}`;
  const desig = a.meta?.designation || p?.designation; const ferka = d.ferkaOf(a);
  const text = () => `Question: ${q.title}\n\nAnswer${p ? ` by ${p.name}${desig ? `, ${desig}` : ''}${ferka ? ` (${ferka})` : ''}` : ''}:\n${docToMarkdown(a.content)}\n\nQuestion ID: ${q.id}\nAnswer ID: ${a.id}\nLink: ${url}`;
  const run = async (fn: () => Promise<any>) => { try { await fn(); onChanged(); } catch (e: any) { alert(e?.message || 'Action failed. Are you logged in?'); } };
  const when = [a.meta?.medium, a.meta?.answered_on ? fmtDate(a.meta.answered_on) : fmtDate(a.created_at)].filter(Boolean).join(' · ');
  return (
    <article id={`a-${a.id}`} className={`mq-a${a.visibility ? '' : ' is-hidden'}`}>
      <header>
        {p ? <Link to={`/qna/p/${p.slug}`} className="mq-name">{p.name}</Link> : <b className="mq-name">Unknown</b>}
        {desig && <span className="mq-sub">{desig}</span>}
        {ferka && <span className="mq-fkl" style={{ ['--fc' as any]: d.ferkaColor(ferka) }}><i />{ferka}</span>}
        {a.pinned && <span className="mq-sub">pinned</span>}
        {!a.visibility && <span className="mq-sub">hidden</span>}
        <span className="mq-sub mq-when">{when}</span>
        {isAdmin && (
          <details className="qn-menu"><summary aria-label="More actions">⋯</summary><div className="qn-menu__box">
            <button onClick={onFollow}>Ask follow-up</button>
            <button onClick={onEdit}>Edit</button>
            <button onClick={() => run(() => setFlag('qna_answers', a.id, { pinned: !a.pinned }, a))}>{a.pinned ? 'Unpin' : 'Pin first'}</button>
            <button onClick={() => run(() => setFlag('qna_answers', a.id, { visibility: !a.visibility }, a))}>{a.visibility ? 'Hide' : 'Show'}</button>
            <button onClick={() => setHist(true)}>History</button>
            <button className="danger" onClick={() => { if (confirm('Delete this answer?')) run(() => deleteAnswer(a)); }}>Delete</button>
          </div></details>
        )}
      </header>
      <RichTextView doc={a.content} className="qn-rich mq-rich" />
      <LinkButtons links={a.sources} kind="source" />
      <p className="mq-acts"><CopyBtn plain text={text} label="Copy" /><CopyBtn plain text={url} label="Link" done="Copied" /></p>
      {hist && <HistoryModal entity="answer" id={a.id} onClose={() => setHist(false)} />}
    </article>
  );
}

/** Follow-ups under one answer, folded behind a plain text toggle. */
function Branch({ n, start, children }: { n: number; start: boolean; children: React.ReactNode }) {
  const fold = useContext(FoldCtx);
  const [open, setOpen] = useState(start);
  useEffect(() => { if (fold.tick) setOpen(fold.mode === 'open'); }, [fold.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mq-branch">
      <button className="mq-tog" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '▾' : '▸'} {n} follow-up{n > 1 ? 's' : ''}</button>
      {open && <div className="mq-branch__in">{children}</div>}
    </div>
  );
}

/** One question and everything under it: its answers, and under each answer the follow-ups asked to that person. */
function Thread({ q, d, depth, isAdmin, reload, startOpen = true }: { q: QQuestion; d: QnaData; depth: number; isAdmin: boolean; reload: () => Promise<void>; startOpen?: boolean }) {
  const nav = useNavigate();
  const fold = useContext(FoldCtx);
  const [open, setOpen] = useState(depth === 0 || startOpen);
  const [fsel, setFsel] = useState('');
  useEffect(() => { if (!fold.tick || depth === 0) return; setOpen(fold.mode === 'open'); }, [fold.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cmp, setCmp] = useState<Composer>(null);
  const [hist, setHist] = useState(false);
  const [saved, setSaved] = useState(() => savedQuestions().includes(q.id));
  const answers = useMemo(() => d.answers.filter((a) => a.question_id === q.id && (a.visibility || isAdmin)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sort_order - b.sort_order || +new Date(a.created_at) - +new Date(b.created_at)), [d.answers, q.id, isAdmin]);
  const kids = (d.kids[q.id] || []).filter((k) => k.visibility || isAdmin);
  const ids = new Set(answers.map((a) => a.id));
  const under = (aid: string) => kids.filter((k) => k.parent_answer_id === aid);
  const loose = kids.filter((k) => !k.parent_answer_id || (isAdmin && !ids.has(k.parent_answer_id)));
  const topic = d.topicById[q.topic_id || ''];
  const st = d.stats[`question:${q.id}`];
  const askedTo = q.asked_to.map((id) => d.personById[id]).filter(Boolean);
  const countKids = (id: string): number => (d.kids[id] || []).filter((k) => k.visibility || isAdmin).reduce((n, k) => n + 1 + countKids(k.id), 0);
  const nSub = kids.reduce((n, k) => n + 1 + countKids(k.id), 0);
  const groups = useMemo(() => { const m = new Map<string, QAnswer[]>(); answers.forEach((a) => { const k = d.ferkaOf(a); (m.get(k) || m.set(k, []).get(k)!).push(a); }); return [...m.entries()]; }, [answers, d]);
  const multi = groups.length > 1;
  const done = async () => { setCmp(null); await reload(); };
  const run = async (fn: () => Promise<any>) => { try { await fn(); await reload(); } catch (e: any) { alert(e?.message || 'Action failed. Are you logged in?'); } };
  const full = () => [`# ${q.title}`, '', q.description ? docToMarkdown(q.description) : '', '', ...answers.flatMap((a) => { const p = a.person_id ? d.personById[a.person_id] : null; return [`## ${p?.name || 'Answer'}${(a.meta?.ferka || p?.ferka) ? ` (${a.meta?.ferka || p?.ferka})` : ''}`, docToMarkdown(a.content), `Answer ID: ${a.id}`, '']; }), `Question ID: ${q.id}`, `Link: ${qUrl(q.id)}`].join('\n');
  const followForm = (answerId: string | null) => {
    const ans = answerId ? answers.find((a) => a.id === answerId) : null;
    const person = ans?.person_id ? d.personById[ans.person_id] : null;
    return <QuestionForm data={d} parent={{ question: q, answer: ans, person }} onClose={() => setCmp(null)} onSaved={done} />;
  };

  const whoLinks = (list: typeof askedTo) => list.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<Link to={`/qna/p/${p.slug}`}>{p.name}</Link></React.Fragment>);
  const subThread = (k: QQuestion, n = 0) => (depth + 1 >= MAX_DEPTH
    ? <Link key={k.id} className="mq-more" to={`/qna/q/${k.id}`}>Follow-up: {k.title} →</Link>
    : <Thread key={k.id} q={k} d={d} depth={depth + 1} isAdmin={isAdmin} reload={reload} startOpen />);
  const turn = (a: QAnswer) => {
    const sub = under(a.id);
    const composing = cmp?.kind === 'follow' && cmp.answerId === a.id;
    return (
      <div key={a.id} className="mq-turn">
        {cmp?.kind === 'edit-a' && cmp.id === a.id
          ? <AnswerForm data={d} question={q} a={a} onClose={() => setCmp(null)} onSaved={done} />
          : <AnswerBlock a={a} d={d} q={q} isAdmin={isAdmin} onChanged={reload} onFollow={() => setCmp({ kind: 'follow', answerId: a.id })} onEdit={() => setCmp({ kind: 'edit-a', id: a.id })} />}
        {sub.length > 0 && <Branch n={sub.length + sub.reduce((n, k) => n + countKids(k.id), 0)} start={depth === 0 && sub.length <= 1}>{sub.map((k) => subThread(k))}</Branch>}
        {composing && <div className="mq-branch__in">{followForm(a.id)}</div>}
      </div>
    );
  };
  const meta = [
    depth === 0 && topic ? <Link key="t" to={`/qna?topic=${topic.slug}`}>{topic.name}</Link> : null,
    <span key="d">{fmtDate(q.created_at)}{q.updated_at !== q.created_at && depth === 0 ? ` · updated ${fmtDate(q.updated_at)}` : ''}</span>,
    depth === 0 && askedTo.length > 0 ? <span key="a">asked to {whoLinks(askedTo)}</span> : null,
    q.pinned ? <span key="p">pinned</span> : null,
    !q.visibility ? <span key="h">hidden</span> : null,
  ].filter(Boolean);

  return (
    <section className={`mq-q mq-q--d${Math.min(depth, 3)}`} id={depth ? `q-${q.id}` : undefined}>
      {cmp?.kind === 'edit-q' ? <QuestionForm data={d} q={q} onClose={() => setCmp(null)} onSaved={done} /> : (
        <header className="mq-qh">
          {depth > 0 && <p className="mq-chain">Follow-up{askedTo.length > 0 && <> to {whoLinks(askedTo)}</>}</p>}
          {depth === 0 ? <h1>{q.title}</h1> : <h3><Link to={`/qna/q/${q.id}`}>{q.title}</Link></h3>}
          <div className="mq-meta">{meta.map((m, i) => <React.Fragment key={i}>{i > 0 && <i> · </i>}{m}</React.Fragment>)}
            {depth === 0 && <><i> · </i><Stars id={q.id} type="question" value={st?.average} votes={st?.votes} onRated={reload} /></>}
            {isAdmin && (
              <details className="qn-menu"><summary aria-label="More actions">⋯</summary><div className="qn-menu__box">
                <button onClick={() => setCmp({ kind: 'edit-q' })}>Edit</button>
                {depth > 0 && <button onClick={() => run(() => setFlag('qna_questions', q.id, { is_main: !q.is_main }, q))}>{q.is_main ? 'Remove from main list' : 'List as main question'}</button>}
                {depth === 0 && <button onClick={() => run(() => setFlag('qna_questions', q.id, { pinned: !q.pinned }, q))}>{q.pinned ? 'Unpin' : 'Pin to top'}</button>}
                <button onClick={() => run(() => setFlag('qna_questions', q.id, { visibility: !q.visibility }, q))}>{q.visibility ? 'Hide' : 'Show'}</button>
                <button onClick={() => setHist(true)}>History</button>
                <button className="danger" onClick={() => { if (confirm('Delete this question and its answers? Follow-ups stay, unlinked.')) run(async () => { await deleteQuestion(q); if (depth === 0) nav('/qna'); }); }}>Delete</button>
              </div></details>
            )}
          </div>
          <RichTextView doc={q.description} className="qn-rich mq-rich" />
          <LinkButtons links={q.links} />
          <LinkButtons links={q.sources} kind="source" />
          {q.tag_ids.length > 0 && <p className="mq-tags">{q.tag_ids.map((t) => d.tagById[t] && <Link key={t} to={`/qna?tag=${d.tagById[t].slug}`}>#{d.tagById[t].name}</Link>)}</p>}
          <p className="mq-acts">
            {depth === 0 && <CopyBtn plain text={full} label="Copy thread" />}
            <CopyBtn plain text={() => qUrl(q.id)} label="Link" />
            <button className="mq-lk" onClick={() => setSaved(toggleSaved(q.id))}>{saved ? 'Saved' : 'Save'}</button>
            {depth === 0 && <IdChip plain id={q.id} />}
            {depth > 0 && <Link className="mq-lk" to={`/qna/q/${q.id}`}>Open</Link>}
          </p>
        </header>
      )}

      <div className="mq-replies">
        {depth === 0 && nSub > 1 && <FoldBar />}
        {answers.length === 0 && cmp?.kind !== 'answer' && <p className="mq-empty">{isAdmin ? 'No answer yet.' : 'No answer yet.'}</p>}
        {groups.map(([k, arr]) => (
          <div key={k || '_'} className="mq-grp">
            {multi && <h3 className="mq-fk" style={{ ['--fc' as any]: d.ferkaColor(k) }}><i />{k || 'Unspecified'}</h3>}
            {arr.map(turn)}
          </div>
        ))}
        {(loose.length > 0 || (cmp?.kind === 'follow' && cmp.answerId === null)) && (
          <div className="mq-branch">
            {loose.map((k) => subThread(k))}
            {cmp?.kind === 'follow' && cmp.answerId === null && followForm(null)}
          </div>
        )}
        {cmp?.kind === 'answer' && <AnswerForm data={d} question={q} onClose={() => setCmp(null)} onSaved={done} />}
        {isAdmin && !cmp && <p className="mq-admin"><button className="mq-lk" onClick={() => setCmp({ kind: 'answer' })}>+ Add answer</button><button className="mq-lk" onClick={() => setCmp({ kind: 'follow', answerId: null })}>+ Ask follow-up</button></p>}
      </div>
      {hist && <HistoryModal entity="question" id={q.id} onClose={() => setHist(false)} />}
    </section>
  );
}

export default function QnaQuestion() {
  const { id = '' } = useParams();
  const { isAdmin } = useAdmin();
  const d = useQna();
  const q = d.questions.find((x) => x.id === id) || null;
  const [fold, setFold] = useState<{ mode: 'auto' | 'open' | 'closed'; tick: number }>({ mode: 'auto', tick: 0 });
  useEffect(() => { if (location.hash.startsWith('#a-')) setFold((f) => ({ mode: 'open', tick: f.tick + 1 })); }, [id]);
  useEffect(() => { if (!d.loading && location.hash.startsWith('#a-')) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' }), 250); }, [d.loading, id]);

  if (d.loading) return <div className="qn-page"><p className="qn-state"><Loader2 size={16} className="spin" /> Loading…</p></div>;
  if (!q || (!q.visibility && !isAdmin)) return <div className="qn-page"><Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Not found' }]} /><p className="qn-state">This question was not found. <Link to="/qna">Back to all questions</Link></p></div>;

  const chain: QQuestion[] = []; { let c: QQuestion | undefined = q; const seen = new Set<string>(); while (c?.parent_id && !seen.has(c.id)) { seen.add(c.id); c = d.questions.find((x) => x.id === c!.parent_id); if (c && c.id !== q.id && !chain.includes(c)) chain.unshift(c); } }
  const root = chain[0] || q;
  const topic = d.topicById[root.topic_id || ''];
  const short = (s: string) => (s.length > 44 ? s.slice(0, 44) + '…' : s);
  return (
    <div className="qn-page qt-page">
      <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, ...(topic ? [{ to: `/qna?topic=${topic.slug}`, label: topic.name }] : []), ...chain.map((c) => ({ to: `/qna/q/${c.id}`, label: short(c.title) })), { label: short(q.title) }]} />
      {chain.length > 0 && (
        <aside className="qt-trail" aria-label="Conversation so far">
          <p><GitBranch size={14} /> This is a follow-up in a conversation</p>
          <ol>{chain.map((c) => <li key={c.id}><Link to={`/qna/q/${c.id}`}>{c.title}</Link></li>)}<li aria-current="step"><b>{q.title}</b></li></ol>
          <Link className="qn-btn" to={`/qna/q/${root.id}`}>Read the whole conversation <ArrowUpRight size={12} /></Link>
        </aside>
      )}
      <FoldSetCtx.Provider value={(m) => setFold((f) => ({ mode: m, tick: f.tick + 1 }))}><FoldCtx.Provider value={fold}><Thread key={q.id} q={q} d={d} depth={0} isAdmin={isAdmin} reload={d.reload} /></FoldCtx.Provider></FoldSetCtx.Provider>
    </div>
  );
}
