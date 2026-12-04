import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { X, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Star, Moon, Sun, Heart, Flower2, Sparkles, Lamp, Leaf, Cloud, Droplet, BookOpen, Gift, Bell, Feather, Flame, Snowflake, Gem, type LucideIcon } from 'lucide-react';
import { DykEvent, DateInfo, Fx, FxDir, bnNum, presetOf, useDyk, todaysEventSync, dateInfo, bannerEvents, bannerDue, markBannerSeen, hijriMonths, gregMonths, HIJRI_MONTHS_BN, HIJRI_MONTHS_EN, DykConfig, upcomingEvents, gregLongEn, gregShortEn } from '../lib/dyk';
import { afterSplash } from '../lib/splashGate';
import '../styles/dyk.css';

/** The banner waits this long after the splash screen is gone (or after the page opens when there is no splash). */
const BANNER_DELAY_MS = 2500;

const N: Record<Fx, number> = { stars: 16, crescents: 7, petals: 14, lanterns: 8, ash: 22, dust: 18, rain: 26, none: 0 };
const GLYPH: Partial<Record<Fx, string>> = { stars: '✦', crescents: '☪', petals: '❀', lanterns: '●' };

export const FX_ICONS: Record<string, LucideIcon> = { star: Star, moon: Moon, sun: Sun, heart: Heart, flower: Flower2, sparkles: Sparkles, lamp: Lamp, leaf: Leaf, cloud: Cloud, drop: Droplet, book: BookOpen, gift: Gift, bell: Bell, feather: Feather, flame: Flame, snow: Snowflake, gem: Gem };

/** One floating item: `icon:name`, a pasted emoji/text, an `<svg …>` markup string, or an image URL. */
function FxGlyph({ g }: { g: string }) {
  const t = g.trim();
  if (t.startsWith('icon:')) { const I = FX_ICONS[t.slice(5)]; return I ? <I size="1em" strokeWidth={1.6} /> : null; }
  if (/^<svg[\s>]/i.test(t)) return <img alt="" src={`data:image/svg+xml;utf8,${encodeURIComponent(t)}`} />;
  if (/^https?:\/\//i.test(t)) return <img alt="" src={t} referrerPolicy="no-referrer" />;
  return <>{t}</>;
}

/** Decorative layer. Pure CSS animation, pointer-events none, hidden for reduced motion.
 *  Custom icons/direction/count (from the event) replace the preset's particles. */
export function DykFx({ fx, icons, dir, count }: { fx: Fx; icons?: string[]; dir?: FxDir; count?: number }) {
  const custom = (icons || []).filter((x) => x && x.trim());
  const n = custom.length ? Math.min(Math.max(count || 14, 3), 40) : N[fx];
  if (!n) return null;
  return (
    <div className={custom.length ? `dyk-fx dyk-fx--custom dyk-fxd--${dir || 'up'}` : `dyk-fx dyk-fx--${fx}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const r = (k: number) => ((i * k * 9301 + 49297) % 233280) / 233280;
        return <i key={i} style={{ left: `${r(7) * 100}%`, top: `${custom.length ? r(13) * 100 : r(13) * 100}%`, animationDelay: `${-r(5) * 9}s`, animationDuration: `${(custom.length ? 7 : 6) + r(11) * 8}s`, fontSize: `${(custom.length ? 1 : 0.6) + r(3) * (custom.length ? 1.1 : 0.9)}rem`, opacity: 0.35 + r(17) * 0.5 }}>{custom.length ? <FxGlyph g={custom[i % custom.length]} /> : GLYPH[fx]}</i>;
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
      <DykFx fx={p.fx} icons={e.fxIcons} dir={e.fxDir} count={e.fxCount} />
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
  const { events, info } = useDyk();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '#did-you-know' || !events.length) return;
    const t = window.setTimeout(() => document.getElementById('did-you-know')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    return () => window.clearTimeout(t);
  }, [hash, events.length]);
  if (!events.length) return null;
  return (
    <div className="dyk-wrap" id="did-you-know">
      {events.map((e) => <DykCard key={e.id} e={e} info={info} />)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top banner: today's events, and major events during the 3 days before.
// A visitor sees it again after 3 hours; the same event is also shown again every Hijri year.
// ---------------------------------------------------------------------------
export function DykBanner() {
  const { cfg, info } = useDyk();
  const item = React.useMemo(() => bannerEvents(cfg)[0], [cfg, info.hDay, info.hMonth]); // eslint-disable-line react-hooks/exhaustive-deps
  const e = item?.ev; const key = item?.key || '';
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!e || !key || !bannerDue(key)) return;
    setGone(false);
    let t = 0;
    // a reader who arrives on a link to one answer / follow-up (#a-…, #q-…) should land on it, not on a banner
    if (/^#[aq]-/.test(window.location.hash)) return;
    const off = afterSplash(() => { t = window.setTimeout(() => { if (/^#[aq]-/.test(window.location.hash)) return; setShown(true); markBannerSeen(key); }, BANNER_DELAY_MS); });
    return () => { off(); window.clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const nav = useNavigate();
  const close = () => { setShown(false); window.setTimeout(() => setGone(true), 700); };
  useEffect(() => {
    if (!shown) return;
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') close(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!e || gone) return null;
  const p = presetOf(e.style);
  const ahead = item.inDays;
  const details = () => { close(); nav(ahead > 0 ? '/events' : '/#did-you-know'); };
  const ext = e.ctaUrl && e.ctaLabel ? e.ctaUrl : '';
  return (
    <div className={`dyk-ovl${shown ? ' is-in' : ''}`} role="dialog" aria-label={e.banner.heading || e.title} aria-hidden={!shown}>
      <div className="dyk-ovl__bg" onClick={close} />
      <div className={`dyk-banner dyk-${p.id} dyk-mood-${e.mood}`}>
        <DykFx fx={p.fx} icons={e.fxIcons} dir={e.fxDir} count={e.fxCount} />
        <button className="dyk-banner__x" onClick={close} aria-label="Close"><X size={20} /></button>
        <div className="dyk-banner__in">
          <p className="dyk-banner__date">{ahead > 0 ? (ahead === 1 ? 'আগামীকাল' : `আর ${bnNum(ahead)} দিন পরে`) : info.hijriText}<small>{ahead > 0 ? e.title : info.gregText}</small></p>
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


/** Month calendar. Two views: Hijri (main) with the English date small, or English (main) with the Hijri date small.
 *  The choice is remembered. 1 month on phones, 3 on wide screens. Event days are filled with a light colour. */
type CalView = 'hijri' | 'greg';
const CAL_VIEW = 'sm_cal_view';
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const enDay = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric' }).format(d);
export function HijriCalendar({ cfg }: { cfg: DykConfig }) {
  const [view, setViewS] = useState<CalView>(() => { try { return localStorage.getItem(CAL_VIEW) === 'greg' ? 'greg' : 'hijri'; } catch { return 'hijri'; } });
  const setView = (v: CalView) => { setViewS(v); setFrom(0); setPick(null); try { localStorage.setItem(CAL_VIEW, v); } catch { /* ignore */ } };
  const [from, setFrom] = useState(0);
  const [pick, setPick] = useState<{ key: string; label: string; events: DykEvent[] } | null>(null);
  type Cell = { key: string; main: string; sub: string; today: boolean; events: DykEvent[]; label: string; aria: string };
  const months = React.useMemo(() => {
    if (view === 'hijri') return hijriMonths(cfg, from, 3).map((m) => ({
      key: `h${m.year}-${m.month}`, title: `${HIJRI_MONTHS_BN[m.month - 1]} ${bnNum(m.year)}`,
      sub: `${HIJRI_MONTHS_EN[m.month - 1]} · ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', month: 'short', year: 'numeric' }).format(m.days[0].date)}`,
      lead: m.lead,
      cells: m.days.map((d): Cell => ({ key: `h${m.year}-${m.month}-${d.h}`, main: bnNum(d.h), sub: enDay(d.date), today: d.today, events: d.events, label: `${bnNum(d.h)} ${HIJRI_MONTHS_BN[m.month - 1]} · ${gregShortEn(d.date)}`, aria: `${d.h} ${HIJRI_MONTHS_EN[m.month - 1]}, ${gregShortEn(d.date)}` })),
    }));
    return gregMonths(cfg, from, 3).map((m) => ({
      key: `g${m.year}-${m.month}`, title: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(m.year, m.month - 1, 1))),
      sub: m.hijriSpan, lead: m.lead,
      cells: m.days.map((d): Cell => ({ key: `g${m.year}-${m.month}-${d.g}`, main: String(d.g), sub: bnNum(d.hDay), today: d.today, events: d.events, label: `${gregShortEn(d.date)} · ${bnNum(d.hDay)} ${HIJRI_MONTHS_BN[d.hMonth - 1]}`, aria: `${gregShortEn(d.date)}, ${d.hDay} ${HIJRI_MONTHS_EN[d.hMonth - 1]}` })),
    }));
  }, [cfg, from, view]);
  return (
    <section className={`hc hc--${view}`} aria-label="Calendar">
      <div className="hc-nav">
        <div className="hc-view" role="group" aria-label="Calendar view: Hijri or Gregorian">
          <button className={view === 'hijri' ? 'on' : ''} aria-pressed={view === 'hijri'} onClick={() => setView('hijri')}>Hijri</button>
          <button className={view === 'greg' ? 'on' : ''} aria-pressed={view === 'greg'} onClick={() => setView('greg')}>Gregorian</button>
        </div>
        <span className="hc-grow" />
        <button onClick={() => setFrom(from - 1)} aria-label="Previous month"><ChevronLeft size={18} /></button>
        {from !== 0 && <button className="hc-today" onClick={() => setFrom(0)}>Today</button>}
        <button onClick={() => setFrom(from + 1)} aria-label="Next month"><ChevronRight size={18} /></button>
      </div>
      <div className="hc-grid">
        {months.map((m) => (
          <div className="hc-month" key={m.key}>
            <h3>{m.title} <small>{m.sub}</small></h3>
            <div className="hc-wd">{WD.map((w) => <span key={w}>{w}</span>)}</div>
            <div className="hc-days">
              {Array.from({ length: m.lead }, (_, i) => <span key={'l' + i} />)}
              {m.cells.map((d) => {
                const ev = d.events[0];
                return (
                  <button key={d.key} className={`hc-d${d.today ? ' is-today' : ''}${ev ? ` has-ev dyk-${presetOf(ev.style).id}` : ''}${pick?.key === d.key ? ' is-sel' : ''}`}
                    onClick={() => ev && setPick(pick?.key === d.key ? null : { key: d.key, label: d.label, events: d.events })}
                    aria-label={`${d.aria}${d.events.length ? ', ' + d.events.map((e) => e.title).join(', ') : ''}`} title={d.events.map((e) => e.title).join(', ') || undefined}>
                    <b>{d.main}</b><small>{d.sub}</small>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {pick && <ul className="hc-pick">{pick.events.map((e) => <li key={e.id}><b>{e.title}</b><span>{pick.label}</span></li>)}</ul>}
    </section>
  );
}
