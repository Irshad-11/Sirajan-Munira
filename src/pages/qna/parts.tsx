import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, Copy, Check, ExternalLink, ArrowUpRight, Link2, UserRound, ChevronRight } from 'lucide-react';
import { QPerson, QTag, QTopic, QQuestion, QAnswer, QLink, RatingStat, listPeople, listTopics, listTags, listQuestions, listAnswers, listRatingStats, linkTarget, myRatings, rate } from '../../lib/qna';
import { copyToClipboard } from '../../lib/richtext';
import '../../styles/qna.css';

const FERKA_COLORS = ['#0f766e', '#b45309', '#6d28d9', '#be123c', '#1d4ed8', '#4d7c0f', '#a21caf', '#0369a1'];
export interface QnaData {
  loading: boolean; error: string; people: QPerson[]; topics: QTopic[]; tags: QTag[]; questions: QQuestion[]; answers: QAnswer[]; stats: Record<string, RatingStat>;
  kids: Record<string, QQuestion[]>; ferkaOf: (a: QAnswer) => string; ferkaColor: (name: string) => string; ferkaList: string[]; rootOf: (q: QQuestion) => QQuestion; personById: Record<string, QPerson>; topicById: Record<string, QTopic>; tagById: Record<string, QTag>; reload: () => Promise<void>;
}

/** One shared loader for the list page, question page, profile pages. */
export function useQna(): QnaData {
  const [s, setS] = useState({ loading: true, error: '', people: [] as QPerson[], topics: [] as QTopic[], tags: [] as QTag[], questions: [] as QQuestion[], answers: [] as QAnswer[], stats: {} as Record<string, RatingStat> });
  const load = useCallback(async () => {
    try {
      const [people, topics, tags, questions, answers, stats] = await Promise.all([listPeople(), listTopics(), listTags(), listQuestions(), listAnswers(), listRatingStats().catch(() => ({}))]);
      setS({ loading: false, error: '', people, topics, tags, questions, answers, stats });
    } catch (e: any) { setS((x) => ({ ...x, loading: false, error: e?.message || 'Could not load' })); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const personById = useMemo(() => Object.fromEntries(s.people.map((p) => [p.id, p])), [s.people]);
  const topicById = useMemo(() => Object.fromEntries(s.topics.map((p) => [p.id, p])), [s.topics]);
  const tagById = useMemo(() => Object.fromEntries(s.tags.map((p) => [p.id, p])), [s.tags]);
  const qById = useMemo(() => Object.fromEntries(s.questions.map((q) => [q.id, q])), [s.questions]);
  const kids = useMemo(() => {
    const m: Record<string, QQuestion[]> = {};
    s.questions.forEach((q) => { if (q.parent_id && qById[q.parent_id]) (m[q.parent_id] ||= []).push(q); });
    Object.values(m).forEach((a) => a.sort((x, y) => +new Date(x.created_at) - +new Date(y.created_at)));
    return m;
  }, [s.questions, qById]);
  const rootOf = useCallback((q: QQuestion) => { let c = q; const seen = new Set<string>(); while (c.parent_id && qById[c.parent_id] && !seen.has(c.id)) { seen.add(c.id); c = qById[c.parent_id]; } return c; }, [qById]);
  const ferkaOf = useCallback((a: QAnswer) => (a.meta?.ferka || (a.person_id && personById[a.person_id]?.ferka) || '').trim(), [personById]);
  const ferkaList = useMemo(() => [...new Set([...s.answers.map(ferkaOf), ...s.people.map((p) => (p.ferka || '').trim())].filter(Boolean))].sort((x, y) => x.localeCompare(y)), [s.answers, s.people, ferkaOf]);
  const ferkaColor = useCallback((name: string) => (name ? FERKA_COLORS[Math.max(0, ferkaList.indexOf(name)) % FERKA_COLORS.length] : '#6b7280'), [ferkaList]);
  return { ...s, ferkaOf, ferkaColor, ferkaList, kids, rootOf, personById, topicById, tagById, reload: load };
}

export function Crumbs({ items }: { items: { to?: string; label: string }[] }) {
  return (
    <nav className="qn-crumbs" aria-label="Breadcrumb">
      {items.map((it, i) => (
        <React.Fragment key={i}>
          {i > 0 && <ChevronRight size={12} aria-hidden="true" />}
          {it.to ? <Link to={it.to}>{it.label}</Link> : <b aria-current="page">{it.label}</b>}
        </React.Fragment>
      ))}
    </nav>
  );
}

export function Avatar({ p, size = 40 }: { p?: QPerson | null; size?: number }) {
  const init = (p?.name || '?').trim().slice(0, 1);
  return p?.avatar_url
    ? <img className="qn-av" src={p.avatar_url} alt="" style={{ width: size, height: size }} loading="lazy" />
    : <span className="qn-av qn-av--ph" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{init || <UserRound size={size * 0.5} />}</span>;
}

export function Stars({ value, votes, id, type, onRated }: { value?: number; votes?: number; id: string; type: 'question' | 'answer'; onRated?: () => void }) {
  const mine = myRatings()[`${type}:${id}`] || 0;
  const [hover, setHover] = useState(0);
  const [my, setMy] = useState(mine);
  const [err, setErr] = useState('');
  const shown = hover || my || Math.round(value || 0);
  const go = async (n: number) => { setMy(n); setErr(''); try { await rate(type, id, n); onRated?.(); } catch { setErr('Rating not saved'); setMy(mine); } };
  return (
    <span className="qn-stars" title={my ? `Your rating: ${my}/5` : 'Rate this'}>
      <span role="radiogroup" aria-label="Rating out of 5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={my === n} aria-label={`${n} star`} className={n <= shown ? 'on' : ''}
            onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)} onClick={() => go(n)}><Star size={15} fill={n <= shown ? 'currentColor' : 'none'} /></button>
        ))}
      </span>
      <small>{votes ? `${Number(value).toFixed(1)} (${votes})` : 'Rate'}</small>
      {err && <small className="qn-err">{err}</small>}
    </span>
  );
}

export function CopyBtn({ text, label = 'Copy', done = 'Copied', icon }: { text: string | (() => string); label?: string; done?: string; icon?: React.ReactNode }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="qn-btn" onClick={async () => { const t = typeof text === 'function' ? text() : text; if (!(await copyToClipboard(t))) window.prompt('Copy:', t); setOk(true); setTimeout(() => setOk(false), 1600); }}>
      {ok ? <Check size={13} /> : icon || <Copy size={13} />} {ok ? done : label}
    </button>
  );
}

export function IdChip({ id }: { id: string }) {
  return <CopyBtn text={id} label={id.slice(0, 8) + '…'} done="ID copied" icon={<Link2 size={12} />} />;
}

/** Clickable buttons for linked findings / outside links. */
export function LinkButtons({ links, kind = 'link' }: { links: QLink[]; kind?: 'link' | 'source' }) {
  if (!links?.length) return null;
  return (
    <div className={`qn-links qn-links--${kind}`}>
      {links.filter((l) => l.url || l.heading_id).map((l, i) => {
        const t = linkTarget(l);
        const label = l.label || (t.external ? t.href.replace(/^https?:\/\//, '') : 'Finding');
        return t.external
          ? <a key={i} className="qn-lbtn" href={t.href} target="_blank" rel="noopener noreferrer">{label} <ExternalLink size={12} /></a>
          : <Link key={i} className="qn-lbtn" to={t.href}>{label} <ArrowUpRight size={12} /></Link>;
      })}
    </div>
  );
}

export const fmtDate = (iso: string) => {
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' }).format(new Date(iso)); } catch { return iso.slice(0, 10); }
};
export const fmtDateTime = (iso: string) => {
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(iso)); } catch { return iso; }
};
