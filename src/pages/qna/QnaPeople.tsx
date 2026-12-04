import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Loader2 } from 'lucide-react';
import { useAdmin } from '../../lib/context';
import { Crumbs, Avatar, useQna } from './parts';
import { PersonForm, usedValues } from './QnaForms';

/** Everyone who answers (public). The admin adds people here and edits each one on their profile page. */
export default function QnaPeople() {
  const { isAdmin } = useAdmin();
  const d = useQna();
  const [f, setF] = useState(''); const [fk, setFk] = useState(''); const [adding, setAdding] = useState(false); const [lim, setLim] = useState(40);
  const counts = useMemo(() => { const m: Record<string, number> = {}; d.answers.forEach((a) => { if (a.person_id && (a.visibility || isAdmin)) m[a.person_id] = (m[a.person_id] || 0) + 1; }); return m; }, [d.answers, isAdmin]);
  const needle = f.trim().toLowerCase();
  const people = d.people.filter((p) => (p.visibility || isAdmin) && (!fk || (p.ferka || '') === fk) && (!needle || [p.name, p.designation, p.ferka].some((v) => (v || '').toLowerCase().includes(needle))))
    .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || a.name.localeCompare(b.name));
  const ferkas = [...new Set(d.people.map((p) => p.ferka).filter(Boolean) as string[])];
  return (
    <div className="qn-page qt-page mq-people">
      <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'People' }]} />
      <h1 className="mq-notes__h">People <small>{d.people.filter((p) => p.visibility || isAdmin).length} who answer questions</small></h1>
      <div className="mq-notes__bar">
        <label className="mq-notes__find"><Search size={14} aria-hidden="true" /><input value={f} onChange={(e) => setF(e.target.value)} placeholder="Search by name, designation or ferka" aria-label="Search people" /></label>
        {ferkas.length > 1 && <select value={fk} onChange={(e) => setFk(e.target.value)} aria-label="Ferka"><option value="">Every ferka</option>{ferkas.map((x) => <option key={x} value={x}>{x}</option>)}</select>}
        {isAdmin && <button className="mq-abtn mq-abtn--main" onClick={() => setAdding(true)}><Plus size={14} /> New person</button>}
      </div>
      {adding && <PersonForm ferkas={usedValues(d, 'ferka')} designations={usedValues(d, 'designation')} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); d.reload(); }} />}
      {d.loading ? <p className="qn-state"><Loader2 size={15} className="spin" /> Loading…</p> : !people.length ? <p className="qn-state">Nobody found.</p> : (
        <ul className="mq-plist">
          {people.slice(0, lim).map((p) => (
            <li key={p.id} className={p.visibility ? '' : 'is-hidden'}>
              <Link to={`/qna/p/${p.slug}`}>
                <Avatar p={p} size={40} />
                <span><b>{p.name}</b><small>{[p.designation, p.ferka].filter(Boolean).join(' · ')}{!p.visibility && ' · hidden'}</small></span>
                <em>{counts[p.id] || 0} {counts[p.id] === 1 ? 'answer or reply' : 'answers & replies'}</em>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {people.length > lim && <button className="mq-lk mq-showmore" onClick={() => setLim(lim + 40)}>Show more ({people.length - lim})</button>}
    </div>
  );
}
