import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Plus, MessageCircleQuestion, Quote, Bookmark, X, Loader2, CornerDownRight, Pin, Pencil, Trash2, Check, StickyNote, Users, Save } from 'lucide-react';
import { useAdmin, useTrackView } from '../../lib/context';
import { getSiteSetting, setSiteSetting } from '../../lib/supabase';
import { savedQuestions, saveTopic, saveTag, deleteTopic, deleteTag } from '../../lib/qna';
import { docToPlainText } from '../../lib/richtext';
import { Crumbs, AvatarStack, Importance, fmtDate, useQna } from './parts';
import type { QPerson } from '../../lib/qna';
import { QuestionForm } from './QnaForms';
import type { QnaData } from './parts';
import { AiBox, AskAiButton } from './Ai';
import { aiPromptAll, allUrls } from './aiContext';
import { NotesHotkey, openNoteCapture, useNotes } from './Notes';
import { useCounts } from './Thread';

export interface BannerQuote { text: string; by?: string }
export const DEFAULT_QUOTES: BannerQuote[] = [
  { text: 'ভালো প্রশ্ন জানার অর্ধেক পথ এগিয়ে দেয়।', by: '' },
  { text: 'উত্তর পড়ার আগে প্রশ্নটা ভালো করে বুঝে নিন, তারপর উৎস মিলিয়ে দেখুন।', by: '' },
  { text: 'প্রতিটি উত্তরের নিচে উৎস দেখা যায়, দরকারে মূল জায়গায় গিয়ে মিলিয়ে নিন।', by: '' },
];

function QnaBanner({ isAdmin, onAi }: { isAdmin: boolean; onAi: () => void }) {
  const [quotes, setQuotes] = useState<BannerQuote[]>(DEFAULT_QUOTES);
  const [i, setI] = useState(0);
  const drag = React.useRef<{ x: number; y: number } | null>(null);
  const [edit, setEdit] = useState<BannerQuote[] | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { getSiteSetting('qna_banner').then((v) => { if (Array.isArray(v?.quotes) && v.quotes.length) setQuotes(v.quotes); }); }, []);
  const n = quotes.length;
  const go = (k: number) => setI(((k % n) + n) % n);
  useEffect(() => {
    if (n < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), 7000);
    return () => clearInterval(t);
  }, [n, i]);
  const saveQuotes = async () => { const v = (edit || []).filter((x) => x.text.trim()); try { await setSiteSetting('qna_banner', { quotes: v }); setQuotes(v.length ? v : DEFAULT_QUOTES); setEdit(null); setI(0); setMsg(''); } catch (e: any) { setMsg(e?.message || 'Not saved'); } };
  // swipe (touch or mouse drag) to change the quote; vertical scroll stays untouched
  const down = (e: React.PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY }; };
  const up = (e: React.PointerEvent) => {
    const d0 = drag.current; drag.current = null; if (!d0) return;
    const dx = e.clientX - d0.x, dy = e.clientY - d0.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) go(i + (dx < 0 ? 1 : -1));
  };
  return (
    <header className="qn-banner">
      <div className="qn-banner__in">
        <p className="qn-eyebrow"><MessageCircleQuestion size={14} aria-hidden="true" /> Questions and answers</p>
        <h1>QnA</h1>
        {/* Every quote is laid out in the same grid cell, so the box is always as tall as the longest
            quote: changing quotes never makes the page jump up or down. */}
        <div className="qn-quote qn-quote--stack" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { drag.current = null; }} aria-roledescription="carousel" aria-label="Quotes, swipe to change">
          {quotes.map((x, k) => (
            <figure key={k} className={`qn-quote__slide${k === i % n ? ' is-on' : ''}`} aria-hidden={k !== i % n}>
              <Quote size={16} aria-hidden="true" />
              <div><blockquote>{x.text}</blockquote>{x.by && <figcaption>{x.by}</figcaption>}</div>
            </figure>
          ))}
        </div>
        <div className="qn-banner__act">
          <AskAiButton onClick={onAi} label="Ask AI about all questions" />
          {isAdmin && !edit && <button className="mq-alink mq-alink--mut" onClick={() => setEdit(quotes.map((x) => ({ ...x })))}><Pencil size={12} /> Edit quotes</button>}
          {n > 1 && <span className="qn-dots">{quotes.map((_, k) => <button key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Quote ${k + 1}`} />)}</span>}
        </div>
        {edit && (
          <div className="mq-qedit" aria-label="Edit banner quotes">
            {edit.map((x, k) => <div key={k} className="qn-linkrow"><input value={x.text} placeholder="Quote" aria-label="Quote" onChange={(e) => setEdit(edit.map((y, j) => (j === k ? { ...y, text: e.target.value } : y)))} /><input value={x.by || ''} placeholder="Speaker or source (optional)" aria-label="Speaker" onChange={(e) => setEdit(edit.map((y, j) => (j === k ? { ...y, by: e.target.value } : y)))} /><button className="qn-ic" onClick={() => setEdit(edit.filter((_, j) => j !== k))} aria-label="Remove quote"><Trash2 size={14} /></button></div>)}
            <div className="mq-qedit__act"><button className="mq-alink" onClick={() => setEdit([...edit, { text: '', by: '' }])}><Plus size={13} /> Add quote</button><span className="qn-grow" /><button className="mq-abtn mq-abtn--main" onClick={saveQuotes}><Save size={13} /> Save</button><button className="mq-abtn" onClick={() => setEdit(null)}>Cancel</button>{msg && <span className="qn-err">{msg}</span>}</div>
          </div>
        )}
      </div>
    </header>
  );
}

const PAGE = 25;
const SHORT = 8;

interface Facet { id: string; slug: string; name: string; n: number }

/** Left sidebar: scales to hundreds of topics and tags (search box, counts, collapsed lists, multi-select tags). */
function Sidebar({ d, facets, sel, setP, onClose, isAdmin }: { isAdmin: boolean; d: QnaData; facets: { topics: Facet[]; tags: Facet[]; people: Facet[] }; sel: { topic: string; tags: string[]; person: string; saved: boolean }; setP: (k: string, v: string) => void; onClose?: () => void }) {
  const [f, setF] = useState('');
  const [az, setAz] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const needle = f.trim().toLowerCase();
  const prep = (a: Facet[]) => a.filter((x) => !needle || x.name.toLowerCase().includes(needle)).sort((x, y) => (az ? x.name.localeCompare(y.name) : y.n - x.n || x.name.localeCompare(y.name)));
  const topics = prep(facets.topics), tags = prep(facets.tags), people = prep(facets.people);
  const [ed, setEd] = useState<{ key: string; id: string | null; v: string } | null>(null);
  const runE = async (fn: () => Promise<any>) => { try { await fn(); await d.reload(); setEd(null); } catch (e: any) { alert(e?.message || 'Failed'); } };
  const kinds: Record<string, { save: (n: { id?: string; name: string }) => Promise<any>; del: (id: string) => Promise<any> } | undefined> = { topics: { save: saveTopic, del: deleteTopic }, tags: { save: saveTag, del: deleteTag } };
  const editor = (key: string, x: Facet | null) => {
    const k = kinds[key]!;
    return (
      <form className="qs-ed" onSubmit={(e) => { e.preventDefault(); if (ed?.v.trim()) runE(() => k.save({ id: x?.id, name: ed.v.trim() })); }}>
        <input value={ed?.v || ''} onChange={(e) => setEd({ ...ed!, v: e.target.value })} autoFocus aria-label={x ? `Rename ${x.name}` : 'New name'} placeholder={x ? '' : 'New name'} onKeyDown={(e) => { if (e.key === 'Escape') setEd(null); }} />
        <button className="qn-ic" aria-label="Save"><Check size={13} /></button>
        {x && <button type="button" className="qn-ic" aria-label={`Delete ${x.name}`} onClick={() => { if (confirm(`Delete “${x.name}”? Questions keep working without it.`)) runE(() => k.del(x.id)); }}><Trash2 size={13} /></button>}
        <button type="button" className="qn-ic" aria-label="Cancel" onClick={() => setEd(null)}><X size={13} /></button>
      </form>
    );
  };
  const group = (key: string, title: string, items: Facet[], active: (x: Facet) => boolean, toggle: (x: Facet) => void, prefix = '') => {
    const editable = isAdmin && !!kinds[key];
    const shown = open[key] || needle ? items : items.slice(0, SHORT);
    const chosen = items.filter(active);
    return (
      <section className="qs-group" aria-label={title}>
        <h3>{title} <small>{items.length}</small>{editable && <button className="qs-add" onClick={() => setEd({ key, id: null, v: '' })} aria-label={`Add ${title.toLowerCase()}`} title={`Add ${title.toLowerCase().replace(/s$/, '')}`}><Plus size={12} /></button>}{key === 'people' && <Link className="qs-all" to="/qna/people">All people →</Link>}</h3>
        {editable && ed?.key === key && ed.id === null && editor(key, null)}
        {chosen.length > 0 && !open[key] && !needle && <div className="qs-chosen">{chosen.filter((c) => !shown.includes(c)).map((x) => <button key={x.id} className="on" onClick={() => toggle(x)}>{prefix}{x.name} <X size={11} /></button>)}</div>}
        <ul>{shown.map((x) => <li key={x.id} className={editable ? 'qs-editable' : ''}>{editable && ed?.key === key && ed.id === x.id ? editor(key, x) : <><button className={active(x) ? 'on' : ''} onClick={() => toggle(x)} aria-pressed={active(x)}><span>{prefix}{x.name}</span><em>{x.n}</em></button>{editable && <button className="qs-pen" onClick={() => setEd({ key, id: x.id, v: x.name })} aria-label={`Rename or delete ${x.name}`}><Pencil size={12} /></button>}</>}</li>)}</ul>
        {!shown.length && <p className="qn-hint">No match</p>}
        {!needle && items.length > SHORT && <button className="qs-more" onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}>{open[key] ? 'Show less' : `Show all ${items.length}`}</button>}
      </section>
    );
  };
  return (
    <aside className="qs" aria-label="Filters">
      <div className="qs-top">
        <label className="qs-find"><Search size={14} aria-hidden="true" /><input value={f} onChange={(e) => setF(e.target.value)} placeholder="Filter topics, tags, people" aria-label="Filter topics, tags and people" /></label>
        {onClose && <button className="qn-ic" onClick={onClose} aria-label="Close filters"><X size={16} /></button>}
      </div>
      <div className="qs-sort" role="group" aria-label="Sort facets"><button className={!az ? 'on' : ''} onClick={() => setAz(false)}>Most used</button><button className={az ? 'on' : ''} onClick={() => setAz(true)}>A–Z</button></div>
      <button className={`qs-saved${sel.saved ? ' on' : ''}`} onClick={() => setP('saved', sel.saved ? '' : '1')}><Bookmark size={13} /> Saved on this device</button>
      {group('topics', 'Topics', topics, (x) => sel.topic === x.slug, (x) => setP('topic', sel.topic === x.slug ? '' : x.slug))}
      {group('tags', 'Tags', tags, (x) => sel.tags.includes(x.slug), (x) => setP('tag', (sel.tags.includes(x.slug) ? sel.tags.filter((t) => t !== x.slug) : [...sel.tags, x.slug]).join(',')), '#')}
      {group('people', 'People', people, (x) => sel.person === x.slug, (x) => setP('person', sel.person === x.slug ? '' : x.slug))}
    </aside>
  );
}

export default function QnaHome() {
  useTrackView('site', 'qna');
  const { isAdmin } = useAdmin();
  const d = useQna();
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '', topic = sp.get('topic') || '', tags = (sp.get('tag') || '').split(',').filter(Boolean), person = sp.get('person') || '', sort = sp.get('sort') || 'recent', onlySaved = sp.get('saved') === '1';
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [ai, setAi] = useState(false);
  const counts = useCounts(d, isAdmin);
  const { notes } = useNotes(isAdmin);
  const openNotes = notes.filter((n) => n.status === 'open').length;
  const [view, setViewS] = useState<'cards' | 'compact'>(() => { try { return localStorage.getItem('sm_qna_view') === 'compact' ? 'compact' : 'cards'; } catch { return 'cards'; } });
  const setView = (v: 'cards' | 'compact') => { setViewS(v); try { localStorage.setItem('sm_qna_view', v); } catch { /* ignore */ } };
  const setP = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); setSp(n, { replace: true }); setLimit(PAGE); };
  const saved = useMemo(() => new Set(savedQuestions()), [onlySaved]); // eslint-disable-line react-hooks/exhaustive-deps
  const vis = (x: { visibility: boolean }) => x.visibility || isAdmin;
  const answersBy = useMemo(() => { const m: Record<string, string[]> = {}; d.answers.forEach((a) => { if (vis(a)) (m[a.question_id] ||= []).push(a.person_id || ''); }); return m; }, [d.answers, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  const ferkasBy = useMemo(() => { const m: Record<string, string[]> = {}; d.answers.forEach((a) => { if (!vis(a)) return; const f = d.ferkaOf(a); if (f && !(m[a.question_id] ||= []).includes(f)) m[a.question_id].push(f); }); return m; }, [d.answers, d.ferkaOf, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  const mainQs = useMemo(() => { const ids = new Set(d.questions.map((y) => y.id)); return d.questions.filter((x) => vis(x) && (x.is_main || !x.parent_id || !ids.has(x.parent_id))); }, [d.questions, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const facets = useMemo(() => {
    const t: Record<string, number> = {}, g: Record<string, number> = {}, p: Record<string, number> = {};
    mainQs.forEach((x) => { if (x.topic_id) t[x.topic_id] = (t[x.topic_id] || 0) + 1; x.tag_ids.forEach((i) => { g[i] = (g[i] || 0) + 1; }); new Set([...(answersBy[x.id] || []), ...x.asked_to]).forEach((i) => { if (i) p[i] = (p[i] || 0) + 1; }); });
    return {
      topics: d.topics.map((x) => ({ id: x.id, slug: x.slug, name: x.name, n: t[x.id] || 0 })),
      tags: d.tags.map((x) => ({ id: x.id, slug: x.slug, name: x.name, n: g[x.id] || 0 })),
      people: d.people.filter((x) => x.visibility || isAdmin).map((x) => ({ id: x.id, slug: x.slug, name: x.name, n: p[x.id] || 0 })),
    };
  }, [d.topics, d.tags, d.people, mainQs, answersBy, isAdmin]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let r = needle ? d.questions.filter(vis) : mainQs;       // searching also finds chained follow-ups
    if (topic) r = r.filter((x) => d.topicById[x.topic_id || '']?.slug === topic);
    if (tags.length) r = r.filter((x) => tags.every((s) => x.tag_ids.some((t) => d.tagById[t]?.slug === s)));
    if (person) { const pid = d.people.find((x) => x.slug === person)?.id; r = r.filter((x) => (answersBy[x.id] || []).includes(pid || '') || x.asked_to.includes(pid || '')); }
    if (onlySaved) r = r.filter((x) => saved.has(x.id));
    if (needle) {
      const byId = needle.replace(/[^0-9a-f-]/g, '');
      r = r.filter((x) => x.id === needle || (byId.length >= 8 && x.id.startsWith(byId)) || x.search_text.toLowerCase().includes(needle)
        || d.answers.some((a) => a.question_id === x.id && vis(a) && a.search_text.toLowerCase().includes(needle)));
    }
    const score = (x: typeof r[number]) => x.importance || 0;
    return [...r].sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (sort === 'top' ? score(b) - score(a) || +new Date(b.created_at) - +new Date(a.created_at) : sort === 'answers' ? (answersBy[b.id]?.length || 0) - (answersBy[a.id]?.length || 0) : +new Date(b.created_at) - +new Date(a.created_at)));
  }, [d, mainQs, q, topic, tags.join(','), person, sort, onlySaved, isAdmin, saved, answersBy]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtering = !!(q || topic || tags.length || person || onlySaved);
  const activeN = [topic, person, onlySaved ? '1' : '', ...tags].filter(Boolean).length;
  const card = (x: typeof list[number]) => {
    const t = d.topicById[x.topic_id || ''];
    const nKids = counts.ofQ(x.id).fu;   // all levels, same number as on the question page
    const parent = x.parent_id ? d.questions.find((y) => y.id === x.parent_id) : null;
    const nAns = (answersBy[x.id] || []).length;
    const people = [...new Set(answersBy[x.id] || [])].map((pid) => d.personById[pid]).filter(Boolean) as QPerson[];
    const fk = ferkasBy[x.id] || [];
    return (
      <li key={x.id} className={`mq-row${x.pinned ? ' is-pinned' : ''}${x.visibility ? '' : ' is-hidden'}`}>
        <Link to={`/qna/q/${x.id}`}>
          {parent && <small className="mq-up"><CornerDownRight size={11} aria-hidden="true" /> Follow-up of “{parent.title.length > 50 ? parent.title.slice(0, 50) + '…' : parent.title}”</small>}
          <span className="mq-t">{x.pinned && <Pin size={13} className="mq-pin" aria-label="Pinned" />}{x.title}</span>
          <span className="mq-m">
            <span>{[t?.name, fmtDate(x.created_at)].filter(Boolean).join(' · ')}</span>
            <i aria-hidden="true"> · </i>{nAns > 0 ? <span>{nAns} {nAns === 1 ? 'answer' : 'answers'}</span> : <b className="mq-unans">Not answered yet</b>}
            {nKids > 0 && <><i aria-hidden="true"> · </i><span>{nKids} follow-up{nKids > 1 ? 's' : ''}</span></>}
            {x.importance ? <><i aria-hidden="true"> · </i><Importance value={x.importance} /></> : null}
                        {!x.visibility && <><i aria-hidden="true"> · </i><em>hidden</em></>}
          </span>
          {people.length > 0 && <span className="mq-who"><AvatarStack people={people} size={20} max={4} /><span>{people.slice(0, 2).map((p) => p.name).join(', ')}{people.length > 2 ? ` +${people.length - 2}` : ''}{fk.length > 0 && <small> · {fk.join(', ')}</small>}</span></span>}
        </Link>
      </li>
    );
  };

  const side = <Sidebar isAdmin={isAdmin} d={d} facets={facets} sel={{ topic, tags, person, saved: onlySaved }} setP={setP} onClose={drawer ? () => setDrawer(false) : undefined} />;
  return (
    <div className="qn-page qn-page--wide mq-page">
      <Crumbs items={[{ to: '/', label: 'Home' }, { label: 'QnA' }]} />
      <QnaBanner isAdmin={isAdmin} onAi={() => { setAi(true); setTimeout(() => document.querySelector('.mq-ai')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); }} />
      {isAdmin && <NotesHotkey />}
      <div className="qs-layout">
        <div className="qs-desktop">{side}</div>
        <div className="qs-main">
          <div className="mq-bar">
            <label className="mq-search"><Search size={15} aria-hidden="true" />
              <input value={q} onChange={(e) => setP('q', e.target.value)} placeholder="Search questions, answers or an ID" aria-label="Search questions" />
              {q && <button onClick={() => setP('q', '')} aria-label="Clear search"><X size={14} /></button>}
            </label>
            <button className="mq-lk qs-open" onClick={() => setDrawer(true)}>Filters{activeN ? ` (${activeN})` : ''}</button>
            <select value={sort} onChange={(e) => setP('sort', e.target.value === 'recent' ? '' : e.target.value)} aria-label="Sort">
              <option value="recent">Newest</option><option value="top">Most important</option><option value="answers">Most answers</option>
            </select>
          </div>
          {isAdmin && (
            <div className="mq-admin mq-admin--list" role="toolbar" aria-label="Admin">
              <button className="mq-abtn mq-abtn--main" onClick={() => setAdding(true)}><Plus size={14} /> New question</button>
              <button className="mq-abtn" onClick={openNoteCapture} title="Quick note (N)"><StickyNote size={13} /> Quick note</button>
              <Link className="mq-abtn" to="/qna/notes">Notes{openNotes ? <small className="mq-badge">{openNotes}</small> : null}</Link>
              <Link className="mq-abtn" to="/qna/people"><Users size={13} /> People</Link>
              <Link className="mq-abtn" to="/qna/manage">Topics &amp; tags</Link>
            </div>
          )}
          {ai && <AiBox title="Ask an AI about all questions" intro="An AI will help you find your way through the whole QnA: main topics, what each ferka says, what is unanswered. The copied prompt links every question and answer so an AI with web access can read them."
            placeholder="e.g. Which questions have both Sunni and Shia answers? Summarise them." onClose={() => setAi(false)} build={(p, full) => aiPromptAll(p, d, full)}
            links={[{ label: 'qna.txt', href: allUrls().txt }, { label: 'index.tsv', href: allUrls().index }, { label: 'qna.json', href: allUrls().json }, { label: 'guide', href: allUrls().guide }]} />}

          {filtering && (
            <p className="mq-active" aria-label="Active filters">
              {topic && <button onClick={() => setP('topic', '')}>{d.topics.find((x) => x.slug === topic)?.name || topic} ×</button>}
              {tags.map((s) => <button key={s} onClick={() => setP('tag', tags.filter((x) => x !== s).join(','))}>#{d.tags.find((x) => x.slug === s)?.name || s} ×</button>)}
              {person && <button onClick={() => setP('person', '')}>{d.people.find((x) => x.slug === person)?.name || person} ×</button>}
              {onlySaved && <button onClick={() => setP('saved', '')}>Saved ×</button>}
              <button className="mq-lk" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Clear all</button>
            </p>
          )}

          {adding && <QuestionForm data={d} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); d.reload(); }} />}

          {d.loading ? <p className="qn-state"><Loader2 size={16} className="spin" /> Loading…</p>
            : d.error ? <p className="qn-state qn-err">{d.error}</p> : (
              <>
                <p className="mq-count">{filtering ? `${list.length} result${list.length === 1 ? '' : 's'}` : `${list.length} question${list.length === 1 ? '' : 's'}`}</p>
                {list.length === 0 ? <p className="qn-state">Nothing found.</p> : <ul className="mq-list">{list.slice(0, limit).map((x) => card(x))}</ul>}
                {list.length > limit && <button className="mq-lk mq-showmore" onClick={() => setLimit((l) => l + PAGE)}>Show more ({list.length - limit})</button>}
              </>
            )}
        </div>
      </div>
      {drawer && <div className="qs-drawer" role="dialog" aria-label="Filters" onClick={() => setDrawer(false)}><div className="qs-drawer__box" onClick={(e) => e.stopPropagation()}>{side}<button className="mq-lk qs-apply" onClick={() => setDrawer(false)}>Show {list.length} results</button></div></div>}
    </div>
  );
}
