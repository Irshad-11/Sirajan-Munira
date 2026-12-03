import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Plus, Pin, EyeOff, MessageCircleQuestion, Quote, Share2, Bookmark, Settings2, X, Loader2, GitBranch, SlidersHorizontal, LayoutList, Rows3 } from 'lucide-react';
import { useAdmin } from '../../lib/context';
import { getSiteSetting } from '../../lib/supabase';
import { savedQuestions } from '../../lib/qna';
import { docToPlainText } from '../../lib/richtext';
import { Crumbs, Avatar, CopyBtn, IdChip, fmtDate, useQna } from './parts';
import { QuestionForm } from './QnaForms';
import type { QnaData } from './parts';
import { copyToClipboard } from '../../lib/richtext';

export interface BannerQuote { text: string; by?: string }
export const DEFAULT_QUOTES: BannerQuote[] = [
  { text: 'ভালো প্রশ্ন জানার অর্ধেক পথ এগিয়ে দেয়।', by: '' },
  { text: 'উত্তর পড়ার আগে প্রশ্নটা ভালো করে বুঝে নিন, তারপর উৎস মিলিয়ে দেখুন।', by: '' },
  { text: 'প্রতিটি উত্তরের নিচে উৎস দেখা যায়, দরকারে মূল জায়গায় গিয়ে মিলিয়ে নিন।', by: '' },
];

function QnaBanner() {
  const [quotes, setQuotes] = useState<BannerQuote[]>(DEFAULT_QUOTES);
  const [i, setI] = useState(0);
  useEffect(() => { getSiteSetting('qna_banner').then((v) => { if (Array.isArray(v?.quotes) && v.quotes.length) setQuotes(v.quotes); }); }, []);
  useEffect(() => {
    if (quotes.length < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % quotes.length), 7000);
    return () => clearInterval(t);
  }, [quotes.length]);
  const q = quotes[i % quotes.length];
  const share = async () => {
    const text = `“${q.text}”${q.by ? ` — ${q.by}` : ''}\n${window.location.origin}/qna`;
    if (navigator.share) { try { await navigator.share({ text, url: window.location.origin + '/qna' }); return; } catch { /* fallthrough */ } }
    await copyToClipboard(text);
  };
  return (
    <header className="qn-banner">
      <div className="qn-banner__in">
        <p className="qn-eyebrow"><MessageCircleQuestion size={14} aria-hidden="true" /> Questions and answers</p>
        <h1>QnA</h1>
        <figure key={i} className="qn-quote">
          <Quote size={16} aria-hidden="true" />
          <blockquote>{q.text}</blockquote>
          {q.by && <figcaption>{q.by}</figcaption>}
        </figure>
        <div className="qn-banner__act">
          <CopyBtn text={`“${q.text}”${q.by ? ` — ${q.by}` : ''}`} label="Copy quote" />
          <button className="qn-btn" onClick={share}><Share2 size={13} /> Share</button>
          {quotes.length > 1 && <span className="qn-dots">{quotes.map((_, k) => <button key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Quote ${k + 1}`} />)}</span>}
        </div>
      </div>
    </header>
  );
}

const PAGE = 10;
const SHORT = 8;

interface Facet { id: string; slug: string; name: string; n: number }

/** Left sidebar: scales to hundreds of topics and tags (search box, counts, collapsed lists, multi-select tags). */
function Sidebar({ d, facets, sel, setP, onClose }: { d: QnaData; facets: { topics: Facet[]; tags: Facet[]; people: Facet[] }; sel: { topic: string; tags: string[]; person: string; saved: boolean }; setP: (k: string, v: string) => void; onClose?: () => void }) {
  const [f, setF] = useState('');
  const [az, setAz] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const needle = f.trim().toLowerCase();
  const prep = (a: Facet[]) => a.filter((x) => !needle || x.name.toLowerCase().includes(needle)).sort((x, y) => (az ? x.name.localeCompare(y.name) : y.n - x.n || x.name.localeCompare(y.name)));
  const topics = prep(facets.topics), tags = prep(facets.tags), people = prep(facets.people);
  const group = (key: string, title: string, items: Facet[], active: (x: Facet) => boolean, toggle: (x: Facet) => void, prefix = '') => {
    const shown = open[key] || needle ? items : items.slice(0, SHORT);
    const chosen = items.filter(active);
    return (
      <section className="qs-group" aria-label={title}>
        <h3>{title} <small>{items.length}</small></h3>
        {chosen.length > 0 && !open[key] && !needle && <div className="qs-chosen">{chosen.filter((c) => !shown.includes(c)).map((x) => <button key={x.id} className="on" onClick={() => toggle(x)}>{prefix}{x.name} <X size={11} /></button>)}</div>}
        <ul>{shown.map((x) => <li key={x.id}><button className={active(x) ? 'on' : ''} onClick={() => toggle(x)} aria-pressed={active(x)}><span>{prefix}{x.name}</span><em>{x.n}</em></button></li>)}</ul>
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
  const { isAdmin } = useAdmin();
  const d = useQna();
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '', topic = sp.get('topic') || '', tags = (sp.get('tag') || '').split(',').filter(Boolean), person = sp.get('person') || '', sort = sp.get('sort') || 'recent', onlySaved = sp.get('saved') === '1';
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [drawer, setDrawer] = useState(false);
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
    const score = (x: typeof r[number]) => d.stats[`question:${x.id}`]?.average || 0;
    return [...r].sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (sort === 'top' ? score(b) - score(a) : sort === 'answers' ? (answersBy[b.id]?.length || 0) - (answersBy[a.id]?.length || 0) : +new Date(b.created_at) - +new Date(a.created_at)));
  }, [d, mainQs, q, topic, tags.join(','), person, sort, onlySaved, isAdmin, saved, answersBy]); // eslint-disable-line react-hooks/exhaustive-deps

  const recent = useMemo(() => [...mainQs].filter((x) => x.visibility).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, 3), [mainQs]);
  const filtering = !!(q || topic || tags.length || person || onlySaved);
  const activeN = [topic, person, onlySaved ? '1' : '', ...tags].filter(Boolean).length;
  const card = (x: typeof list[number]) => {
    const t = d.topicById[x.topic_id || ''];
    const who = [...new Set(answersBy[x.id] || [])].map((id) => d.personById[id]).filter(Boolean).slice(0, 4);
    const st = d.stats[`question:${x.id}`];
    const snip = x.description ? docToPlainText(x.description).slice(0, 150) : '';
    const nKids = (d.kids[x.id] || []).filter(vis).length;
    const parent = x.parent_id ? d.questions.find((y) => y.id === x.parent_id) : null;
    const fk = ferkasBy[x.id] || [];
    const nAns = (answersBy[x.id] || []).length;
    const fchips = fk.slice(0, 4).map((f) => <span key={f} className="qt-ferka qt-ferka--sm" style={{ ['--fc' as any]: d.ferkaColor(f) }}><i />{f}</span>);
    if (view === 'compact') {
      return (
        <Link key={x.id} to={`/qna/q/${x.id}`} className={`qn-row${x.visibility ? '' : ' is-hidden'}`}>
          <span className="qn-row__t">{x.pinned && <Pin size={12} />}{parent && <GitBranch size={12} />}{x.title}</span>
          <span className="qn-row__m">{fchips}{nAns > 0 && <small>{nAns} ans</small>}{nKids > 0 && <small className="qn-chainct"><GitBranch size={11} /> {nKids}</small>}<time>{fmtDate(x.created_at)}</time></span>
        </Link>
      );
    }
    const kidList = (d.kids[x.id] || []).filter(vis);
    return (
      <article key={x.id} className={`qn-card${x.visibility ? '' : ' is-hidden'}`}>
        <div className="qn-card__top">
          {parent && <Link className="qn-pill qn-pill--chain" to={`/qna/q/${parent.id}`} title={parent.title}><GitBranch size={11} /> Follow-up of “{parent.title.length > 34 ? parent.title.slice(0, 34) + '…' : parent.title}”</Link>}
          {x.pinned && <span className="qn-pill qn-pill--pin"><Pin size={11} /> Pinned</span>}
          {!x.visibility && <span className="qn-pill"><EyeOff size={11} /> Hidden</span>}
          {t && <button className="qn-pill qn-pill--topic" onClick={() => setP('topic', t.slug)}>{t.name}</button>}
          <span className="qn-date">{fmtDate(x.created_at)}</span>
        </div>
        <h3><Link to={`/qna/q/${x.id}`}>{x.title}</Link></h3>
        {snip && <p className="qn-snip">{snip}{snip.length >= 150 ? '…' : ''}</p>}
        {fk.length > 0 && <div className="qn-ferkas" aria-label="Answered from these ferkas">{fchips}{fk.length > 4 && <small>+{fk.length - 4}</small>}</div>}
        {kidList.length > 0 && (
          <ul className="qn-thread" aria-label="Follow-up questions">
            {kidList.slice(0, 2).map((k) => <li key={k.id}><GitBranch size={12} aria-hidden="true" /><Link to={`/qna/q/${k.id}`}>{k.title}</Link></li>)}
            {kidList.length > 2 && <li className="qn-thread__more"><Link to={`/qna/q/${x.id}`}>+{kidList.length - 2} more follow-ups</Link></li>}
          </ul>
        )}
        <div className="qn-card__bot">
          <span className="qn-people">{who.map((p) => <Avatar key={p.id} p={p} size={22} />)}{nAns > 0 && <small>{nAns} {nAns === 1 ? 'answer' : 'answers'}</small>}</span>
          {nKids > 0 && <span className="qn-chainct" title="Follow-up questions in this conversation"><GitBranch size={12} /> {nKids} follow-up{nKids > 1 ? 's' : ''}</span>}
          {st && <span className="qn-mini">★ {st.average.toFixed(1)}</span>}
          {x.tag_ids.slice(0, 3).map((id) => d.tagById[id] && <button key={id} className="qn-tag" onClick={() => setP('tag', [...new Set([...tags, d.tagById[id].slug])].join(','))}>#{d.tagById[id].name}</button>)}
          <span className="qn-grow" /><IdChip id={x.id} />
        </div>
      </article>
    );
  };

  const side = <Sidebar d={d} facets={facets} sel={{ topic, tags, person, saved: onlySaved }} setP={setP} onClose={drawer ? () => setDrawer(false) : undefined} />;
  return (
    <div className="qn-page qn-page--wide">
      <Crumbs items={[{ to: '/', label: 'Home' }, { label: 'QnA' }]} />
      <QnaBanner />
      <div className="qs-layout">
        <div className="qs-desktop">{side}</div>
        <div className="qs-main">
          <div className="qn-tools">
            <label className="qn-search"><Search size={16} aria-hidden="true" />
              <input value={q} onChange={(e) => setP('q', e.target.value)} placeholder="Search questions, answers or an ID" aria-label="Search questions" />
              {q && <button onClick={() => setP('q', '')} aria-label="Clear search"><X size={14} /></button>}
            </label>
            <button className="qn-btn qs-open" onClick={() => setDrawer(true)}><SlidersHorizontal size={13} /> Filters{activeN ? ` (${activeN})` : ''}</button>
            <select value={sort} onChange={(e) => setP('sort', e.target.value === 'recent' ? '' : e.target.value)} aria-label="Sort">
              <option value="recent">Newest</option><option value="top">Top rated</option><option value="answers">Most answers</option>
            </select>
            <span className="qn-viewsw" role="group" aria-label="Layout"><button className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')} aria-label="Card layout" title="Cards"><Rows3 size={14} /></button><button className={view === 'compact' ? 'on' : ''} onClick={() => setView('compact')} aria-label="Compact list" title="Compact list"><LayoutList size={14} /></button></span>
            {isAdmin && <><button className="qn-btn qn-btn--primary" onClick={() => setAdding(true)}><Plus size={13} /> New question</button><Link className="qn-btn" to="/qna/manage"><Settings2 size={13} /> Manage</Link></>}
          </div>

          {filtering && (
            <div className="qs-active" aria-label="Active filters">
              {topic && <button onClick={() => setP('topic', '')}>{d.topics.find((x) => x.slug === topic)?.name || topic} <X size={11} /></button>}
              {tags.map((s) => <button key={s} onClick={() => setP('tag', tags.filter((x) => x !== s).join(','))}>#{d.tags.find((x) => x.slug === s)?.name || s} <X size={11} /></button>)}
              {person && <button onClick={() => setP('person', '')}>{d.people.find((x) => x.slug === person)?.name || person} <X size={11} /></button>}
              {onlySaved && <button onClick={() => setP('saved', '')}>Saved <X size={11} /></button>}
              <button className="qn-link" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Clear all</button>
            </div>
          )}

          {adding && <QuestionForm data={d} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); d.reload(); }} />}

          {d.loading ? <p className="qn-state"><Loader2 size={16} className="spin" /> Loading…</p>
            : d.error ? <p className="qn-state qn-err">{d.error}</p> : (
              <>
                {!filtering && sort === 'recent' && mainQs.length > 6 && recent.length > 0 && (
                  <section aria-labelledby="qn-recent">
                    <h2 id="qn-recent" className="qn-h2">Recently added</h2>
                    <div className={view === "compact" ? "qn-rows" : "qn-list"}>{recent.map((x) => card(x))}</div>
                  </section>
                )}
                <h2 className="qn-h2">{filtering ? `Results (${list.length})` : `All questions (${list.length})`}</h2>
                {list.length === 0 ? <p className="qn-state">Nothing found.</p> : <div className={view === "compact" ? "qn-rows" : "qn-list"}>{list.slice(0, limit).map((x) => card(x))}</div>}
                {list.length > limit && <button className="qn-btn qn-more" onClick={() => setLimit((l) => l + PAGE)}>Show more ({list.length - limit})</button>}
              </>
            )}
        </div>
      </div>
      {drawer && <div className="qs-drawer" role="dialog" aria-label="Filters" onClick={() => setDrawer(false)}><div className="qs-drawer__box" onClick={(e) => e.stopPropagation()}>{side}<button className="qn-btn qn-btn--primary qs-apply" onClick={() => setDrawer(false)}>Show {list.length} results</button></div></div>}
    </div>
  );
}
