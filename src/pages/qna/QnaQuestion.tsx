import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, Plus, CornerDownRight, Pencil, Bookmark, BookmarkCheck, Pin, Download, Copy, Paperclip, ListTree, Library, ArrowUp, StickyNote, FileText, Link2, Hash } from 'lucide-react';
import { useAdmin, useTrackView } from '../../lib/context';
import { RichTextView, copyToClipboard } from '../../lib/richtext';
import { QAnswer, QNote, QPerson, QPlanned, QQuestion, deleteQuestion, qUrl, savedQuestions, saveNote, savePlanned, setFlag, setImportance, toggleSaved } from '../../lib/qna';
import { Crumbs, AvatarStack, Clamp, Importance, LinkButtons, fmtDate, useQna } from './parts';
import { AnswerForm, ParentCtx, QuestionForm } from './QnaForms';
import { aiPrompt, download, fileSlug, threadJson, threadMarkdown, threadText, threadUrls } from './aiContext';
import { AiBox, AskAiButton } from './Ai';
import { AnswerBlock, Branch, FollowUp, HistoryModal, MoreMenu, ThreadCtx, ThreadCtxT, pathTo, plural, run, sortAnswers, useCounts } from './Thread';
import { AttachmentsPanel, Drawer, Outline, SourcesPanel, useCurrentAnswer, useMedia, useSourceList } from './Rails';
import { PlannedFollowups, refreshPlanned } from './Planned';
import { NotesHotkey, QuestionNotes, openNoteCapture, refreshNotes } from './Notes';

type Composer = { kind: 'follow'; parent: ParentCtx; preset?: Partial<QQuestion>; planned?: QPlanned; note?: QNote } | null;

export default function QnaQuestion() {
  const { id = '' } = useParams();
  useTrackView('site', id ? `qna:${id}` : null);
  const { isAdmin } = useAdmin();
  const nav = useNavigate();
  const d = useQna();
  const q = d.questions.find((x) => x.id === id) || null;
  const [cmp, setCmp] = useState<null | 'answer' | 'edit'>(null);
  const [follow, setFollow] = useState<Composer>(null);
  const [ai, setAi] = useState(false);
  const [hist, setHist] = useState(false);
  const [saved, setSaved] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [fold, setFold] = useState<{ v: number; all: boolean | null }>({ v: 0, all: null });
  const [drawer, setDrawer] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const wide = useMedia('(min-width: 1200px)');
  const ansHead = useRef<HTMLDivElement>(null);
  const [pastHead, setPastHead] = useState(false);

  useEffect(() => { setSaved(savedQuestions().includes(id)); setCmp(null); setFollow(null); setAi(false); setFold({ v: 0, all: null }); setDrawer(null); }, [id]);
  // deep link: #a-<answer> or #q-<follow-up>
  useEffect(() => {
    if (d.loading) return;
    const fromHash = () => { const h = location.hash.slice(1); const m = h.match(/^[aq]-(.+)$/); setTarget(m ? m[1] : null); if (m) setTimeout(() => scrollToId(h), 350); };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [d.loading, id]); // eslint-disable-line
  useEffect(() => { if (!ansHead.current || typeof IntersectionObserver === 'undefined') return; const io = new IntersectionObserver(([e]) => setPastHead(!e.isIntersecting && e.boundingClientRect.top < 0)); io.observe(ansHead.current); return () => io.disconnect(); }, [q?.id, d.loading]);

  const scrollToId = (elId: string) => {
    const el = elId === 'top' ? document.querySelector('.mq-qh') : document.getElementById(elId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: window.innerWidth < 768 ? 'center' : 'start' });
    // mark the target until the reader clicks or scrolls on
    document.querySelectorAll('.mq-target').forEach((x) => x.classList.remove('mq-target'));
    el.classList.add('mq-target');
    const clear = () => { el.classList.remove('mq-target'); window.removeEventListener('pointerdown', clear); window.removeEventListener('wheel', clear); window.removeEventListener('touchmove', clear); };
    setTimeout(() => { window.addEventListener('pointerdown', clear, { once: true }); window.addEventListener('wheel', clear, { once: true }); window.addEventListener('touchmove', clear, { once: true }); }, 1200);
  };
  /** Jump to an answer / question anywhere in the thread: unfold its path first, then scroll. */
  const jump = useCallback((anchorOrId: string) => {
    setDrawer(null);
    if (anchorOrId === 'top') { setTimeout(() => scrollToId('top'), 60); return; }
    const raw = anchorOrId.replace(/^[aq]-/, '');
    setTarget(raw);
    const isAnswer = d.answers.some((a) => a.id === raw);
    const elId = `${isAnswer ? 'a' : 'q'}-${raw}`;
    history.replaceState(null, '', `#${elId}`);
    setTimeout(() => scrollToId(elId), 120);
  }, [d.answers]);

  const path = useMemo(() => pathTo(d, target), [d, target]);
  const counts = useCounts(d, isAdmin);
  const answers = useMemo(() => (q ? sortAnswers(d.answers.filter((a) => a.question_id === q.id && (a.visibility || isAdmin))) : []), [d.answers, q, isAdmin]);
  const groups = useMemo(() => { const m = new Map<string, QAnswer[]>(); answers.forEach((a) => { const k = d.ferkaOf(a); (m.get(k) || m.set(k, []).get(k)!).push(a); }); return [...m.entries()]; }, [answers, d]);
  const sources = useSourceList(q || ({ id: '', links: [], sources: [] } as any), d, isAdmin);
  const ordered = useMemo(() => groups.flatMap(([, arr]) => arr), [groups]);   // on-screen order (grouped by ferka)
  const current = useCurrentAnswer(ordered.map((a) => a.id));

  const onFollow = useCallback((qq: QQuestion, a: QAnswer) => setFollow({ kind: 'follow', parent: { question: qq, answer: a, person: a.person_id ? d.personById[a.person_id] : null } }), [d.personById]);
  const closeFollow = () => setFollow(null);
  const followDone = async (nq: QQuestion) => {
    const f = follow; setFollow(null);
    if (f?.planned) { try { await savePlanned({ ...f.planned, asked_id: nq.id, done_at: new Date().toISOString() }); await refreshPlanned(); } catch { /* ignore */ } }
    if (f?.note) { try { await saveNote({ ...f.note, status: 'used' }); await refreshNotes(); } catch { /* ignore */ } }
    await d.reload(); setTimeout(() => jump(nq.id), 200);
  };
  const followForm = follow && <QuestionForm key={(follow.parent.answer?.id || 'q') + (follow.preset?.title || '')} data={d} parent={follow.parent} preset={follow.preset} onClose={closeFollow} onSaved={followDone} />;

  if (d.loading) return <div className="qn-page qt-page"><p className="qn-state"><Loader2 size={16} className="spin" /> Loading…</p></div>;
  if (!q || (!q.visibility && !isAdmin)) return <div className="qn-page qt-page"><Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Not found' }]} /><p className="qn-state">This question was not found. <Link to="/qna">Back to all questions</Link></p></div>;

  const reload = d.reload;
  const done = async () => { setCmp(null); await reload(); };
  const vis = (x: { visibility: boolean }) => x.visibility || isAdmin;
  const kids = (d.kids[q.id] || []).filter(vis);
  const nFollow = counts.ofQ(q.id).fu;
  const ansIds = new Set(answers.map((a) => a.id));
  const loose = kids.filter((k) => !k.parent_answer_id || !ansIds.has(k.parent_answer_id));
  const topic = d.topicById[q.topic_id || ''];
  const parent = q.parent_id ? d.questions.find((x) => x.id === q.parent_id) : null;
  const root = d.rootOf(q);
  const askedTo = q.asked_to.map((pid) => d.personById[pid]).filter(Boolean) as QPerson[];
  const answerers = [...new Map(answers.filter((a) => a.person_id && d.personById[a.person_id]).map((a) => [a.person_id!, { p: d.personById[a.person_id!], a }])).values()];
  const multi = groups.length > 1;
  const short = (s: string) => (s.length > 44 ? s.slice(0, 44) + '…' : s);
  const atts = q.attachments || [];
  const u = threadUrls(q.id);
  const fu = (a: QAnswer) => counts.ofAnswer(a).fu;

  const ctx: ThreadCtxT = { d, isAdmin, reload, path, fold, jump, onFollow, composer: followForm, composerFor: follow?.parent.answer?.id || null };
  const askPlanned = (p: QPlanned) => {
    const byPerson = p.person_id ? [...answers].reverse().find((a) => a.person_id === p.person_id) : null;
    const a = byPerson || null;
    setFollow({ kind: 'follow', parent: { question: q, answer: a, person: a?.person_id ? d.personById[a.person_id] : p.person_id ? d.personById[p.person_id] : null }, preset: { title: p.title, ...(p.person_id && !a ? { asked_to: [p.person_id] } : {}) }, planned: p });
    if (!a) setTimeout(() => document.querySelector('.mq-admin')?.scrollIntoView({ block: 'center' }), 50);
  };
  const noteFollow = (n: QNote) => setFollow({ kind: 'follow', parent: { question: q, answer: null, person: null }, preset: { title: n.body.trim().split('\n')[0].slice(0, 140) }, note: n });

  const meta: React.ReactNode[] = [
    <span key="d">Asked {fmtDate(q.created_at)}</span>,
    <span key="n" className={answers.length ? '' : 'mq-unans'}>{answers.length ? plural(answers.length, 'answer') : 'Not answered yet'}</span>,
    nFollow > 0 ? <span key="f">{plural(nFollow, 'follow-up')}</span> : null,
    fmtDate(q.updated_at) !== fmtDate(q.created_at) ? <span key="u">Updated {fmtDate(q.updated_at)}</span> : null,
    q.importance ? <Importance key="i" value={q.importance} /> : null,
    !q.visibility ? <em key="h">hidden</em> : null,
  ].filter(Boolean);

  const copyLink = async () => { const t = qUrl(q.id); if (!(await copyToClipboard(t))) window.prompt('Copy:', t); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 1600); };
  const copyThread = async () => { const t = threadText(q, d, isAdmin); if (!(await copyToClipboard(t))) window.prompt('Copy:', t); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  const name = fileSlug(q.title);
  const attPanel = <AttachmentsPanel q={q} isAdmin={isAdmin} reload={reload} />;
  const outline = <Outline answers={ordered} d={d} current={current} onJump={jump} fuCount={fu} />;
  const srcPanel = <SourcesPanel items={sources} onJump={jump} />;
  const showLeft = atts.length > 0 || isAdmin;

  return (
    <ThreadCtx.Provider value={ctx}>
      <div className="qn-page qt-page qt-wide">
        <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, ...(topic ? [{ to: `/qna?topic=${topic.slug}`, label: topic.name }] : []), ...(parent ? [{ to: `/qna/q/${root.id}`, label: short(root.title) }] : []), { label: short(q.title) }]} />
        <div className="mq-layout">
          <aside className="mq-rail mq-rail--l" aria-label="Attachments">
            {wide && showLeft && <div className="mq-rail__in"><h3 className="mq-rail__h"><Paperclip size={13} aria-hidden="true" /> Attachments <small>{atts.length || ''}</small></h3><p className="mq-rail__sub">Supporting material, not sources</p>{attPanel}</div>}
          </aside>

          <article className="mq-doc">
            {cmp === 'edit' ? <QuestionForm data={d} q={q} onClose={() => setCmp(null)} onSaved={done} /> : (
              <header className={`mq-qh${q.pinned ? ' is-pinned' : ''}`} id="top">
                {parent && <p className="mq-trail"><CornerDownRight size={13} aria-hidden="true" /> Follow-up to <Link to={`/qna/q/${parent.id}`}>{short(parent.title)}</Link>{root.id !== parent.id && <> · <Link to={`/qna/q/${root.id}`}>whole conversation</Link></>}</p>}
                <p className="mq-kicker">{q.pinned && <Pin size={12} className="mq-pin" aria-label="Pinned question" />}Question{topic && <> · <Link to={`/qna?topic=${topic.slug}`}>{topic.name}</Link></>}</p>
                <h1>{q.title}</h1>
                <p className="mq-meta">{meta.map((m, i) => <React.Fragment key={i}>{i > 0 && <i aria-hidden="true"> · </i>}{m}</React.Fragment>)}</p>
                {askedTo.length > 0 && <p className="mq-askedto">Asked to <AvatarStack people={askedTo} size={20} /><span>{askedTo.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<Link to={`/qna/p/${p.slug}`}>{p.name}</Link></React.Fragment>)}</span></p>}
                {q.description && <Clamp lines={6} className="mq-desc"><RichTextView doc={q.description} className="qn-rich mq-rich" /></Clamp>}
                <LinkButtons links={q.links} />
                <LinkButtons links={q.sources} kind="source" />
                {q.tag_ids.length > 0 && <p className="mq-tags">{q.tag_ids.map((t) => d.tagById[t] && <Link key={t} to={`/qna?tag=${d.tagById[t].slug}`}>#{d.tagById[t].name}</Link>)}</p>}
                <div className="mq-acts" role="toolbar" aria-label="Question actions">
                  <AskAiButton on={ai} onClick={() => setAi(!ai)} />
                  <button type="button" className="mq-lk" onClick={copyLink} title="Copy link to this question"><Link2 size={14} aria-hidden="true" /> {linkCopied ? 'Copied' : <><span className="mq-lbl-long">Copy link</span><span className="mq-lbl-short">Link</span></>}</button>
                  <button type="button" className="mq-lk" onClick={() => setSaved(toggleSaved(q.id))} aria-pressed={saved}>{saved ? <><BookmarkCheck size={14} aria-hidden="true" /> Saved</> : <><Bookmark size={14} aria-hidden="true" /> Save</>}</button>
                  <details className="qn-menu mq-exp">
                    <summary className="mq-lk"><Download size={14} aria-hidden="true" /> Export</summary>
                    <div className="qn-menu__box">
                      <button onClick={copyThread}><Copy size={13} /> {copied ? 'Copied' : 'Copy whole thread'}</button>
                      <button onClick={() => download(`${name}.md`, threadMarkdown(q, d, isAdmin), 'text/markdown;charset=utf-8')}><FileText size={13} /> Download .md</button>
                      <button onClick={() => download(`${name}.json`, JSON.stringify(threadJson(q, d, isAdmin), null, 2), 'application/json')}><FileText size={13} /> Download .json</button>
                      <a href={u.txt} target="_blank" rel="noopener noreferrer"><FileText size={13} /> Open as text (.txt)</a>
                    </div>
                  </details>
                  <MoreMenu label="More actions for this question">
                    {!wide && <button onClick={() => setDrawer('sources')}><Library size={13} aria-hidden="true" /> All sources <small className="mq-menu-n">{sources.length}</small></button>}
                    {!wide && (atts.length > 0 || isAdmin) && <button onClick={() => setDrawer('att')}><Paperclip size={13} aria-hidden="true" /> All attachments <small className="mq-menu-n">{atts.length}</small></button>}
                    {!wide && answers.length > 1 && <button onClick={() => setDrawer('outline')}><ListTree size={13} aria-hidden="true" /> Thread outline</button>}
                    <button onClick={async () => { if (!(await copyToClipboard(q.id))) window.prompt('Question ID:', q.id); }}><Hash size={13} aria-hidden="true" /> Copy question ID</button>
                    {isAdmin && <>
                      <span className="mq-menu-sep" role="separator">Admin</span>
                      <button onClick={() => setFollow({ kind: 'follow', parent: { question: q, answer: null, person: null } })}>Add follow-up (not tied to an answer)</button>
                      {!q.parent_id && <button onClick={() => run(() => setFlag('qna_questions', q.id, { pinned: !q.pinned }, q), reload)}>{q.pinned ? 'Unpin' : 'Pin to top of list'}</button>}
                      {q.parent_id && <button onClick={() => run(() => setFlag('qna_questions', q.id, { is_main: !q.is_main }, q), reload)}>{q.is_main ? 'Remove from main list' : 'Also list as main question'}</button>}
                      <button onClick={() => run(() => setFlag('qna_questions', q.id, { visibility: !q.visibility }, q), reload)}>{q.visibility ? 'Hide question' : 'Show question'}</button>
                      <Link to="/qna/notes">All notes</Link>
                      <button onClick={() => setHist(true)}>History</button>
                      <button className="danger" onClick={() => { if (confirm('Delete this question and its answers? Follow-ups stay, unlinked.')) run(() => deleteQuestion(q), () => nav('/qna')); }}>Delete question</button>
                    </>}
                  </MoreMenu>
                </div>
                {ai && <AiBox title="Ask an AI about this thread" intro="An AI will help you understand what is going on in this question: who said what, from which ferka, where they agree or differ, and what is still open. Write your request; the copied prompt links the whole thread so an AI with web access can read it."
                  placeholder="e.g. Compare the Sunni and Shia answers in simple Bengali" onClose={() => setAi(false)} build={(p, full) => aiPrompt(p, q, d, isAdmin, full)}
                  links={[{ label: 'thread.txt', href: u.txt }, { label: '.md', href: u.md }, { label: '.json', href: u.json }]} />}
              </header>
            )}

            {isAdmin && cmp !== 'edit' && (
              <>
                <div className="mq-admin" role="toolbar" aria-label="Admin">
                  <button className="mq-abtn mq-abtn--main" onClick={() => setCmp('answer')}><Plus size={14} /> Add answer</button>
                  <button className="mq-abtn" onClick={() => setCmp('edit')}><Pencil size={13} /> Edit question</button>
                  <label className="mq-abtn mq-imp-set">Importance
                    <select value={q.importance || ''} onChange={(e) => run(() => setImportance(q, e.target.value ? +e.target.value : null), reload)} aria-label="Importance">
                      <option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <button className="mq-abtn" onClick={openNoteCapture} title="Quick note (N)"><StickyNote size={13} /> Note</button>
                </div>
                <PlannedFollowups q={q} d={d} onAsk={askPlanned} />
                <QuestionNotes q={q} onFollow={noteFollow} />
                <NotesHotkey questionId={q.id} questionTitle={q.title} />
              </>
            )}
            {cmp === 'answer' && <AnswerForm data={d} question={q} onClose={() => setCmp(null)} onSaved={done} />}
            {follow && !follow.parent.answer && followForm}

            <section className="mq-answers" aria-label="Answers">
              <div className="mq-ans-head" ref={ansHead}>
                <h2>{answers.length ? plural(answers.length, 'Answer') : 'Answers'}{nFollow >= 6 && <span className="mq-foldall"><button onClick={() => setFold({ v: fold.v + 1, all: true })}>Open all follow-ups</button> · <button onClick={() => setFold({ v: fold.v + 1, all: false })}>Close all</button></span>}</h2>
                {answerers.length > 0 && (
                  <p className="mq-by">
                    <AvatarStack people={answerers.map((x) => x.p)} size={24} />
                    <span>{answerers.map(({ p, a }, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<a href={`#a-${a.id}`} onClick={(e) => { e.preventDefault(); jump(a.id); }}>{p.name}</a>{!multi && d.ferkaOf(a) && <small> ({d.ferkaOf(a)})</small>}</React.Fragment>)}</span>
                  </p>
                )}
              </div>
              {multi && <p className="mq-jump">Answers from: {groups.map(([k, arr], i) => <React.Fragment key={k || '_'}>{i > 0 && <span aria-hidden="true"> · </span>}<a href={`#fk-${i}`} style={{ ['--fc' as any]: d.ferkaColor(k) }} onClick={(e) => { e.preventDefault(); document.getElementById(`fk-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}><i />{k || 'Other'} ({arr.length})</a></React.Fragment>)}</p>}

              {answers.length === 0 && <p className="mq-empty">No answer yet.{isAdmin && <> <button className="mq-lk" onClick={() => setCmp('answer')}>Add the first answer</button></>}</p>}
              {groups.map(([k, arr], gi) => (
                <div key={k || '_'} className="mq-grp">
                  {multi && <h3 className="mq-fk" id={`fk-${gi}`} style={{ ['--fc' as any]: d.ferkaColor(k) }}><i />{k || 'Other'} <small>· {plural(arr.length, 'answer')}</small></h3>}
                  {arr.map((a) => (
                    <AnswerBlock key={a.id} a={a} q={q} showFerka={!multi}>
                      <Branch items={kids.filter((x) => x.parent_answer_id === a.id)} depth={1} answer={a} />
                      {follow?.parent.answer?.id === a.id && followForm}
                    </AnswerBlock>
                  ))}
                </div>
              ))}
              {loose.length > 0 && <div className="mq-loose"><Branch items={loose} depth={1} /></div>}
            </section>

            {!ai && answers.length > 0 && <p className="mq-end"><AskAiButton label="Ask an AI about this whole thread" onClick={() => { setAi(true); setTimeout(() => document.querySelector('.mq-ai')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }} /></p>}
          </article>

          <aside className="mq-rail mq-rail--r" aria-label="In this thread and sources">
            {wide && <div className="mq-rail__in">
              {answers.length > 1 && <><h3 className="mq-rail__h"><ListTree size={13} aria-hidden="true" /> In this thread</h3>{outline}</>}
              <h3 className="mq-rail__h"><Library size={13} aria-hidden="true" /> Sources &amp; links <small>{sources.length || ''}</small></h3>
              {srcPanel}
            </div>}
          </aside>
        </div>

        {!wide && pastHead && <div className="mq-tbar-space" aria-hidden="true" />}
        {!wide && pastHead && (
          <div className="mq-tbar" role="navigation" aria-label="Thread">
            {answers.length > 1 && <button onClick={() => setDrawer('outline')}><ListTree size={14} aria-hidden="true" /> {current ? (() => { const i = ordered.findIndex((a) => a.id === current); const p = ordered[i]?.person_id ? d.personById[ordered[i].person_id!] : null; return <span>Answer {i + 1} of {answers.length}{p ? ` · ${p.name}` : ''}</span>; })() : 'Outline'}</button>}
            <button onClick={() => setDrawer('sources')} aria-label={`Sources (${sources.length})`}><Library size={14} aria-hidden="true" /> <small>Sources</small> {sources.length}</button>
            {(atts.length > 0 || isAdmin) && <button onClick={() => setDrawer('att')} aria-label={`Attachments (${atts.length})`}><Paperclip size={14} aria-hidden="true" /> {atts.length}</button>}
            <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to top"><ArrowUp size={14} /></button>
          </div>
        )}
        <Drawer open={!!drawer} onClose={() => setDrawer(null)} tab={drawer || 'sources'} setTab={setDrawer}
          tabs={[...(answers.length > 1 ? [{ id: 'outline', label: 'Outline', Icon: ListTree }] : []), { id: 'sources', label: 'Sources & links', count: sources.length, Icon: Library }, ...((atts.length > 0 || isAdmin) ? [{ id: 'att', label: 'Attachments', count: atts.length, Icon: Paperclip }] : [])]}>
          {drawer === 'outline' ? outline : drawer === 'att' ? <><p className="mq-rail__sub">Supporting material, not sources</p>{attPanel}</> : srcPanel}
        </Drawer>
        {hist && <HistoryModal entity="question" id={q.id} onClose={() => setHist(false)} />}
      </div>
    </ThreadCtx.Provider>
  );
}
