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

function FoldBar({ n }: { n: number }) {
  const set = useContext(FoldSetCtx);
  return (
    <div className="qt-foldbar"><span><GitBranch size={13} /> {n} follow-up{n > 1 ? 's' : ''} in this conversation</span>
      <button className="qn-btn" onClick={() => set('open')}><ChevronsUpDown size={13} /> Expand all</button>
      <button className="qn-btn" onClick={() => set('closed')}><ChevronsDownUp size={13} /> Collapse all</button></div>
  );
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
  const st = d.stats[`answer:${a.id}`];
  const [hist, setHist] = useState(false);
  const url = `${qUrl(q.id)}#a-${a.id}`;
  const desig = a.meta?.designation || p?.designation; const ferka = d.ferkaOf(a); const fc = d.ferkaColor(ferka);
  const text = () => `Question: ${q.title}\n\nAnswer${p ? ` by ${p.name}${desig ? `, ${desig}` : ''}${ferka ? ` (${ferka})` : ''}` : ''}:\n${docToMarkdown(a.content)}\n\nQuestion ID: ${q.id}\nAnswer ID: ${a.id}\nLink: ${url}`;
  const run = async (fn: () => Promise<any>) => { try { await fn(); onChanged(); } catch (e: any) { alert(e?.message || 'Action failed. Are you logged in?'); } };
  return (
    <article id={`a-${a.id}`} className={`qt-a${a.visibility ? '' : ' is-hidden'}`} style={{ ['--fc' as any]: fc }}>
      <div className="qt-a__rail">{p ? <Link to={`/qna/p/${p.slug}`} aria-label={p.name}><Avatar p={p} size={38} /></Link> : <Avatar size={38} />}</div>
      <div className="qt-a__main">
        <header>
          {p ? <Link to={`/qna/p/${p.slug}`} className="qt-name">{p.name}</Link> : <b className="qt-name">Unknown</b>}
          {desig && <span className="qt-desig">{desig}</span>}
          {ferka ? <span className="qt-ferka" title="Ferka / school of thought"><i />{ferka}</span> : null}
          {a.pinned && <span className="qn-pill qn-pill--pin"><Pin size={11} /> Pinned</span>}
          {!a.visibility && <span className="qn-pill"><EyeOff size={11} /> Hidden</span>}
          <span className="qn-date">{[a.meta?.medium, a.meta?.answered_on ? fmtDate(a.meta.answered_on) : fmtDate(a.created_at)].filter(Boolean).join(' · ')}</span>
        </header>
        <RichTextView doc={a.content} className="qn-rich" />
        <LinkButtons links={a.sources} kind="source" />
        <footer>
          <Stars id={a.id} type="answer" value={st?.average} votes={st?.votes} onRated={d.reload} />
          <span className="qn-grow" />
          <CopyBtn text={text} label="Copy" />
          <CopyBtn text={url} label="Link" icon={<Link2 size={13} />} done="Copied" />
          {isAdmin && <>
            <button className="qn-btn qn-btn--ghost" onClick={onFollow}><CornerDownRight size={13} /> Follow-up</button>
            <details className="qn-menu"><summary aria-label="More actions"><MoreHorizontal size={16} /></summary><div className="qn-menu__box">
              <button onClick={() => setHist(true)}><History size={14} /> History</button>
              <button onClick={() => run(() => setFlag('qna_answers', a.id, { pinned: !a.pinned }, a))}><Pin size={14} /> {a.pinned ? 'Unpin' : 'Pin first'}</button>
              <button onClick={() => run(() => setFlag('qna_answers', a.id, { visibility: !a.visibility }, a))}>{a.visibility ? <EyeOff size={14} /> : <Eye size={14} />} {a.visibility ? 'Hide' : 'Show'}</button>
              <button onClick={onEdit}><Pencil size={14} /> Edit</button>
              <button className="danger" onClick={() => { if (confirm('Delete this answer?')) run(() => deleteAnswer(a)); }}><Trash2 size={14} /> Delete</button>
            </div></details>
          </>}
        </footer>
      </div>
      {hist && <HistoryModal entity="answer" id={a.id} onClose={() => setHist(false)} />}
    </article>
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

  if (depth > 0 && !open) {
    return (
      <section className="qt qt--fold" id={`q-${q.id}`}>
        <button className="qt-fold" onClick={() => setOpen(true)} aria-expanded={false}>
          <ChevronRight size={16} aria-hidden="true" /><GitBranch size={13} aria-hidden="true" />
          <span className="qt-fold__t">{q.title}</span>
          <small>{answers.length} {answers.length === 1 ? 'answer' : 'answers'}{nSub > 0 ? ` · ${nSub} follow-up${nSub > 1 ? 's' : ''}` : ''}</small>
        </button>
      </section>
    );
  }
  const turn = (a: QAnswer) => (
    <div key={a.id} className="qt-turn">
      {cmp?.kind === 'edit-a' && cmp.id === a.id
        ? <AnswerForm data={d} question={q} a={a} onClose={() => setCmp(null)} onSaved={done} />
        : <AnswerBlock a={a} d={d} q={q} isAdmin={isAdmin} onChanged={reload} onFollow={() => setCmp({ kind: 'follow', answerId: a.id })} onEdit={() => setCmp({ kind: 'edit-a', id: a.id })} />}
      {(under(a.id).length > 0 || (cmp?.kind === 'follow' && cmp.answerId === a.id)) && (
        <div className="qt-branch">
          {under(a.id).map((k, i, arr) => depth + 1 >= MAX_DEPTH
            ? <Link key={k.id} className="qt-more" to={`/qna/q/${k.id}`}><GitBranch size={13} /> Follow-up: {k.title} <ArrowUpRight size={12} /></Link>
            : <Thread key={k.id} q={k} d={d} depth={depth + 1} isAdmin={isAdmin} reload={reload} startOpen={depth === 0 && arr.length <= 2} />)}
          {cmp?.kind === 'follow' && cmp.answerId === a.id && followForm(a.id)}
        </div>
      )}
    </div>
  );

  return (
    <section className={`qt qt--d${Math.min(depth, 3)}`} id={depth ? `q-${q.id}` : undefined}>
      {cmp?.kind === 'edit-q' ? <QuestionForm data={d} q={q} onClose={() => setCmp(null)} onSaved={done} /> : (
        <header className="qt-q">
          {depth > 0 && <p className="qt-chain"><GitBranch size={13} aria-hidden="true" /> Follow-up{askedTo.length > 0 && <> to {askedTo.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<Link to={`/qna/p/${p.slug}`}>{p.name}</Link></React.Fragment>)}</>}{!q.is_main && isAdmin && <span className="qn-pill">Chained only</span>}<button className="qt-collapse" onClick={() => setOpen(false)} aria-expanded aria-label="Collapse this follow-up"><ChevronDown size={15} /> Collapse</button></p>}
          <div className="qn-card__top">
            {q.pinned && <span className="qn-pill qn-pill--pin"><Pin size={11} /> Pinned</span>}
            {!q.visibility && <span className="qn-pill"><EyeOff size={11} /> Hidden</span>}
            {depth === 0 && topic && <Link className="qn-pill qn-pill--topic" to={`/qna?topic=${topic.slug}`}>{topic.name}</Link>}
            {depth === 0 && askedTo.length > 0 && <span className="qt-asked">Asked to {askedTo.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<Link to={`/qna/p/${p.slug}`}>{p.name}</Link></React.Fragment>)}</span>}
            <span className="qn-date">{fmtDate(q.created_at)}{q.updated_at !== q.created_at && depth === 0 ? ` · updated ${fmtDate(q.updated_at)}` : ''}</span>
          </div>
          {depth === 0 ? <h1>{q.title}</h1> : <h3><Link to={`/qna/q/${q.id}`}>{q.title}</Link></h3>}
          <RichTextView doc={q.description} className="qn-rich" />
          <LinkButtons links={q.links} />
          <LinkButtons links={q.sources} kind="source" />
          {q.tag_ids.length > 0 && <div className="qn-tags">{q.tag_ids.map((t) => d.tagById[t] && <Link key={t} className="qn-tag" to={`/qna?tag=${d.tagById[t].slug}`}>#{d.tagById[t].name}</Link>)}</div>}
          <div className="qn-qbar">
            {depth === 0 && <Stars id={q.id} type="question" value={st?.average} votes={st?.votes} onRated={reload} />}
            <span className="qn-grow" />
            {depth === 0 && <><IdChip id={q.id} /><CopyBtn text={full} label="Copy thread" /></>}
            <CopyBtn text={() => qUrl(q.id)} label="Link" icon={<Link2 size={13} />} />
            <button className="qn-btn" onClick={() => setSaved(toggleSaved(q.id))}>{saved ? <BookmarkCheck size={13} /> : <Bookmark size={13} />} {saved ? 'Saved' : 'Save'}</button>
            {depth > 0 && <Link className="qn-btn" to={`/qna/q/${q.id}`}>Open <ArrowUpRight size={12} /></Link>}
            {isAdmin && <>
              {depth > 0 && <button className={`qn-btn${q.is_main ? ' on' : ''}`} title="Toggle: list this follow-up as a main question" onClick={() => run(() => setFlag('qna_questions', q.id, { is_main: !q.is_main }, q))}><ListPlus size={13} /> {q.is_main ? 'Main question' : 'List as main'}</button>}
              <details className="qn-menu"><summary aria-label="More actions"><MoreHorizontal size={16} /></summary><div className="qn-menu__box">
                <button onClick={() => setHist(true)}><History size={14} /> History</button>
                {depth === 0 && <button onClick={() => run(() => setFlag('qna_questions', q.id, { pinned: !q.pinned }, q))}><Pin size={14} /> {q.pinned ? 'Unpin' : 'Pin to top'}</button>}
                <button onClick={() => run(() => setFlag('qna_questions', q.id, { visibility: !q.visibility }, q))}>{q.visibility ? <EyeOff size={14} /> : <Eye size={14} />} {q.visibility ? 'Hide' : 'Show'}</button>
                <button onClick={() => setCmp({ kind: 'edit-q' })}><Pencil size={14} /> Edit</button>
                <button className="danger" onClick={() => { if (confirm('Delete this question and its answers? Follow-ups stay, unlinked.')) run(async () => { await deleteQuestion(q); if (depth === 0) nav('/qna'); }); }}><Trash2 size={14} /> Delete</button>
              </div></details>
            </>}
          </div>
        </header>
      )}

      <div className="qt-replies">
        {depth === 0 && nSub > 0 && <FoldBar n={nSub} />}
        {answers.length === 0 && cmp?.kind !== 'answer' && <p className="qt-empty">{isAdmin ? 'No answer yet.' : 'Awaiting a reply.'}</p>}
        {multi && (
          <div className="qt-ftabs" role="tablist" aria-label="Filter answers by ferka">
            <button role="tab" aria-selected={!fsel} className={!fsel ? 'on' : ''} onClick={() => setFsel('')}>All <b>{answers.length}</b></button>
            {groups.map(([k, arr]) => <button key={k || '_'} role="tab" aria-selected={fsel === k} className={fsel === k ? 'on' : ''} style={{ ['--fc' as any]: d.ferkaColor(k) }} onClick={() => setFsel(fsel === k ? '' : k)}><i />{k || 'Unspecified'} <b>{arr.length}</b></button>)}
          </div>
        )}
        {groups.filter(([k]) => !fsel || k === fsel).map(([k, arr]) => (
          <div key={k || '_'} className={`qt-fg${multi ? ' qt-fg--multi' : ''}`} style={{ ['--fc' as any]: d.ferkaColor(k) }}>
            {multi && !fsel && <h3 className="qt-fgroup"><i />{k || 'Unspecified'}<small>{arr.length} {arr.length === 1 ? 'answer' : 'answers'}</small></h3>}
            {arr.map(turn)}
          </div>
        ))}
        {(loose.length > 0 || (cmp?.kind === 'follow' && cmp.answerId === null)) && (
          <div className="qt-branch qt-branch--loose">
            {loose.map((k) => depth + 1 >= MAX_DEPTH
              ? <Link key={k.id} className="qt-more" to={`/qna/q/${k.id}`}><GitBranch size={13} /> Follow-up: {k.title} <ArrowUpRight size={12} /></Link>
              : <Thread key={k.id} q={k} d={d} depth={depth + 1} isAdmin={isAdmin} reload={reload} />)}
            {cmp?.kind === 'follow' && cmp.answerId === null && followForm(null)}
          </div>
        )}
        {cmp?.kind === 'answer' && <AnswerForm data={d} question={q} onClose={() => setCmp(null)} onSaved={done} />}
        {isAdmin && !cmp && (
          <div className="qt-compose">
            <button className="qn-btn qn-btn--primary" onClick={() => setCmp({ kind: 'answer' })}><Plus size={13} /> Add answer</button>
            <button className="qn-btn" onClick={() => setCmp({ kind: 'follow', answerId: null })}><MessageSquarePlus size={13} /> Ask follow-up</button>
          </div>
        )}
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
