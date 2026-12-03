import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, Save, Search } from 'lucide-react';
import { useAdmin } from '../../lib/context';
import { getSiteSetting, setSiteSetting } from '../../lib/supabase';
import { deletePerson, deleteTag, deleteTopic, saveTag, saveTopic } from '../../lib/qna';
import { Crumbs, Avatar, useQna } from './parts';
import { PersonForm } from './QnaForms';
import { DEFAULT_QUOTES, BannerQuote } from './QnaHome';
import type { QPerson } from '../../lib/qna';

/** Rename / delete with search and usage counts, so a few hundred topics or tags stay manageable. */
function Names({ title, items, counts, onSave, onDelete, prefix = '' }: { title: string; items: { id: string; name: string }[]; counts: Record<string, number>; onSave: (n: { id?: string; name: string }) => Promise<void>; onDelete: (id: string) => Promise<void>; prefix?: string }) {
  const [v, setV] = useState(''); const [edit, setEdit] = useState<string | null>(null); const [f, setF] = useState(''); const [lim, setLim] = useState(30);
  const run = async (fn: () => Promise<void>) => { try { await fn(); } catch (e: any) { alert(e?.message || 'Failed'); } };
  const shown = useMemo(() => items.filter((x) => !f || x.name.toLowerCase().includes(f.toLowerCase())).sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || a.name.localeCompare(b.name)), [items, f, counts]);
  const submit = () => run(async () => { await onSave({ id: edit || undefined, name: v.trim() }); setV(''); setEdit(null); });
  return (
    <section className="qn-box qn-col2">
      <h3>{title} <small>({items.length})</small></h3>
      <div className="qn-addrow"><input value={v} onChange={(e) => setV(e.target.value)} placeholder={edit ? 'New name' : 'Add new'} aria-label={`${title} name`} onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) submit(); }} />
        <button className="qn-btn qn-btn--primary" disabled={!v.trim()} onClick={submit}>{edit ? <Save size={13} /> : <Plus size={13} />} {edit ? 'Update' : 'Add'}</button>
        {edit && <button className="qn-btn" onClick={() => { setEdit(null); setV(''); }}>Cancel</button>}</div>
      {items.length > 8 && <label className="qs-find qn-mfind"><Search size={14} /><input value={f} onChange={(e) => { setF(e.target.value); setLim(30); }} placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title}`} /></label>}
      <ul className="qn-names">{shown.slice(0, lim).map((it) => <li key={it.id}><span>{prefix}{it.name}</span><small>{counts[it.id] || 0} used</small><button className="qn-ic" onClick={() => { setEdit(it.id); setV(it.name); }} aria-label={`Rename ${it.name}`}><Pencil size={13} /></button><button className="qn-ic" onClick={() => { if (confirm(`Delete “${it.name}”? Questions keep working without it.`)) run(() => onDelete(it.id)); }} aria-label={`Delete ${it.name}`}><Trash2 size={13} /></button></li>)}</ul>
      {shown.length > lim && <button className="qn-btn" onClick={() => setLim((l) => l + 30)}>Show more ({shown.length - lim})</button>}
    </section>
  );
}

export default function QnaManage() {
  const { isAdmin } = useAdmin();
  const d = useQna();
  const [person, setPerson] = useState<QPerson | null | 'new'>(null);
  const [quotes, setQuotes] = useState<BannerQuote[]>(DEFAULT_QUOTES);
  const [msg, setMsg] = useState('');
  const [pq, setPq] = useState(''); const [plim, setPlim] = useState(20);
  useEffect(() => { getSiteSetting('qna_banner').then((v) => { if (Array.isArray(v?.quotes)) setQuotes(v.quotes); }); }, []);
  const topicCt = useMemo(() => { const m: Record<string, number> = {}; d.questions.forEach((q) => { if (q.topic_id) m[q.topic_id] = (m[q.topic_id] || 0) + 1; }); return m; }, [d.questions]);
  const tagCt = useMemo(() => { const m: Record<string, number> = {}; d.questions.forEach((q) => q.tag_ids.forEach((t) => { m[t] = (m[t] || 0) + 1; })); return m; }, [d.questions]);
  if (!isAdmin) return <div className="qn-page"><Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Manage' }]} /><p className="qn-state">This page is for the admin only. Log in first.</p></div>;
  const pf = pq.trim().toLowerCase();
  const peopleShown = d.people.filter((p) => !pf || [p.name, p.designation, p.ferka].some((v) => (v || '').toLowerCase().includes(pf)));
  const ferkas = [...new Set(d.people.map((p) => p.ferka).filter(Boolean) as string[])];
  const saveQuotes = async () => { try { await setSiteSetting('qna_banner', { quotes: quotes.filter((q) => q.text.trim()) }); setMsg('Saved'); } catch (e: any) { setMsg(e?.message || 'Not saved'); } };
  return (
    <div className="qn-page">
      <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Manage' }]} />
      <h1 className="qn-h1">Manage QnA</h1>
      <section className="qn-box">
        <div className="qn-ahead"><h3>People</h3><button className="qn-btn qn-btn--primary" onClick={() => setPerson('new')}><Plus size={13} /> New person</button></div>
        {person && <PersonForm key={person === 'new' ? 'new' : person.id} p={person === 'new' ? null : person} ferkas={ferkas} onClose={() => setPerson(null)} onSaved={() => { setPerson(null); d.reload(); }} />}
        {d.people.length > 8 && <label className="qs-find qn-mfind"><Search size={14} /><input value={pq} onChange={(e) => { setPq(e.target.value); setPlim(20); }} placeholder="Search people by name, role or ferka" aria-label="Search people" /></label>}
        {!peopleShown.length && <p className="qn-hint">No match</p>}
        <ul className="qn-peoplelist">{peopleShown.slice(0, plim).map((p) => <li key={p.id}><Avatar p={p} size={36} /><span><Link to={`/qna/p/${p.slug}`}>{p.name}</Link><small>{[p.designation, p.ferka].filter(Boolean).join(' · ')}{!p.visibility && ' · hidden'}</small></span><span className="qn-grow" /><button className="qn-ic" onClick={() => setPerson(p)} aria-label={`Edit ${p.name}`}><Pencil size={14} /></button><button className="qn-ic" onClick={async () => { if (confirm('Delete this profile? Their answers stay, without a name.')) { try { await deletePerson(p); d.reload(); } catch (e: any) { alert(e?.message || 'Failed'); } } }} aria-label={`Delete ${p.name}`}><Trash2 size={14} /></button></li>)}</ul>
        {peopleShown.length > plim && <button className="qn-btn" onClick={() => setPlim(plim + 20)}>Show more ({peopleShown.length - plim})</button>}
      </section>
      <div className="qn-grid2">
        <Names title="Topics" items={d.topics} counts={topicCt} onSave={async (n) => { await saveTopic(n); await d.reload(); }} onDelete={async (id) => { await deleteTopic(id); await d.reload(); }} />
        <Names title="Tags" prefix="#" items={d.tags} counts={tagCt} onSave={async (n) => { await saveTag(n); await d.reload(); }} onDelete={async (id) => { await deleteTag(id); await d.reload(); }} />
      </div>
      <p className="qn-hint">Tip: you can also create a topic, tag or person directly inside the question and answer forms.</p>
      <section className="qn-box">
        <div className="qn-ahead"><h3>Banner quotes</h3><button className="qn-btn" onClick={() => setQuotes([...quotes, { text: '', by: '' }])}><Plus size={13} /> Add</button></div>
        {quotes.map((q, i) => <div key={i} className="qn-linkrow"><input value={q.text} placeholder="Quote" aria-label="Quote" onChange={(e) => setQuotes(quotes.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))} /><input value={q.by || ''} placeholder="Speaker or source (optional)" aria-label="Speaker" onChange={(e) => setQuotes(quotes.map((x, k) => (k === i ? { ...x, by: e.target.value } : x)))} /><button className="qn-ic" onClick={() => setQuotes(quotes.filter((_, k) => k !== i))} aria-label="Remove quote"><Trash2 size={14} /></button></div>)}
        <div className="qn-actions"><button className="primary" onClick={saveQuotes}><Save size={14} /> Save</button>{msg && <span className="qn-msg">{msg}</span>}</div>
      </section>
    </div>
  );
}
