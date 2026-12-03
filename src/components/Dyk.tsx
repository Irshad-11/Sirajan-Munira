import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { X, ArrowRight, CalendarDays } from 'lucide-react';
import { DykEvent, DateInfo, Fx, bnNum, presetOf, useDyk, todaysEventSync, dateInfo, HIJRI_MONTHS_BN, HIJRI_MONTHS_EN, DykConfig, upcomingEvents, gregLongEn, gregShortEn } from '../lib/dyk';
import '../styles/dyk.css';

const N: Record<Fx, number> = { stars: 16, crescents: 7, petals: 14, lanterns: 8, ash: 22, dust: 18, rain: 26, none: 0 };
const GLYPH: Partial<Record<Fx, string>> = { stars: '✦', crescents: '☪', petals: '❀', lanterns: '●' };

/** Decorative layer. Pure CSS animation, pointer-events none, hidden for reduced motion. */
export function DykFx({ fx }: { fx: Fx }) {
  const n = N[fx];
  if (!n) return null;
  return (
    <div className={`dyk-fx dyk-fx--${fx}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const r = (k: number) => ((i * k * 9301 + 49297) % 233280) / 233280;
        return <i key={i} style={{ left: `${r(7) * 100}%`, top: `${r(13) * 100}%`, animationDelay: `${-r(5) * 9}s`, animationDuration: `${6 + r(11) * 8}s`, fontSize: `${0.6 + r(3) * 0.9}rem`, opacity: 0.35 + r(17) * 0.5 }}>{GLYPH[fx] || ''}</i>;
      })}
    </div>
  );
}

function DateBadge({ info, greg = true }: { info: DateInfo; greg?: boolean }) {
  return (
    <div className="dyk-date">
      <b>{bnNum(info.hDay)}</b>
      <span>{HIJRI_MONTHS_BN[info.hMonth - 1]}</span>
      <small>{bnNum(info.hYear)} হিজরি</small>
      {greg && <em>{info.gregText}</em>}
    </div>
  );
}

export function DykCard({ e, info, compact }: { e: DykEvent; info: DateInfo; compact?: boolean }) {
  const p = presetOf(e.style);
  const live = info.hMonth === e.month && info.hDay >= e.day && info.hDay <= Math.max(e.day, e.endDay || e.day);
  const cta = e.ctaUrl && e.ctaLabel ? (e.ctaUrl.startsWith('/') ? <Link to={e.ctaUrl} className="dyk-cta">{e.ctaLabel} <ArrowRight size={14} /></Link> : <a href={e.ctaUrl} target="_blank" rel="noopener noreferrer" className="dyk-cta">{e.ctaLabel} <ArrowRight size={14} /></a>) : null;
  return (
    <section className={`dyk dyk-${p.id} dyk-mood-${e.mood}${compact ? ' dyk--compact' : ''}`} aria-label={e.title}>
      <DykFx fx={p.fx} />
      <DateBadge greg={live} info={{ ...info, hMonth: e.month, hDay: live ? info.hDay : e.day }} />
      <div className="dyk-body">
        <p className="dyk-eyebrow"><CalendarDays size={13} aria-hidden="true" /> আপনি কি জানেন?</p>
        <h2>{e.heading}</h2>
        <p className="dyk-text">{e.text}</p>
        {e.note && <p className="dyk-note">{e.note}</p>}
        {cta}
      </div>
      {e.image && <img className="dyk-img" src={e.image} alt="" loading="lazy" />}
    </section>
  );
}

/** Section right under the hero. Renders nothing on days without an event. */
export function DykSection() {
  const { events, info, previewing } = useDyk();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '#did-you-know' || !events.length) return;
    const t = window.setTimeout(() => document.getElementById('did-you-know')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    return () => window.clearTimeout(t);
  }, [hash, events.length]);
  if (!events.length) return null;
  return (
    <div className="dyk-wrap" id="did-you-know">
      {previewing && <p className="dyk-preview">Preview only, not today's event</p>}
      {events.map((e) => <DykCard key={e.id} e={e} info={info} />)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top banner: slides down once per event occurrence, on any page; can be closed (slides up)
// ---------------------------------------------------------------------------
const SEEN = 'sm_dyk_seen';
const seenSet = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN) || '[]'); } catch { return []; } };

export function DykBanner() {
  const { events, info, previewing } = useDyk();
  const e = events.find((x) => x.banner?.enabled && x.enabled);
  const key = e ? `${e.id}:${info.hYear}` : '';
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!e || !key) return;
    if (!previewing && seenSet().includes(key)) return;
    setGone(false);
    const t = window.setTimeout(() => {
      setShown(true);
      if (!previewing) { try { localStorage.setItem(SEEN, JSON.stringify([...seenSet(), key].slice(-40))); } catch { /* ignore */ } }
    }, 900);
    return () => window.clearTimeout(t);
  }, [key, previewing]); // eslint-disable-line react-hooks/exhaustive-deps

  const nav = useNavigate();
  useEffect(() => {
    if (!shown) return;
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') close(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!e || gone) return null;
  const p = presetOf(e.style);
  const close = () => { setShown(false); window.setTimeout(() => setGone(true), 700); };
  const details = () => { close(); nav(`/${previewing ? `?dyk=${e.id}` : ''}#did-you-know`); };
  const ext = e.ctaUrl && e.ctaLabel ? e.ctaUrl : '';
  return (
    <div className={`dyk-ovl${shown ? ' is-in' : ''}`} role="dialog" aria-label={e.banner.heading || e.title} aria-hidden={!shown}>
      <div className="dyk-ovl__bg" onClick={close} />
      <div className={`dyk-banner dyk-${p.id} dyk-mood-${e.mood}`}>
        <DykFx fx={p.fx} />
        <button className="dyk-banner__x" onClick={close} aria-label="Close"><X size={20} /></button>
        <div className="dyk-banner__in">
          <p className="dyk-banner__date">{info.hijriText}<small>{info.gregText}</small></p>
          <h2>{e.banner.heading || e.title}</h2>
          {e.banner.text && <p className="dyk-banner__text">{e.banner.text}</p>}
          <div className="dyk-banner__act">
            <button className="dyk-banner__cta" onClick={details}>বিস্তারিত দেখুন <ArrowRight size={16} /></button>
            {ext && (ext.startsWith('/') ? <Link to={ext} className="dyk-banner__ghost" onClick={close}>{e.ctaLabel}</Link> : <a href={ext} className="dyk-banner__ghost" target="_blank" rel="noopener noreferrer">{e.ctaLabel}</a>)}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Effect classes for the splash screen (read synchronously, no flash). */
export function splashFx(): { cls: string; fx: Fx } | null {
  try {
    const e = todaysEventSync();
    if (!e || !e.splash || e.mood === 'calm') return null;
    const p = presetOf(e.style);
    return { cls: `dyk-${p.id} dyk-mood-${e.mood}`, fx: p.fx };
  } catch { return null; }
}
export { dateInfo };


/** Big, always-correct date: Hijri (live from the API) and Gregorian together. */
export function HijriHero({ info, admin }: { info: DateInfo; admin?: boolean }) {
  const now = new Date();
  return (
    <section className="hj-hero" aria-label="Today's date">
      <p className="hj-eyebrow"><CalendarDays size={14} aria-hidden="true" /> Today in Bangladesh</p>
      <h1 className="hj-date">{info.hijriText}</h1>
      <p className="hj-en">{info.hDay} {HIJRI_MONTHS_EN[info.hMonth - 1]} {info.hYear} AH</p>
      <p className="hj-greg"><b>{gregLongEn(now)}</b><span>{info.gregText}</span></p>
      {admin && <p className="hj-src">{info.source === 'api' ? 'Live from the Aladhan API' : 'Built-in calendar (API not reachable)'}</p>}
    </section>
  );
}

export function UpcomingList({ cfg, limit = 8, admin }: { cfg: DykConfig; limit?: number; admin?: boolean }) {
  const list = React.useMemo(() => upcomingEvents(cfg, limit), [cfg, limit]);
  if (!list.length) return null;
  return (
    <ol className="hj-up" aria-label="Upcoming events">
      {list.map((u) => {
        const p = presetOf(u.ev.style);
        return (
          <li key={u.ev.id} className={`hj-up__row dyk-${p.id}${u.today ? ' is-today' : ''}`}>
            <div className="hj-up__date"><b>{bnNum(u.hDay)}</b><span>{HIJRI_MONTHS_BN[u.hMonth - 1]}</span></div>
            <div className="hj-up__body">
              <h3>{u.ev.title}</h3>
              <p>{HIJRI_MONTHS_BN[u.hMonth - 1]} {bnNum(u.hDay)}, {bnNum(u.hYear)} হিজরি <i>·</i> {gregShortEn(u.date)}</p>
            </div>
            <span className="hj-up__in">{u.today ? 'Today' : u.inDays === 1 ? 'Tomorrow' : `in ${u.inDays} days`}</span>
            {admin && <Link className="hj-up__prev" to={`/?dyk=${u.ev.id}`}>Preview</Link>}
          </li>
        );
      })}
    </ol>
  );
}

/** Slim band on the home page: today's date, big and clear, plus the next event. */
export function DateBand() {
  const { cfg, info } = useDyk();
  const next = React.useMemo(() => upcomingEvents(cfg, 1)[0], [cfg]);
  return (
    <div className="hj-band">
      <Link to="/events" className="hj-band__in" aria-label="Open the events calendar">
        <span className="hj-band__main"><b>{info.hijriText}</b><small>{gregLongEn(new Date())}</small></span>
        {next && <span className="hj-band__next"><em>{next.today ? 'Today' : next.inDays === 1 ? 'Tomorrow' : `In ${next.inDays} days`}</em> {next.ev.title}</span>}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}
