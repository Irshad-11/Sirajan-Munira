import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { BarChart3, TrendingUp, TrendingDown, Users, Smartphone, Clock, BookOpen, Lightbulb, AlertTriangle, RefreshCw, DatabaseBackup, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { firstLineOf } from '../lib/richtext';
import { useAdmin } from '../lib/context';
import { usePageCrumbs } from '../lib/crumbs';
import '../styles/admin.css';

// ---------------------------------------------------------------------------
// Analytics: turns the raw view/interaction log into answers — who reads, what, when, from where,
// and what in the archive needs attention. Data: analytics_events (anonymous visitor id only; the optional
// `meta` column adds device class, referring site and language) plus the content tables for names.
// ---------------------------------------------------------------------------

type Ev = { event_type: string; target_type: string; target_id: string | null; anon_visitor_id: string; created_at: string; meta?: any };
const RANGES = [{ id: 7, label: '7 days' }, { id: 30, label: '30 days' }, { id: 90, label: '90 days' }, { id: 365, label: '12 months' }, { id: 0, label: 'All time' }];
const TZ = 'Asia/Dhaka';
const DAY = 86400000;
const SITE_LABEL: Record<string, string> = { landing: 'Home page', search: 'Search', bookshelf: 'Bookshelf', collections: 'Collections', bookmarks: 'Bookmarks', qna: 'QnA list', events: 'Events / calendar' };
const DEV_COLORS: Record<string, string> = { mobile: '#a4501f', desktop: '#2f6fb3', tablet: '#3f8a5a', unknown: '#9aa0a6' };
const PALETTE = ['#a4501f', '#2f6fb3', '#3f8a5a', '#8a5bb0', '#c08a1e', '#2a8a8a', '#9aa0a6'];

const dhakaParts = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 6 * 3600000); // Asia/Dhaka is UTC+6 all year
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), wd: d.getUTCDay() };
};
const fmtNum = (n: number) => n.toLocaleString('en-US');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

async function fetchAll<T>(build: (from: number) => any, cap = 100000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await build(from);
    if (error) throw error;
    out.push(...((data as T[]) || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function loadEvents(since: string | null): Promise<{ rows: Ev[]; hasMeta: boolean }> {
  const run = (cols: string) => fetchAll<Ev>((from) => {
    let q = supabase.from('analytics_events').select(cols).order('created_at', { ascending: true }).range(from, from + 999);
    if (since) q = q.gte('created_at', since);
    return q;
  });
  try { return { rows: await run('event_type,target_type,target_id,anon_visitor_id,created_at,meta'), hasMeta: true }; }
  catch { return { rows: await run('event_type,target_type,target_id,anon_visitor_id,created_at'), hasMeta: false }; }
}

/** A query that never throws (missing table → empty). */
const safe = (q: any): Promise<{ data: any[] }> => Promise.resolve(q).then((r: any) => (r?.error ? { data: [] } : r), () => ({ data: [] }));

/** id, book, page and title of the findings that appear in the log (title_text column, or the first line of the content). */
async function loadHeadingNames(ids: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const part = ids.slice(i, i + 150);
    const r = await supabase.from('headings').select('id,book_id,page_number,title_text').in('id', part);
    if (!r.error) { out.push(...(r.data || [])); continue; }
    const fb = await supabase.from('headings').select('id,book_id,page_number,content').in('id', part);
    out.push(...((fb.data as any[]) || []).map((h) => ({ ...h, title_text: firstLineOf(h.content, 120) })));
  }
  return out;
}

function Delta({ now, before }: { now: number; before: number | null }) {
  if (before === null) return null;
  if (!before) return now ? <span className="adm-delta adm-delta--up">new</span> : null;
  const d = Math.round(((now - before) / before) * 100);
  const cls = d > 2 ? 'up' : d < -2 ? 'down' : 'flat';
  return <span className={`adm-delta adm-delta--${cls}`}>{d > 0 ? '▲' : d < 0 ? '▼' : '•'} {Math.abs(d)}% vs previous</span>;
}

function TrendChart({ days, views, readers }: { days: string[]; views: number[]; readers: number[] }) {
  const W = 760, H = 210, L = 34, B = 24, T = 10, R = 8;
  const max = Math.max(1, ...views);
  // round the top of the axis to 1, 2 or 5 × 10^n so the grid labels are whole, readable numbers
  const mag = 10 ** Math.floor(Math.log10(max / 4 || 1));
  const stepV = [1, 2, 5, 10].map((m) => m * mag).find((st) => st * 4 >= max) || mag * 10;
  const nice = stepV * 4;
  const bw = (W - L - R) / Math.max(1, days.length);
  const y = (v: number) => T + (H - T - B) * (1 - v / nice);
  const pts = readers.map((v, i) => `${L + bw * i + bw / 2},${y(v)}`).join(' ');
  const every = Math.ceil(days.length / 8);
  return (
    <svg className="an-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily page views and unique readers">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line className="grid" x1={L} x2={W - R} y1={y(nice * f)} y2={y(nice * f)} /><text x={L - 5} y={y(nice * f) + 3} textAnchor="end">{Math.round(nice * f)}</text></g>)}
      {views.map((v, i) => <rect key={i} className="bar" x={L + bw * i + bw * 0.15} y={y(v)} width={Math.max(1, bw * 0.7)} height={H - B - y(v)}><title>{`${days[i]}: ${v} views, ${readers[i]} readers`}</title></rect>)}
      {days.length > 1 && <polyline className="line" points={pts} />}
      {days.length <= 31 && readers.map((v, i) => <circle key={i} className="dot" cx={L + bw * i + bw / 2} cy={y(v)} r={2.2} />)}
      {days.map((d, i) => (i % every === 0 ? <text key={d} x={L + bw * i + bw / 2} y={H - 8} textAnchor="middle">{d.slice(5).replace('-', '/')}</text> : null))}
    </svg>
  );
}

function Rank({ rows, empty, plain }: { rows: { key: string; title: React.ReactNode; sub?: React.ReactNode; n: number; n2?: string }[]; empty: string; plain?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return <p className="adm-muted adm-small">{empty}</p>;
  return (
    <ol className={`an-rank${plain ? ' an-rank--plain' : ''}`}>
      {rows.map((r) => (
        <li key={r.key}>
          <span className="t">{r.title}{r.sub && <small>{r.sub}</small>}</span>
          <span className="n">{fmtNum(r.n)}{r.n2 && <small>{r.n2}</small>}</span>
          <span className="bar"><span style={{ width: `${(r.n / max) * 100}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}

function Split({ items }: { items: { k: string; n: number; c: string; label: string }[] }) {
  const total = items.reduce((s, x) => s + x.n, 0) || 1;
  return (
    <>
      <div className="an-split" aria-hidden="true">{items.map((x) => <span key={x.k} style={{ width: `${(x.n / total) * 100}%`, background: x.c }} />)}</div>
      <ul className="an-split-l">{items.map((x) => <li key={x.k}><span><i style={{ background: x.c }} />{x.label}</span><b>{pct(x.n, total)}% <small className="adm-muted">({fmtNum(x.n)})</small></b></li>)}</ul>
    </>
  );
}

export default function Analytics() {
  const { isAdmin, loading } = useAdmin();
  usePageCrumbs([{ to: '/', label: 'Home' }, { label: 'Admin' }, { label: 'Analytics' }]);
  const [range, setRange] = useState(30);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [err, setErr] = useState('');
  const [events, setEvents] = useState<Ev[]>([]);
  const [hasMeta, setHasMeta] = useState(true);
  const [names, setNames] = useState<{ books: Record<string, any>; headings: Record<string, any>; cats: Record<string, string>; qs: Record<string, string> }>({ books: {}, headings: {}, cats: {}, qs: {} });
  const [content, setContent] = useState<any>(null);
  const [tick, setTick] = useState(0);

  // range window + the same-length window before it (for comparisons)
  const now = Date.now();
  const start = range ? now - range * DAY : 0;
  const prevStart = range ? now - 2 * range * DAY : 0;

  useEffect(() => {
    if (!isAdmin) return;
    let off = false;
    setState('loading');
    (async () => {
      try {
        const { rows, hasMeta } = await loadEvents(range ? new Date(prevStart).toISOString() : null);
        if (off) return;
        setEvents(rows); setHasMeta(hasMeta);
        // names for what appears in the log
        const ids = (t: string) => [...new Set(rows.filter((r) => r.target_type === t && r.target_id).map((r) => r.target_id as string))];
        const hIds = ids('heading').filter((x) => /^[0-9a-f-]{36}$/i.test(x));
        const qIds = ids('site').filter((x) => x.startsWith('qna:')).map((x) => x.slice(4));
        const [books, cats, heads, qs, hAll, qAll, aAll, msgs] = await Promise.all([
          supabase.from('books').select('id,title,slug,visibility,created_at'),
          supabase.from('categories').select('id,name'),
          loadHeadingNames(hIds),
          qIds.length ? supabase.from('qna_questions').select('id,title').in('id', qIds.slice(0, 500)) : Promise.resolve({ data: [] }),
          fetchAll<any>((from) => supabase.from('headings').select('id,book_id,page_number,created_at').order('id').range(from, from + 999)).catch(() => []),
          safe(supabase.from('qna_questions').select('id,parent_id,visibility,created_at')),
          safe(supabase.from('qna_answers').select('question_id,visibility')),
          safe(supabase.from('messages').select('id,read,created_at')),
        ]);
        if (off) return;
        const bookMap = Object.fromEntries(((books as any).data || []).map((b: any) => [b.id, b]));
        setNames({
          books: bookMap,
          headings: Object.fromEntries((heads as any[]).map((h: any) => [h.id, h])),
          cats: Object.fromEntries(((cats as any).data || []).map((c: any) => [c.id, c.name])),
          qs: Object.fromEntries((((qs as any).data) || []).map((q: any) => [q.id, q.title])),
        });
        setContent({ books: (books as any).data || [], headings: hAll as any[], cats: (cats as any).data || [], qs: (qAll as any).data || [], answers: (aAll as any).data || [], msgs: (msgs as any).data || [] });
        setState('ready');
      } catch (e: any) { if (!off) { setErr(e?.message || 'Could not load analytics'); setState('error'); } }
    })();
    return () => { off = true; };
  }, [isAdmin, range, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = useMemo(() => {
    const cur = events.filter((e) => +new Date(e.created_at) >= start);
    const prev = range ? events.filter((e) => +new Date(e.created_at) >= prevStart && +new Date(e.created_at) < start) : null;
    const views = cur.filter((e) => e.event_type === 'view');
    const readers = new Set(cur.map((e) => e.anon_visitor_id));
    const prevReaders = prev ? new Set(prev.map((e) => e.anon_visitor_id)) : null;
    const opens = cur.filter((e) => e.target_type === 'heading').length;
    // per day
    const firstDay = range ? new Date(start) : (cur[0] ? new Date(cur[0].created_at) : new Date());
    const nDays = Math.max(1, Math.ceil((now - +firstDay) / DAY));
    const step = nDays > 120 ? 7 : 1; // weekly buckets for long ranges
    const buckets: string[] = [];
    for (let i = 0; i < nDays; i += step) buckets.push(dhakaParts(new Date(+firstDay + i * DAY).toISOString()).day);
    const idx = (iso: string) => Math.min(buckets.length - 1, Math.floor((+new Date(iso) - +firstDay) / DAY / step));
    const vDay = buckets.map(() => 0); const rDay = buckets.map(() => new Set<string>());
    cur.forEach((e) => { const i = idx(e.created_at); if (i < 0) return; if (e.event_type === 'view') vDay[i]++; rDay[i].add(e.anon_visitor_id); });
    // loyalty: distinct days per reader
    const daysBy = new Map<string, Set<string>>();
    cur.forEach((e) => { const d = dhakaParts(e.created_at).day; (daysBy.get(e.anon_visitor_id) || daysBy.set(e.anon_visitor_id, new Set()).get(e.anon_visitor_id)!).add(d); });
    const freq = { one: 0, few: 0, week: 0, loyal: 0 };
    daysBy.forEach((s) => { const n = s.size; if (n === 1) freq.one++; else if (n <= 3) freq.few++; else if (n <= 7) freq.week++; else freq.loyal++; });
    const returning = [...daysBy.values()].filter((s) => s.size > 1).length;
    const newReaders = prevReaders ? [...readers].filter((v) => !prevReaders.has(v)).length : null;
    // heatmap weekday × hour
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
    cur.forEach((e) => { const p = dhakaParts(e.created_at); heat[p.wd][p.hour]++; });
    let peak = { wd: 0, hour: 0, n: 0 }; heat.forEach((row, wd) => row.forEach((n, hour) => { if (n > peak.n) peak = { wd, hour, n }; }));
    // tops
    const top = (type: string, filter?: (id: string) => boolean) => {
      const m = new Map<string, { n: number; v: Set<string>; p: number }>();
      cur.filter((e) => e.target_type === type && e.target_id && (!filter || filter(e.target_id))).forEach((e) => { const x = m.get(e.target_id!) || { n: 0, v: new Set(), p: 0 }; x.n++; x.v.add(e.anon_visitor_id); m.set(e.target_id!, x); });
      prev?.filter((e) => e.target_type === type && e.target_id && m.has(e.target_id)).forEach((e) => { m.get(e.target_id!)!.p++; });
      return [...m.entries()].map(([id, x]) => ({ id, n: x.n, readers: x.v.size, prev: x.p })).sort((p, q) => q.n - p.n);
    };
    const books = top('book'); const heads = top('heading'); const cats = top('category');
    const sections = top('site', (id) => !id.startsWith('qna:')); const qna = top('site', (id) => id.startsWith('qna:'));
    // audience (meta)
    const withMeta = cur.filter((e) => e.meta && typeof e.meta === 'object');
    const count = (key: string, norm: (v: string) => string = (v) => v) => { const m = new Map<string, Set<string>>(); withMeta.forEach((e) => { const v = norm(String(e.meta[key] || '')); (m.get(v) || m.set(v, new Set()).get(v)!).add(e.anon_visitor_id); }); return [...m.entries()].map(([k, s]) => ({ k, n: s.size })).sort((p, q) => q.n - p.n); };
    const devices = count('device', (v) => v || 'unknown');
    const refs = count('ref', (v) => (!v ? 'Direct / unknown' : /google\./.test(v) ? 'Google' : /facebook|fb\.|m\.facebook/.test(v) ? 'Facebook' : /chatgpt|openai/.test(v) ? 'ChatGPT' : /whatsapp/.test(v) ? 'WhatsApp' : /^t\.co$|twitter|x\.com/.test(v) ? 'X / Twitter' : /bing/.test(v) ? 'Bing' : /claude|anthropic/.test(v) ? 'Claude' : /gemini|bard/.test(v) ? 'Gemini' : /youtube/.test(v) ? 'YouTube' : v));
    const langs = count('lang', (v) => (v === 'bn' ? 'বাংলা (bn)' : v === 'en' ? 'English (en)' : v || 'unknown'));
    return { cur, prev, views: views.length, prevViews: prev ? prev.filter((e) => e.event_type === 'view').length : null, readers: readers.size, prevReaders: prevReaders ? prevReaders.size : null, opens, prevOpens: prev ? prev.filter((e) => e.target_type === 'heading').length : null,
      buckets, vDay, rDay: rDay.map((s) => s.size), step, returning, newReaders, freq, heat, peak, books, heads, cats, sections, qna, devices, refs, langs, metaShare: pct(withMeta.length, cur.length), nDays };
  }, [events, start, prevStart, range]); // eslint-disable-line react-hooks/exhaustive-deps

  const health = useMemo(() => {
    if (!content) return null;
    const visibleBooks = content.books.filter((b: any) => b.visibility);
    const perBook = new Map<string, number>(); content.headings.forEach((h: any) => perBook.set(h.book_id, (perBook.get(h.book_id) || 0) + 1));
    const opened = new Set(a.cur.filter((e) => e.target_type === 'heading').map((e) => e.target_id));
    const pub = new Set(visibleBooks.map((b: any) => b.id));
    const pubHeads = content.headings.filter((h: any) => pub.has(h.book_id));
    const answered = new Set(content.answers.filter((x: any) => x.visibility).map((x: any) => x.question_id));
    const mainQs = content.qs.filter((q: any) => q.visibility && !q.parent_id);
    const monthly = new Map<string, number>(); content.headings.forEach((h: any) => { const m = String(h.created_at || '').slice(0, 7); if (m) monthly.set(m, (monthly.get(m) || 0) + 1); });
    const months = [...monthly.entries()].sort().slice(-12);
    return {
      noPage: pubHeads.filter((h: any) => !h.page_number).length,
      emptyBooks: visibleBooks.filter((b: any) => !perBook.get(b.id)).map((b: any) => b),
      hiddenBooks: content.books.length - visibleBooks.length,
      neverOpened: pubHeads.filter((h: any) => !opened.has(h.id)).length,
      totalFindings: pubHeads.length,
      unanswered: mainQs.filter((q: any) => !answered.has(q.id)).length, mainQs: mainQs.length,
      unread: content.msgs.filter((m: any) => !m.read).length,
      months,
    };
  }, [content, a.cur]);

  if (loading) return null;
  if (!isAdmin) return <Navigate to="/" replace />;

  const bookTitle = (id: string) => names.books[id]?.title || `Book ${id.slice(0, 8)}`;
  const bookLink = (id: string) => (names.books[id] ? `/book/${names.books[id].slug}` : null);
  const head = (id: string) => names.headings[id];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? 'am' : 'pm'}`;
  const heatMax = Math.max(1, ...a.heat.flat());

  // plain-language findings for the top of the page
  const insights: { icon: React.ReactNode; text: React.ReactNode }[] = [];
  if (state === 'ready') {
    if (a.prevViews !== null && a.prevViews > 0) { const d = Math.round(((a.views - a.prevViews) / a.prevViews) * 100); insights.push({ icon: d >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />, text: <>Page views are <b>{d >= 0 ? 'up' : 'down'} {Math.abs(d)}%</b> compared with the previous {range} days ({fmtNum(a.prevViews)} → {fmtNum(a.views)}).</> }); }
    if (a.books[0]) insights.push({ icon: <BookOpen size={16} />, text: <>Most read book: <b>{bookTitle(a.books[0].id)}</b> — {fmtNum(a.books[0].n)} views by {fmtNum(a.books[0].readers)} readers.</> });
    if (a.heads[0] && head(a.heads[0].id)) insights.push({ icon: <Sparkles size={16} />, text: <>Most opened finding: <b>{head(a.heads[0].id).title_text || 'untitled'}</b> ({bookTitle(head(a.heads[0].id).book_id)}, p.{head(a.heads[0].id).page_number || '—'}).</> });
    if (a.readers) insights.push({ icon: <Users size={16} />, text: <><b>{pct(a.returning, a.readers)}%</b> of readers came back on more than one day{a.newReaders !== null ? <>; <b>{fmtNum(a.newReaders)}</b> are new this period</> : null}.</> });
    const dev = a.devices.filter((x) => x.k !== 'unknown');
    if (dev.length) { const tot = dev.reduce((s, x) => s + x.n, 0); insights.push({ icon: <Smartphone size={16} />, text: <>Most readers use <b>{dev[0].k}</b> ({pct(dev[0].n, tot)}%). {dev[0].k === 'mobile' ? 'Check new pages on a phone first.' : ''}</> }); }
    if (a.peak.n) insights.push({ icon: <Clock size={16} />, text: <>Busiest time: <b>{WD[a.peak.wd]} around {hourLabel(a.peak.hour)}</b> (Dhaka time) — a good moment to publish.</> });
    const ref = a.refs.find((x) => x.k !== 'Direct / unknown'); if (ref) insights.push({ icon: <TrendingUp size={16} />, text: <>Top outside source of readers: <b>{ref.k}</b> ({fmtNum(ref.n)} readers).</> });
    if (health?.noPage) insights.push({ icon: <AlertTriangle size={16} />, text: <><b>{health.noPage}</b> published findings have no original-PDF page number yet.</> });
  }

  return (
    <div className="page adm-page">
      <header className="adm-head">
        <p className="adm-kicker"><BarChart3 size={14} /> Admin</p>
        <h1>Analytics</h1>
        <p className="adm-lead">Readers, what they read, when and from where — and what in the archive needs attention. Visitors are anonymous (a random id per browser); no names, emails or IP addresses are stored here.</p>
        <button className="adm-btn" onClick={() => setTick((t) => t + 1)}><RefreshCw size={14} /> Refresh</button>
      </header>

      <div className="an-range" role="group" aria-label="Time range">{RANGES.map((r) => <button key={r.id} className={range === r.id ? 'on' : ''} onClick={() => setRange(r.id)}>{r.label}</button>)}</div>

      {state === 'loading' && <p className="adm-muted"><Loader2 size={14} className="spin" /> Loading…</p>}
      {state === 'error' && <p className="adm-err">{err}</p>}
      {state === 'ready' && (
        <>
          <section className="adm-kpis" aria-label="Summary">
            <div className="adm-kpi"><span>{fmtNum(a.views)}</span><small>Page views</small><Delta now={a.views} before={a.prevViews} /></div>
            <div className="adm-kpi"><span>{fmtNum(a.readers)}</span><small>Unique readers</small><Delta now={a.readers} before={a.prevReaders} /></div>
            <div className="adm-kpi"><span>{fmtNum(a.opens)}</span><small>Findings opened / used</small><Delta now={a.opens} before={a.prevOpens} /></div>
            <div className="adm-kpi"><span>{a.readers ? (a.cur.length / a.readers).toFixed(1) : '0'}</span><small>Actions per reader</small></div>
            <div className="adm-kpi"><span>{pct(a.returning, a.readers)}%</span><small>Readers who came back (2+ days)</small></div>
            <div className="adm-kpi"><span>{fmtNum(Math.round(a.views / Math.max(1, a.nDays)))}</span><small>Views per day (average)</small></div>
          </section>

          {insights.length > 0 && (
            <section className="adm-card">
              <h2><Lightbulb size={17} /> What stands out</h2>
              <ul className="an-insights">{insights.map((x, i) => <li key={i}>{x.icon}<span>{x.text}</span></li>)}</ul>
            </section>
          )}

          <section className="adm-card">
            <h2>Daily activity <small>{a.step === 7 ? 'per week' : 'per day'}, Dhaka time</small></h2>
            <TrendChart days={a.buckets} views={a.vDay} readers={a.rDay} />
            <p className="an-legend"><span><i style={{ background: 'color-mix(in srgb, var(--accent) 55%, transparent)' }} />Page views</span><span><i style={{ background: '#2f6fb3' }} />Unique readers</span></p>
          </section>

          <div className="adm-grid2">
            <section className="adm-card">
              <h2>Most read books</h2>
              <Rank empty="No book views in this period." rows={a.books.slice(0, 8).map((b) => ({ key: b.id, title: bookLink(b.id) ? <Link to={bookLink(b.id)!}>{bookTitle(b.id)}</Link> : bookTitle(b.id), sub: `${fmtNum(b.readers)} readers${a.prev ? ` · previous: ${fmtNum(b.prev)}` : ''}`, n: b.n, n2: 'views' }))} />
            </section>
            <section className="adm-card">
              <h2>Most opened findings</h2>
              <Rank empty="No finding opened in this period." rows={a.heads.slice(0, 8).map((h) => { const x = head(h.id); return { key: h.id, title: x ? <Link to={`/f/${h.id}`}>{x.title_text || 'Untitled finding'}</Link> : <span className="adm-muted">Deleted finding {h.id.slice(0, 8)}</span>, sub: x ? `${bookTitle(x.book_id)} · p.${x.page_number || '—'} · ${fmtNum(h.readers)} readers` : undefined, n: h.n, n2: 'opens' }; })} />
            </section>
            <section className="adm-card">
              <h2>QnA questions read</h2>
              <Rank empty="No question views recorded yet (tracking starts with this version)." rows={a.qna.slice(0, 8).map((q) => ({ key: q.id, title: <Link to={`/qna/q/${q.id.slice(4)}`}>{names.qs[q.id.slice(4)] || 'Question ' + q.id.slice(4, 12)}</Link>, sub: `${fmtNum(q.readers)} readers`, n: q.n, n2: 'views' }))} />
            </section>
            <section className="adm-card">
              <h2>Collections and site sections</h2>
              <Rank empty="No views yet." rows={[...a.cats.map((c) => ({ key: 'c' + c.id, title: <Link to={`/collections/${c.id}`}>{names.cats[c.id] || 'Collection ' + c.id.slice(0, 8)}</Link>, sub: `collection · ${fmtNum(c.readers)} readers`, n: c.n, n2: 'views' })),
                ...a.sections.map((s) => ({ key: 's' + s.id, title: SITE_LABEL[s.id] || s.id, sub: `page · ${fmtNum(s.readers)} readers`, n: s.n, n2: 'views' }))].sort((p, q) => q.n - p.n).slice(0, 10)} />
            </section>
          </div>

          <section className="adm-card">
            <h2>When people read <small>weekday × hour, Dhaka time</small></h2>
            <div className="an-heat" role="img" aria-label={`Busiest: ${WD[a.peak.wd]} ${hourLabel(a.peak.hour)}`}>
              <span className="lbl" />{Array.from({ length: 24 }, (_, h) => <span key={h} className="hh">{h % 3 === 0 ? h : ''}</span>)}
              {a.heat.map((row, wd) => (
                <React.Fragment key={wd}>
                  <span className="lbl">{WD[wd]}</span>
                  {row.map((n, h) => <span key={h} title={`${WD[wd]} ${hourLabel(h)}: ${n}`} style={{ background: n ? `color-mix(in srgb, var(--accent) ${Math.round(12 + (n / heatMax) * 88)}%, transparent)` : 'color-mix(in srgb, var(--fg) 5%, transparent)' }} />)}
                </React.Fragment>
              ))}
            </div>
          </section>

          <div className="adm-grid3">
            <section className="adm-card">
              <h2>Devices <small>readers</small></h2>
              {hasMeta && a.devices.length ? <Split items={a.devices.map((d) => ({ k: d.k, n: d.n, c: DEV_COLORS[d.k] || '#9aa0a6', label: d.k }))} /> : <p className="adm-muted adm-small">Not recorded yet.</p>}
            </section>
            <section className="adm-card">
              <h2>Where readers come from <small>readers</small></h2>
              {hasMeta && a.refs.length ? <Split items={a.refs.slice(0, 6).map((d, i) => ({ k: d.k, n: d.n, c: PALETTE[i % PALETTE.length], label: d.k }))} /> : <p className="adm-muted adm-small">Not recorded yet.</p>}
            </section>
            <section className="adm-card">
              <h2>Reader loyalty <small>readers</small></h2>
              <Split items={[{ k: 'one', n: a.freq.one, c: '#c9b8a8', label: 'Came on 1 day' }, { k: 'few', n: a.freq.few, c: '#c08a1e', label: '2–3 days' }, { k: 'week', n: a.freq.week, c: '#a4501f', label: '4–7 days' }, { k: 'loyal', n: a.freq.loyal, c: '#6b2f12', label: '8+ days' }]} />
            </section>
          </div>
          {(!hasMeta || a.metaShare < 100) && <p className="an-note">{!hasMeta ? 'Device, source and language need the column added by supabase/migrations/20261208_v11_security_backup.sql. Run it once; new visits are then recorded with this context.' : `Device and source are known for ${a.metaShare}% of the events in this period (older events were recorded before this was added).`}</p>}

          {health && (
            <div className="adm-grid2">
              <section className="adm-card">
                <h2>Content health</h2>
                <ul className="an-health">
                  <li className={health.noPage ? 'warn' : ''}><span>Findings without an original-PDF page number</span><b>{health.noPage}</b></li>
                  <li className={health.emptyBooks.length ? 'warn' : ''}><span>Public books without any finding{health.emptyBooks.length ? `: ${health.emptyBooks.slice(0, 3).map((b: any) => b.title).join(', ')}` : ''}</span><b>{health.emptyBooks.length}</b></li>
                  <li><span>Findings nobody opened in this period</span><b>{fmtNum(health.neverOpened)} / {fmtNum(health.totalFindings)}</b></li>
                  <li className={health.unanswered ? 'warn' : ''}><span>QnA questions still without an answer</span><b>{health.unanswered} / {health.mainQs}</b></li>
                  <li><span>Hidden books</span><b>{health.hiddenBooks}</b></li>
                  <li className={health.unread ? 'warn' : ''}><span>Unread messages</span><b><Link to="/contact">{health.unread}</Link></b></li>
                </ul>
              </section>
              <section className="adm-card">
                <h2>Findings added per month</h2>
                <Rank plain empty="No data." rows={health.months.slice().reverse().map(([m, n]: [string, number]) => ({ key: m, title: new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), n }))} />
              </section>
            </div>
          )}

          <p className="an-note">Backup, export and import moved to <Link to="/admin/backup"><DatabaseBackup size={12} /> Backend Backup</Link>.</p>
        </>
      )}
    </div>
  );
}
