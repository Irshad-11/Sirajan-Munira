import React, { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ExternalLink, Loader2 } from 'lucide-react';
import { useAdmin } from '../../lib/context';
import { docToPlainText } from '../../lib/richtext';
import { linkTarget } from '../../lib/qna';
import { Crumbs, Avatar, fmtDate, useQna } from './parts';

export default function QnaPerson() {
  const { slug = '' } = useParams();
  const { isAdmin } = useAdmin();
  const d = useQna();
  const p = d.people.find((x) => x.slug === slug || x.id === slug) || null;
  const rows = useMemo(() => d.answers.filter((a) => a.person_id === p?.id && (a.visibility || isAdmin)).map((a) => ({ a, q: d.questions.find((x) => x.id === a.question_id) })).filter((r) => r.q && (r.q.visibility || isAdmin)).sort((x, y) => +new Date(y.a.updated_at) - +new Date(x.a.updated_at)), [d, p, isAdmin]);
  if (d.loading) return <div className="qn-page"><p className="qn-state"><Loader2 size={16} className="spin" /> Loading…</p></div>;
  if (!p) return <div className="qn-page"><Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Profile' }]} /><p className="qn-state">Profile not found.</p></div>;
  return (
    <div className="qn-page">
      <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: p.name }]} />
      <header className="qn-profile">
        <Avatar p={p} size={96} />
        <div>
          <h1>{p.name}</h1>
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
