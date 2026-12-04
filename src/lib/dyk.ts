import { useEffect, useState } from 'react';
import { getSiteSetting, setSiteSetting } from './supabase';

// ---------------------------------------------------------------------------
// Hijri date (Bangladesh time) + event model
// ---------------------------------------------------------------------------
export const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const bnNum = (n: number | string) => String(n).replace(/\d/g, (d) => BN_DIGITS[+d]);
export const HIJRI_MONTHS_BN = ['মুহাররম', 'সফর', 'রবিউল আউয়াল', 'রবিউস সানি', 'জমাদিউল আউয়াল', 'জমাদিউস সানি', 'রজব', 'শাবান', 'রমজান', 'শাওয়াল', 'জিলকদ', 'জিলহজ'];
export const GREG_MONTHS_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const TZ = 'Asia/Dhaka';

export interface DateInfo { hDay: number; hMonth: number; hYear: number; gDay: number; gMonth: number; gYear: number; hijriText: string; gregText: string; source: 'api' | 'offline' }

const parts = (cal: string, d: Date) => {
  const o: Record<string, number> = {};
  new Intl.DateTimeFormat(`en-u-ca-${cal}-nu-latn`, { timeZone: TZ, day: 'numeric', month: 'numeric', year: 'numeric' })
    .formatToParts(d).forEach((p) => { if (p.type === 'day' || p.type === 'month' || p.type === 'year') o[p.type] = parseInt(p.value, 10); });
  return o;
};
// Live Hijri date from the free Aladhan API (cached per day). Falls back to the built-in calendar when offline.
const HJ = 'sm_hj_';
const hjKey = (g: Record<string, number>) => `${HJ}${g.year}-${g.month}-${g.day}`;
const cachedHijri = (at: Date): { d: number; m: number; y: number } | null => {
  try { const v = JSON.parse(localStorage.getItem(hjKey(parts('gregory', at))) || 'null'); return v?.d ? v : null; } catch { return null; }
};
/** Fetches today's Hijri date (for Bangladesh date + admin offset). Resolves true when new data was stored. */
const inflight = new Map<string, Promise<boolean>>();
export function fetchHijri(offset = 0): Promise<boolean> {
  const at = new Date(Date.now() + offset * 86400000);
  if (cachedHijri(at)) return Promise.resolve(false);
  const k = hjKey(parts('gregory', at));
  try { if (Date.now() - Number(sessionStorage.getItem('sm_hj_fail_' + k) || 0) < 600000) return Promise.resolve(false); } catch { /* ignore */ }
  if (!inflight.has(k)) inflight.set(k, doFetch(at, k).finally(() => inflight.delete(k)));
  return inflight.get(k)!;
}
async function doFetch(at: Date, k: string): Promise<boolean> {
  const g = parts('gregory', at);
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(`https://api.aladhan.com/v1/gToH/${String(g.day).padStart(2, '0')}-${String(g.month).padStart(2, '0')}-${g.year}`, { signal: ctl.signal });
    clearTimeout(t);
    const j = await r.json(); const h = j?.data?.hijri;
    const v = { d: parseInt(h.day, 10), m: Number(h.month.number), y: parseInt(h.year, 10) };
    if (!v.d || !v.m || !v.y) throw new Error('bad');
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(HJ) && k !== hjKey(g)).slice(0, -20).forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(hjKey(g), JSON.stringify(v));
    } catch { /* ignore */ }
    return true;
  } catch { try { sessionStorage.setItem('sm_hj_fail_' + k, String(Date.now())); } catch { /* ignore */ } return false; }
}

/** Today in Bangladesh. `offset` shifts the Hijri date by whole days (moon sighting differs by place). */
export function dateInfo(offset = 0, now: Date = new Date()): DateInfo {
  const at = new Date(now.getTime() + offset * 86400000);
  const api = cachedHijri(at);
  const o = parts('islamic-umalqura', at);
  const h = api ? { day: api.d, month: api.m, year: api.y } : o;
  const g = parts('gregory', now);
  return {
    hDay: h.day, hMonth: h.month, hYear: h.year, gDay: g.day, gMonth: g.month, gYear: g.year, source: api ? 'api' : 'offline',
    hijriText: `${bnNum(h.day)} ${HIJRI_MONTHS_BN[h.month - 1]} ${bnNum(h.year)} হিজরি`,
    gregText: `${bnNum(g.day)} ${GREG_MONTHS_BN[g.month - 1]} ${bnNum(g.year)}`,
  };
}

export const HIJRI_MONTHS_EN = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Awwal', 'Jumada al-Thani', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qa'dah", 'Dhu al-Hijjah'];
const fmtEn = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o }).format(d);
export const gregLongEn = (d: Date) => fmtEn(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const gregShortEn = (d: Date) => fmtEn(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export type Mood = 'joy' | 'calm' | 'mourning';
export interface DykEvent {
  id: string; enabled: boolean;
  month: number; day: number; endDay?: number | null;     // Hijri
  title: string;                                          // admin label / section title
  mood: Mood; style: string;                              // preset id
  heading: string; text: string; note?: string;
  image?: string; ctaLabel?: string; ctaUrl?: string;
  banner: { enabled: boolean; heading: string; text: string };
  splash: boolean;                                        // effect on the splash screen
  major?: boolean;                                        // banner also shows during the 3 days before
  fxIcons?: string[];                                     // custom floating icons: icon name, pasted emoji/text, <svg…> or image URL
  fxDir?: FxDir; fxCount?: number;
}
export type FxDir = 'up' | 'down' | 'left' | 'right' | 'drift';
export interface DykConfig { offset: number; events: DykEvent[] }

export const MOOD_LABEL: Record<Mood, string> = { joy: 'Joy', calm: 'Calm (no effects)', mourning: 'Mourning' };

const ev = (o: Partial<DykEvent> & Pick<DykEvent, 'id' | 'month' | 'day' | 'title' | 'mood' | 'style' | 'heading' | 'text'>): DykEvent => ({
  enabled: true, banner: { enabled: true, heading: o.title, text: o.heading }, splash: o.mood !== 'calm', ...o,
} as DykEvent);

/** Built-in starter events (editable from the Events page). Dates follow commonly cited traditions. */
export const DEFAULT_EVENTS: DykEvent[] = [
  ev({ id: 'hijri-new-year', month: 1, day: 1, title: 'হিজরি নববর্ষ', mood: 'calm', style: 'calm-paper', heading: 'আজ নতুন হিজরি বছরের প্রথম দিন', text: 'হিজরি সন শুরু হয়েছে নবী (সা.)-এর মক্কা থেকে মদিনায় হিজরতকে ধরে। মুহাররম চার সম্মানিত মাসের একটি।' }),
  ev({ id: 'ashura', month: 1, day: 10, title: 'আশুরা', mood: 'calm', style: 'calm-slate', heading: 'আজ ১০ মুহাররম, আশুরা', text: 'কারবালায় ইমাম হুসাইন (আ.) ও তাঁর সঙ্গীদের শাহাদাতের দিন হিসেবে স্মরণ করা হয়। দিনটি ধৈর্য, ন্যায় ও ত্যাগের কথা মনে করিয়ে দেয়।' }),
  ev({ id: 'nabi-wafat', month: 2, day: 28, title: 'নবী (সা.)-এর ওফাত', mood: 'mourning', style: 'mourn-black', heading: 'আজ ২৮ সফর', text: 'ঐতিহ্যগত এক বর্ণনা অনুযায়ী এই তারিখে নবী (সা.)-এর ওফাত হয়, আর ইমাম হাসান (আ.)-এর শাহাদাতও এই দিনে স্মরণ করা হয়।', note: 'তারিখ নিয়ে বর্ণনায় ভিন্নতা আছে।' }),
  ev({ id: 'nabi-wiladah-12', month: 3, day: 12, title: 'নবী (সা.)-এর শুভ জন্ম', mood: 'joy', style: 'joy-gold', heading: 'আজ ১২ রবিউল আউয়াল', text: 'বহু মুসলিম এই দিনটিকে নবী (সা.)-এর জন্মদিন হিসেবে পালন করেন। তিনি ছিলেন সব মানুষের জন্য রহমত।', note: 'ঐতিহ্য অনুযায়ী ১২ বা ১৭ রবিউল আউয়াল।' }),
  ev({ id: 'nabi-wiladah-17', month: 3, day: 17, title: 'নবী (সা.) ও ইমাম সাদিক (আ.)-এর জন্ম', mood: 'joy', style: 'joy-emerald', heading: 'আজ ১৭ রবিউল আউয়াল', text: 'আহলে বাইতের অনুসারীদের বর্ণনায় এই দিনে নবী (সা.)-এর জন্ম এবং ইমাম জাফর সাদিক (আ.)-এর জন্ম স্মরণ করা হয়।' }),
  ev({ id: 'fatima-shahadat', month: 6, day: 3, title: 'ফাতিমা (আ.)-এর শাহাদাত', mood: 'mourning', style: 'mourn-dust', heading: 'আজ ৩ জমাদিউস সানি', text: 'এক বর্ণনা অনুযায়ী আজ নবীকন্যা ফাতিমা যাহরা (আ.)-এর শাহাদাত স্মরণ করা হয়।', note: 'এ নিয়ে একাধিক বর্ণনা আছে।' }),
  ev({ id: 'fatima-wiladah', month: 6, day: 20, title: 'ফাতিমা (আ.)-এর জন্ম', mood: 'joy', style: 'joy-rose', heading: 'আজ ২০ জমাদিউস সানি', text: 'ঐতিহ্যগত বর্ণনায় আজ ফাতিমা যাহরা (আ.)-এর জন্মদিন। তাঁকে নারীদের আদর্শ হিসেবে মনে করা হয়।' }),
  ev({ id: 'ali-wiladah', month: 7, day: 13, title: 'ইমাম আলী (আ.)-এর জন্ম', mood: 'joy', style: 'joy-lantern', heading: 'আজ ১৩ রজব', text: 'ইমাম আলী ইবনে আবি তালিব (আ.) কাবা ঘরের ভেতরে জন্মেছিলেন, এমন বর্ণনা আহলে বাইতের অনুসারীদের মধ্যে প্রচলিত।' }),
  ev({ id: 'shaban-3', month: 8, day: 3, title: 'ইমাম হুসাইন (আ.)-এর জন্ম', mood: 'joy', style: 'joy-gold', heading: 'আজ ৩ শাবান', text: 'এই দিনটি ইমাম হুসাইন (আ.)-এর জন্মদিন হিসেবে স্মরণ করা হয়।' }),
  ev({ id: 'shaban-15', month: 8, day: 15, title: 'নিসফে শাবান', mood: 'joy', style: 'joy-lantern', heading: 'আজ ১৫ শাবান', text: 'বহু মুসলিম এই রাতটি ইবাদত ও দোয়ার রাত হিসেবে জাগেন। আহলে বাইতের অনুসারীরা এই দিনে ইমাম মাহদী (আ.)-এর জন্মও স্মরণ করেন।' }),
  ev({ id: 'ali-shahadat', month: 9, day: 21, title: 'ইমাম আলী (আ.)-এর শাহাদাত', mood: 'mourning', style: 'mourn-rain', heading: 'আজ ২১ রমজান', text: 'রমজানের ১৯ তারিখ ইবনে মুলজিমের আঘাতে আহত হওয়ার পর ২১ রমজান ইমাম আলী (আ.) শহীদ হন, এটাই বহুল প্রচলিত বর্ণনা।' }),
  ev({ id: 'eid-fitr', month: 10, day: 1, title: 'ঈদুল ফিতর', mood: 'joy', style: 'joy-emerald', heading: 'ঈদ মোবারক', text: 'এক মাস রোজার পর আজ ঈদুল ফিতর।' }),
  ev({ id: 'eid-adha', month: 12, day: 10, title: 'ঈদুল আযহা', mood: 'joy', style: 'joy-gold', heading: 'ঈদ মোবারক', text: 'ইবরাহিম (আ.)-এর ত্যাগের স্মরণে আজ ঈদুল আযহা।' }),
  ev({ id: 'ghadir', month: 12, day: 18, title: 'ঈদে গাদীর', mood: 'joy', style: 'joy-rose', heading: 'আজ ১৮ জিলহজ, ঈদে গাদীরে খুম', text: 'বিদায় হজ থেকে ফেরার পথে গাদীরে খুমে নবী (সা.) “আমি যার মাওলা, আলীও তার মাওলা” বলে ঘোষণা দিয়েছিলেন। আহলে বাইতের অনুসারীরা দিনটি ঈদ হিসেবে পালন করেন।' }),
];

for (const id of ['hijri-new-year', 'ashura', 'nabi-wiladah-12', 'ali-shahadat', 'eid-fitr', 'eid-adha', 'ghadir', 'shaban-15']) { const e = DEFAULT_EVENTS.find((x) => x.id === id); if (e) e.major = true; }
export const DEFAULT_CONFIG: DykConfig = { offset: 0, events: DEFAULT_EVENTS };

// ---------------------------------------------------------------------------
// Presets: "style" decides the colours and the decoration, "mood" decides the behaviour
// ---------------------------------------------------------------------------
export type Fx = 'stars' | 'crescents' | 'petals' | 'lanterns' | 'none' | 'ash' | 'dust' | 'rain';
export interface DykPreset { id: string; label: string; mood: Mood; fx: Fx }
export const PRESETS: DykPreset[] = [
  { id: 'joy-gold', label: 'Gold stars', mood: 'joy', fx: 'stars' },
  { id: 'joy-emerald', label: 'Green crescents', mood: 'joy', fx: 'crescents' },
  { id: 'joy-rose', label: 'Rose petals', mood: 'joy', fx: 'petals' },
  { id: 'joy-lantern', label: 'Warm lanterns', mood: 'joy', fx: 'lanterns' },
  { id: 'calm-paper', label: 'Calm paper', mood: 'calm', fx: 'none' },
  { id: 'calm-slate', label: 'Calm slate', mood: 'calm', fx: 'none' },
  { id: 'calm-dusk', label: 'Calm dusk', mood: 'calm', fx: 'none' },
  { id: 'mourn-black', label: 'Black ash', mood: 'mourning', fx: 'ash' },
  { id: 'mourn-dust', label: 'Grey dust', mood: 'mourning', fx: 'dust' },
  { id: 'mourn-rain', label: 'Quiet rain', mood: 'mourning', fx: 'rain' },
];
export const presetOf = (id: string): DykPreset => PRESETS.find((p) => p.id === id) || PRESETS[4];

// ---------------------------------------------------------------------------
// Matching + loading (cached in localStorage so splash/banner know before the network answers)
// ---------------------------------------------------------------------------
const CACHE = 'sm_dyk_cache';
export function matchEvents(cfg: DykConfig, info = dateInfo(cfg.offset)): DykEvent[] {
  return cfg.events.filter((e) => e.enabled && e.month === info.hMonth && info.hDay >= e.day && info.hDay <= Math.max(e.day, e.endDay || e.day));
}
export function readCache(): DykConfig | null {
  try { const v = JSON.parse(localStorage.getItem(CACHE) || 'null'); return v?.events ? v : null; } catch { return null; }
}
/** Synchronous (cache or built-in defaults): used by the splash screen. */
export function todaysEventSync(): DykEvent | null {
  const cfg = readCache() || DEFAULT_CONFIG;
  return matchEvents(cfg)[0] || null;
}

let loading: Promise<DykConfig> | null = null;
export function loadDyk(force = false): Promise<DykConfig> {
  if (!loading || force) {
    loading = getSiteSetting('did_you_know').then((v) => {
      const cfg: DykConfig = v?.events ? { offset: Number(v.offset) || 0, events: (v.events as DykEvent[]).filter((e) => !/^(demo-|demo$)/.test(e.id)) } : DEFAULT_CONFIG;
      try { localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch { /* ignore */ }
      return cfg;
    }).catch(() => readCache() || DEFAULT_CONFIG);
  }
  return loading;
}
export async function saveDyk(cfg: DykConfig) {
  await setSiteSetting('did_you_know', cfg);
  try { localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch { /* ignore */ }
  loading = Promise.resolve(cfg);
}

/** Today's real event(s) only (no previews). */
export function useDyk() {
  const [cfg, setCfg] = useState<DykConfig>(() => readCache() || DEFAULT_CONFIG);
  const [, bump] = useState(0);
  useEffect(() => { let on = true; loadDyk().then((c) => { if (on) { setCfg(c); fetchHijri(c.offset).then((ch) => on && ch && bump((n) => n + 1)); } }); return () => { on = false; }; }, []);
  const info = dateInfo(cfg.offset);
  return { cfg, info, events: matchEvents(cfg, info), reload: async () => setCfg(await loadDyk(true)) };
}

// ---------------------------------------------------------------------------
// Upcoming events: next date of each event, with Hijri + Gregorian dates and days remaining
// ---------------------------------------------------------------------------
export interface Upcoming { ev: DykEvent; inDays: number; date: Date; hDay: number; hMonth: number; hYear: number; today: boolean }
export function upcomingEvents(cfg: DykConfig, limit = 8, now: Date = new Date()): Upcoming[] {
  // future dates come from the built-in calendar; line it up with today's (API or offset) value
  const todayInfo = dateInfo(cfg.offset, now);
  const um = parts('islamic-umalqura', new Date(now.getTime() + cfg.offset * 86400000));
  let adj = 0;
  if (todayInfo.hMonth === um.month) adj = todayInfo.hDay - um.day; else adj = todayInfo.hMonth === (um.month % 12) + 1 ? -1 : 1;
  const days: { k: number; h: Record<string, number> }[] = [];
  for (let k = 0; k <= 420; k++) days.push({ k, h: parts('islamic-umalqura', new Date(now.getTime() + (cfg.offset + k - adj) * 86400000)) });
  const out: Upcoming[] = [];
  for (const ev of cfg.events) {
    if (!ev.enabled) continue;
    const hit = days.find(({ h }) => h.month === ev.month && h.day >= ev.day && h.day <= Math.max(ev.day, ev.endDay || ev.day));
    if (!hit) continue;
    out.push({ ev, inDays: hit.k, date: new Date(now.getTime() + hit.k * 86400000), hDay: hit.h.day, hMonth: hit.h.month, hYear: hit.h.year, today: hit.k === 0 });
  }
  return out.sort((a, b) => a.inDays - b.inDays).slice(0, limit);
}


// ---------------------------------------------------------------------------
// Banner rules: today's events, plus "major" events during the 3 days before
// ---------------------------------------------------------------------------
const alignAdj = (cfg: DykConfig, now: Date) => {
  const todayInfo = dateInfo(cfg.offset, now);
  const um = parts('islamic-umalqura', new Date(now.getTime() + cfg.offset * 86400000));
  return todayInfo.hMonth === um.month ? todayInfo.hDay - um.day : todayInfo.hMonth === (um.month % 12) + 1 ? -1 : 1;
};
const hijriAt = (cfg: DykConfig, k: number, adj: number, now: Date) => parts('islamic-umalqura', new Date(now.getTime() + (cfg.offset + k - adj) * 86400000));
const inRange = (e: DykEvent, h: Record<string, number>) => e.month === h.month && h.day >= e.day && h.day <= Math.max(e.day, e.endDay || e.day);

export interface BannerItem { ev: DykEvent; inDays: number; key: string }
export function bannerEvents(cfg: DykConfig, now: Date = new Date()): BannerItem[] {
  const adj = alignAdj(cfg, now);
  const out: BannerItem[] = [];
  for (const ev of cfg.events) {
    if (!ev.enabled || !ev.banner?.enabled) continue;
    for (let k = 0; k <= (ev.major ? 3 : 0); k++) {
      const h = hijriAt(cfg, k, adj, now);
      if (inRange(ev, h)) { out.push({ ev, inDays: k, key: `${ev.id}:${h.year}` }); break; }
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays);
}

/** Visitors see the banner again after this many hours (per event and Hijri year). */
export const BANNER_EVERY_H = 3;
const SEEN = 'sm_dyk_seen2';
const seenMap = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(SEEN) || '{}'); } catch { return {}; } };
export const bannerDue = (key: string) => Date.now() - (seenMap()[key] || 0) > BANNER_EVERY_H * 3600000;
export const markBannerSeen = (key: string) => { try { const m = seenMap(); m[key] = Date.now(); const keep = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 40); localStorage.setItem(SEEN, JSON.stringify(Object.fromEntries(keep))); } catch { /* ignore */ } };

// ---------------------------------------------------------------------------
// Hijri month calendar (Gregorian dates lined up with today's API/offset value)
// ---------------------------------------------------------------------------
export interface CalDay { h: number; date: Date; today: boolean; events: DykEvent[] }
export interface CalMonth { year: number; month: number; lead: number; days: CalDay[] }
/** `from` = months from the current Hijri month (0 = this month). */
export function hijriMonths(cfg: DykConfig, from: number, count: number, now: Date = new Date()): CalMonth[] {
  const adj = alignAdj(cfg, now);
  const today = dateInfo(cfg.offset, now);
  const map = new Map<string, { h: Record<string, number>; k: number }[]>();
  for (let k = -420; k <= 520; k++) {
    const h = hijriAt(cfg, k, adj, now); const key = `${h.year}-${h.month}`;
    (map.get(key) || map.set(key, []).get(key)!).push({ h, k });
  }
  let y = today.hYear, m = today.hMonth + from;
  while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; }
  const out: CalMonth[] = [];
  for (let i = 0; i < count; i++) {
    const list = map.get(`${y}-${m}`) || [];
    if (list.length) {
      const days = list.map(({ h, k }) => ({ h: h.day, date: new Date(now.getTime() + k * 86400000), today: k === 0, events: cfg.events.filter((e) => e.enabled && inRange(e, h)) }));
      const lead = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(days[0].date) + 'T00:00:00Z').getUTCDay();
      out.push({ year: y, month: m, lead, days });
    }
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gregorian month calendar with the Hijri date of every day (same alignment as above)
// ---------------------------------------------------------------------------
export interface GCalDay { g: number; date: Date; today: boolean; hDay: number; hMonth: number; hYear: number; events: DykEvent[] }
export interface GCalMonth { year: number; month: number; lead: number; days: GCalDay[]; hijriSpan: string }
/** `from` = months from the current Gregorian month (0 = this month). */
export function gregMonths(cfg: DykConfig, from: number, count: number, now: Date = new Date()): GCalMonth[] {
  const adj = alignAdj(cfg, now);
  const t = parts('gregory', now);
  const todayUtc = Date.UTC(t.year, t.month - 1, t.day);
  const out: GCalMonth[] = [];
  for (let i = 0; i < count; i++) {
    const first = new Date(Date.UTC(t.year, t.month - 1 + from + i, 1));
    const y = first.getUTCFullYear(), m = first.getUTCMonth() + 1;
    const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const days: GCalDay[] = [];
    for (let d = 1; d <= len; d++) {
      const k = Math.round((Date.UTC(y, m - 1, d) - todayUtc) / 86400000);
      const h = hijriAt(cfg, k, adj, now);
      days.push({ g: d, date: new Date(now.getTime() + k * 86400000), today: k === 0, hDay: h.day, hMonth: h.month, hYear: h.year, events: cfg.events.filter((e) => e.enabled && inRange(e, h)) });
    }
    const a = days[0], b = days[days.length - 1];
    const hijriSpan = a.hMonth === b.hMonth ? `${HIJRI_MONTHS_BN[a.hMonth - 1]} ${bnNum(a.hYear)}` : `${HIJRI_MONTHS_BN[a.hMonth - 1]}${a.hYear !== b.hYear ? ' ' + bnNum(a.hYear) : ''} – ${HIJRI_MONTHS_BN[b.hMonth - 1]} ${bnNum(b.hYear)}`;
    out.push({ year: y, month: m, lead: first.getUTCDay(), days, hijriSpan });
  }
  return out;
}
