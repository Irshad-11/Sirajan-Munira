import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Check, ExternalLink, ArrowUpRight, Link2, UserRound, BookOpen, Globe } from 'lucide-react';
import { QPerson, QTag, QTopic, QQuestion, QAnswer, QLink, listPeople, listTopics, listTags, listQuestions, listAnswers, linkTarget } from '../../lib/qna';
import { copyToClipboard } from '../../lib/richtext';
import { usePageCrumbs } from '../../lib/crumbs';
import '../../styles/qna.css';
import '../../styles/qna-min.css';

const FERKA_COLORS = ['#3f6b5a', '#8a4b4b', '#4f5f86', '#8a7a4a'];
export interface QnaData {
  loading: boolean; error: string; people: QPerson[]; topics: QTopic[]; tags: QTag[]; questions: QQuestion[]; answers: QAnswer[];
  kids: Record<string, QQuestion[]>; ferkaOf: (a: QAnswer) => string; ferkaColor: (name: string) => string; ferkaList: string[]; rootOf: (q: QQuestion) => QQuestion; personById: Record<string, QPerson>; topicById: Record<string, QTopic>; tagById: Record<string, QTag>; reload: () => Promise<void>;
}

/** One shared loader for the list page, question page, profile pages. */
export function useQna(): QnaData {
  const [s, setS] = useState({ loading: true, error: '', people: [] as QPerson[], topics: [] as QTopic[], tags: [] as QTag[], questions: [] as QQuestion[], answers: [] as QAnswer[] });
  const load = useCallback(async () => {
    try {
      const [people, topics, tags, questions, answers] = await Promise.all([listPeople(), listTopics(), listTags(), listQuestions(), listAnswers()]);
      setS({ loading: false, error: '', people, topics, tags, questions, answers });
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
  usePageCrumbs(items);
  return null;
}

export function Avatar({ p, size = 40 }: { p?: QPerson | null; size?: number }) {
  const init = (p?.name || '?').trim().slice(0, 1);
  return p?.avatar_url
    ? <img className="qn-av" src={p.avatar_url} alt="" style={{ width: size, height: size }} loading="lazy" />
    : <span className="qn-av qn-av--ph" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{init || <UserRound size={size * 0.5} />}</span>;
}

/** Admin-set importance, read-only for visitors: one star filled value/5, with the number. */
export function Importance({ value, label = false }: { value?: number | null; label?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (!value) return null;
  const w = (24 * Math.max(0, Math.min(5, value))) / 5;
  const star = 'M12 2.6l2.8 6.1 6.6.7-4.9 4.5 1.4 6.5L12 17.1l-5.9 3.3 1.4-6.5L2.6 9.4l6.6-.7z';
  return (
    <span className="mq-imp" title={`Importance ${value} of 5`} aria-label={`Importance ${value} of 5`} role="img">
      {label && <span className="mq-imp__l">Importance</span>}
      <svg className="mq-imp__s" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <defs><clipPath id={`st${id}`}><rect x="0" y="0" width={w} height="24" /></clipPath></defs>
        <path d={star} className="mq-imp__bg" />
        <path d={star} className="mq-imp__fg" clipPath={`url(#st${id})`} />
      </svg>
      <span className="mq-imp__n">{value}<small>/5</small></span>
    </span>
  );
}

/** Overlapping small avatars (people who answered). */
export function AvatarStack({ people, size = 22, max = 5 }: { people: QPerson[]; size?: number; max?: number }) {
  if (!people.length) return null;
  const extra = people.length - max;
  return (
    <span className="mq-stack" aria-hidden="true">
      {people.slice(0, max).map((p) => <Avatar key={p.id} p={p} size={size} />)}
      {extra > 0 && <span className="mq-stack__more" style={{ width: size, height: size }}>+{extra}</span>}
    </span>
  );
}

/** Shows the first part of long content with a "Read more" link; short content is shown whole. */
export function Clamp({ children, lines = 6, more = 'Read more', less = 'Show less', className = '' }: { children: React.ReactNode; lines?: number; more?: string; less?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const max = `${lines * 1.8}em`;
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const check = () => { if (!open) setLong(el.scrollHeight > el.clientHeight + 4); };
    check();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null; ro?.observe(el);
    return () => ro?.disconnect();
  }, [open, children]);
  return (
    <div className={`mq-clamp${long && !open ? ' is-cut' : ''} ${className}`}>
      <div ref={ref} className="mq-clamp__in" style={open ? undefined : { maxHeight: max }}>{children}</div>
      {(long || open) && <button ref={btn} type="button" className="mq-lk mq-clamp__btn" aria-expanded={open} onClick={() => {
        if (!open) { setOpen(true); return; }
        setOpen(false);
        // Collapsing: keep the reader where the text is cut, instead of leaving them far below.
        requestAnimationFrame(() => { const b = btn.current; if (!b) return; const r = b.getBoundingClientRect(); if (r.top < 0 || r.bottom > window.innerHeight) b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); });
      }}>{open ? less : more}</button>}
    </div>
  );
}

export function CopyBtn({ text, label = 'Copy', done = 'Copied', icon, plain }: { text: string | (() => string); label?: string; done?: string; icon?: React.ReactNode; plain?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className={plain ? 'mq-lk' : 'qn-btn'} onClick={async () => { const t = typeof text === 'function' ? text() : text; if (!(await copyToClipboard(t))) window.prompt('Copy:', t); setOk(true); setTimeout(() => setOk(false), 1600); }}>
      {!plain && (ok ? <Check size={13} /> : icon || <Copy size={13} />)} {ok ? done : label}
    </button>
  );
}

export function IdChip({ id, plain }: { id: string; plain?: boolean }) {
  return <CopyBtn text={id} label={plain ? 'ID ' + id.slice(0, 8) : id.slice(0, 8) + '…'} done="ID copied" icon={<Link2 size={12} />} plain={plain} />;
}

/** Clickable buttons for linked findings / outside links. */
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
/** Sources and related links as a small numbered list, so they stand out from the text. */
export function LinkButtons({ links, kind = 'link' }: { links: QLink[]; kind?: 'link' | 'source' }) {
  const items = (links || []).filter((l) => l.url || l.heading_id);
  if (!items.length) return null;
  return (
    <div className={`mq-src mq-src--${kind}${items.length === 1 ? ' is-one' : ''}`}>
      <span className="mq-src__h">{kind === 'source' ? (items.length > 1 ? 'Sources' : 'Source') : 'Related'}</span>
      <ol>
        {items.map((l, i) => {
          const t = linkTarget(l);
          const h = t.external ? host(t.href) : '';
          const label = l.label || (t.external ? h || t.href : 'Finding');
          const Icon = t.external ? Globe : BookOpen;
          const inner = <><Icon size={13} aria-hidden="true" className="mq-src__i" /><span className="mq-src__l">{label}</span>{h && h !== label && <small>{h}</small>}</>;
          return <li key={i}>{t.external ? <a href={t.href} target="_blank" rel="noopener noreferrer">{inner}</a> : <Link to={t.href}>{inner}</Link>}</li>;
        })}
      </ol>
    </div>
  );
}

// "⋯" menus are <details>: close them on an outside tap, on Escape, and after choosing an item.
// When one opens, its box is placed where there is room: below, above, then to the left or right of the
// button, always kept inside the screen (on a phone a menu used to open off the left edge).
const MENU_GAP = 6, MENU_EDGE = 8;
export function placeMenu(d: HTMLDetailsElement) {
  const box = d.querySelector<HTMLElement>(':scope > .qn-menu__box');
  const sum = d.querySelector<HTMLElement>(':scope > summary');
  if (!box || !sum) return;
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  // measure the box at its natural width (inside the narrow <details> it would otherwise wrap every item)
  box.style.cssText = 'position:absolute;left:0;top:0;right:auto;bottom:auto;margin:0;max-height:none;max-width:none;width:max-content;visibility:hidden';
  const w = Math.min(box.offsetWidth, vw - MENU_EDGE * 2);
  box.style.width = `${w}px`;
  const h = box.offsetHeight;
  const a = sum.getBoundingClientRect(), base = d.getBoundingClientRect();
  const room = { below: vh - a.bottom - MENU_GAP - MENU_EDGE, above: a.top - MENU_GAP - MENU_EDGE, right: vw - a.right - MENU_GAP - MENU_EDGE, left: a.left - MENU_GAP - MENU_EDGE };
  const clampX = (x: number) => Math.max(MENU_EDGE, Math.min(x, vw - w - MENU_EDGE));
  const clampY = (y: number) => Math.max(MENU_EDGE, Math.min(y, vh - Math.min(h, vh - MENU_EDGE * 2) - MENU_EDGE));
  // horizontal start for below/above: line up with the button's right edge, or its left edge when that fits better
  const alignX = clampX(a.right - w >= MENU_EDGE ? a.right - w : a.left);
  let x: number, y: number, maxH = 0, side: string;
  if (room.below >= h) { side = 'below'; x = alignX; y = a.bottom + MENU_GAP; }
  else if (room.above >= h) { side = 'above'; x = alignX; y = a.top - MENU_GAP - h; }
  else if (room.left >= w) { side = 'left'; x = a.left - MENU_GAP - w; y = clampY(a.top + a.height / 2 - h / 2); }
  else if (room.right >= w) { side = 'right'; x = a.right + MENU_GAP; y = clampY(a.top + a.height / 2 - h / 2); }
  else if (room.below >= room.above) { side = 'below'; x = alignX; y = a.bottom + MENU_GAP; maxH = room.below; }
  else { side = 'above'; maxH = room.above; x = alignX; y = a.top - MENU_GAP - Math.min(h, maxH); }
  box.style.left = `${Math.round(x - base.left)}px`;
  box.style.top = `${Math.round(y - base.top)}px`;
  if (maxH) { box.style.maxHeight = `${Math.max(120, Math.floor(maxH))}px`; box.style.overflowY = 'auto'; }
  box.dataset.side = side;
  box.style.visibility = '';
}
if (typeof document !== 'undefined' && !(window as any).__mqMenus) {
  (window as any).__mqMenus = true;
  const closeAll = (except?: Node | null) => document.querySelectorAll('details.qn-menu[open]').forEach((d) => { if (!except || !d.contains(except)) d.removeAttribute('open'); });
  const placeOpen = () => document.querySelectorAll<HTMLDetailsElement>('details.qn-menu[open]').forEach(placeMenu);
  document.addEventListener('pointerdown', (e) => closeAll(e.target as Node), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
  document.addEventListener('click', (e) => { const el = (e.target as Element)?.closest?.('.qn-menu__box button, .qn-menu__box a'); if (el) el.closest('details')?.removeAttribute('open'); });
  // 'toggle' does not bubble, but it does pass through the capture phase
  document.addEventListener('toggle', (e) => { const d = e.target as HTMLElement; if (d instanceof HTMLDetailsElement && d.classList.contains('qn-menu') && d.open) placeMenu(d); }, true);
  window.addEventListener('resize', placeOpen);
}

export const fmtDate = (iso: string) => {
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' }).format(new Date(iso)); } catch { return iso.slice(0, 10); }
};
export const fmtDateTime = (iso: string) => {
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(iso)); } catch { return iso; }
};
