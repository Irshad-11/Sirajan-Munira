import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, Loader2, Pencil, EyeOff, Eye, Trash2 } from 'lucide-react';
import { deletePerson, savePerson } from '../../lib/qna';
import { PersonForm, usedValues } from './QnaForms';
import { useAdmin } from '../../lib/context';
import { docToPlainText } from '../../lib/richtext';
import { linkTarget } from '../../lib/qna';
import { Crumbs, Avatar, fmtDate, useQna } from './parts';

export default function QnaPerson() {
  const { slug = '' } = useParams();
  const { isAdmin } = useAdmin();
  const d = useQna();
  const p = d.people.find((x) => x.slug === slug || x.id === slug) || null;
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const act = async (fn: () => Promise<any>) => { try { await fn(); await d.reload(); } catch (e: any) { alert(e?.message || 'Failed'); } };
  const rows = useMemo(() => d.answers.filter((a) => a.person_id === p?.id && (a.visibility || isAdmin)).map((a) => ({ a, q: d.questions.find((x) => x.id === a.question_id) })).filter((r) => r.q && (r.q.visibility || isAdmin)).sort((x, y) => +new Date(y.a.updated_at) - +new Date(x.a.updated_at)), [d, p, isAdmin]);
  if (d.loading) return <div className="qn-page"><p className="qn-state"><Loader2 size={16} className="spin" /> Loading…</p></div>;
  if (!p || (!p.visibility && !isAdmin)) return <div className="qn-page"><Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Profile' }]} /><p className="qn-state">Profile not found.</p></div>;
  return (
    <div className="qn-page">
      <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { to: '/qna/people', label: 'People' }, { label: p.name }]} />
      {isAdmin && (
        <div className="mq-admin" role="toolbar" aria-label="Admin">
          <button className="mq-abtn mq-abtn--main" onClick={() => setEdit(!edit)}><Pencil size={13} /> Edit profile</button>
          <button className="mq-abtn" onClick={() => act(() => savePerson({ ...p, visibility: !p.visibility }, p))}>{p.visibility ? <><EyeOff size={13} /> Hide profile</> : <><Eye size={13} /> Show profile</>}</button>
          <button className="mq-abtn" onClick={() => { if (confirm('Delete this profile? Their answers stay, without a name.')) act(async () => { await deletePerson(p); nav('/qna/people'); }); }}><Trash2 size={13} /> Delete</button>
        </div>
      )}
      {edit && <PersonForm p={p} ferkas={usedValues(d, 'ferka')} designations={usedValues(d, 'designation')} onClose={() => setEdit(false)} onSaved={async (np) => { setEdit(false); await d.reload(); if (np && np.slug !== p.slug) nav(`/qna/p/${np.slug}`, { replace: true }); }} />}
      <header className="qn-profile">
        <Avatar p={p} size={96} />
        <div>
          <h1>{p.name}{!p.visibility && <small className="mq-hiddenlbl"> · hidden</small>}</h1>
          {p.designation && <p className="qn-desig">{p.designation}</p>}
          {p.ferka && <span className="qn-pill qn-pill--topic">{p.ferka}</span>}
          {p.bio && <p className="qn-bio">{p.bio}</p>}
          {p.links?.length > 0 && <div className="qn-links">{p.links.map((l, i) => { const t = linkTarget(l); return <a key={i} className="qn-lbtn" href={t.href} target="_blank" rel="noopener noreferrer">{l.label || t.href.replace(/^https?:\/\//, '')} <ExternalLink size={12} /></a>; })}</div>}
        </div>
      </header>
      <h2 className="qn-h2">Answers ({rows.length})</h2>
      {rows.length === 0 ? <p className="qn-state">No answers yet.</p> : (
        <div className="qn-list">
          {rows.map(({ a, q }) => (
            <article key={a.id} className="qn-card">
              <h3><Link to={`/qna/q/${q!.id}#a-${a.id}`}>{q!.title}</Link></h3>
              <p className="qn-snip">{docToPlainText(a.content).slice(0, 220)}…</p>
              <div className="qn-card__bot"><span className="qn-date">{fmtDate(a.updated_at)}</span><span className="qn-grow" /><Link className="qn-link" to={`/qna/q/${q!.id}#a-${a.id}`}>Read answer</Link></div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
