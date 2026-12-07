import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Save, Check, Loader2, Pencil, X } from 'lucide-react';
import { useAdmin, useTrackView } from '../lib/context';
import { DykCard, DykFx, FX_ICONS, HijriCalendar, HijriHero, UpcomingList } from '../components/Dyk';
import { DykConfig, DykEvent, FxDir, HIJRI_MONTHS_BN, MOOD_LABEL, Mood, PRESETS, bnNum, dateInfo, loadDyk, saveDyk, DEFAULT_CONFIG, presetOf, matchEvents, fetchHijri } from '../lib/dyk';
import '../styles/dyk.css';
import '../styles/qna.css';

const blank = (): DykEvent => ({
  id: 'ev-' + Math.random().toString(36).slice(2, 8), enabled: true, month: 1, day: 1, endDay: null, title: '', mood: 'joy', style: 'joy-gold',
  heading: '', text: '', note: '', image: '', ctaLabel: '', ctaUrl: '', banner: { enabled: true, heading: '', text: '' }, splash: true, major: false, fxIcons: [], fxDir: 'up', fxCount: 14,
});

function EventForm({ ev, onSave, onCancel }: { ev: DykEvent; onSave: (e: DykEvent) => void; onCancel: () => void }) {
  const [e, setE] = useState<DykEvent>(ev);
  const set = (p: Partial<DykEvent>) => setE((x) => ({ ...x, ...p }));
  const info = dateInfo();
  const presets = PRESETS.filter((p) => p.mood === e.mood);
  return (
    <div className="qn-form">
      <div className="qn-grid2">
        <label>Title (admin label)<input value={e.title} onChange={(x) => set({ title: x.target.value })} /></label>
        <label>Section heading<input value={e.heading} onChange={(x) => set({ heading: x.target.value })} /></label>
      </div>
      <div className="qn-grid4">
        <label>Hijri month<select value={e.month} onChange={(x) => set({ month: +x.target.value })}>{HIJRI_MONTHS_BN.map((m, i) => <option key={m} value={i + 1}>{bnNum(i + 1)}. {m}</option>)}</select></label>
        <label>Day<input type="number" min={1} max={30} value={e.day} onChange={(x) => set({ day: +x.target.value })} /></label>
        <label>End day (optional)<input type="number" min={1} max={30} value={e.endDay || ''} onChange={(x) => set({ endDay: x.target.value ? +x.target.value : null })} /></label>
        <label>Mood<select value={e.mood} onChange={(x) => { const m = x.target.value as Mood; set({ mood: m, style: PRESETS.find((p) => p.mood === m)!.id, splash: m !== 'calm' }); }}>{(Object.keys(MOOD_LABEL) as Mood[]).map((m) => <option key={m} value={m}>{MOOD_LABEL[m]}</option>)}</select></label>
      </div>
      <label>Style<div className="qn-presets">{presets.map((p) => <button key={p.id} type="button" className={`dyk-${p.id} qn-preset${e.style === p.id ? ' on' : ''}`} onClick={() => set({ style: p.id })}><i /> {p.label}</button>)}</div></label>
      <label>Text<textarea rows={3} value={e.text} onChange={(x) => set({ text: x.target.value })} /></label>
      <label>Small note (optional)<input value={e.note || ''} onChange={(x) => set({ note: x.target.value })} /></label>
      <div className="qn-grid2">
        <label>Button label<input value={e.ctaLabel || ''} onChange={(x) => set({ ctaLabel: x.target.value })} /></label>
        <label>Button link (/search বা https://…)<input value={e.ctaUrl || ''} onChange={(x) => set({ ctaUrl: x.target.value })} /></label>
      </div>
      <label>Image URL (optional)<input value={e.image || ''} onChange={(x) => set({ image: x.target.value })} /></label>
      <fieldset className="qn-fs">
        <legend>Top banner (no "Did you know" label is shown)</legend>
        <label className="qn-check"><input type="checkbox" checked={e.banner.enabled} onChange={(x) => set({ banner: { ...e.banner, enabled: x.target.checked } })} /> Show banner</label>
        <div className="qn-grid2">
          <label>Banner heading<input value={e.banner.heading} onChange={(x) => set({ banner: { ...e.banner, heading: x.target.value } })} /></label>
          <label>Banner text<input value={e.banner.text} onChange={(x) => set({ banner: { ...e.banner, text: x.target.value } })} /></label>
        </div>
      </fieldset>
      <fieldset className="qn-fs">
        <legend>Banner icons (floating)</legend>
        <p className="qn-hint">Pick icons, or paste an emoji, text or SVG code, or an image link. Leave empty to use the style's own effect.</p>
        <div className="qn-fxpick">{Object.keys(FX_ICONS).map((k) => { const I = FX_ICONS[k]; const on = (e.fxIcons || []).includes('icon:' + k); return <button key={k} type="button" className={on ? 'on' : ''} aria-pressed={on} aria-label={k} onClick={() => set({ fxIcons: on ? (e.fxIcons || []).filter((x) => x !== 'icon:' + k) : [...(e.fxIcons || []), 'icon:' + k] })}><I size={18} /></button>; })}</div>
        <label>Paste emoji, text, SVG or image link (one per line)<textarea rows={2} value={(e.fxIcons || []).filter((x) => !x.startsWith('icon:')).join('\n')} onChange={(x) => set({ fxIcons: [...(e.fxIcons || []).filter((v) => v.startsWith('icon:')), ...x.target.value.split('\n').map((v) => v.trim()).filter(Boolean)] })} placeholder="🌙  ✨  https://…/logo.png  <svg …>" /></label>
        <div className="qn-grid2">
          <label>Direction<select value={e.fxDir || 'up'} onChange={(x) => set({ fxDir: x.target.value as FxDir })}>{(['up', 'down', 'left', 'right', 'drift'] as FxDir[]).map((d) => <option key={d} value={d}>{({ up: 'Float up', down: 'Fall down', left: 'Drift left', right: 'Drift right', drift: 'Hover and sway' } as Record<string, string>)[d]}</option>)}</select></label>
          <label>How many ({e.fxCount || 14})<input type="range" min={4} max={40} value={e.fxCount || 14} onChange={(x) => set({ fxCount: +x.target.value })} /></label>
        </div>
        {(e.fxIcons || []).length > 0 && <div className={`qn-fxprev dyk-banner dyk-${presetOf(e.style).id}`}><DykFx fx="none" icons={e.fxIcons} dir={e.fxDir} count={e.fxCount} /></div>}
      </fieldset>
      <label className="qn-check"><input type="checkbox" checked={!!e.major} onChange={(x) => set({ major: x.target.checked })} /> Major event (banner also shows during the 3 days before)</label>
      <label className="qn-check"><input type="checkbox" checked={e.splash} onChange={(x) => set({ splash: x.target.checked })} /> Also apply effect on the splash screen</label>
      <label className="qn-check"><input type="checkbox" checked={e.enabled} onChange={(x) => set({ enabled: x.target.checked })} /> Enabled</label>
      <div className="qn-prev"><DykCard e={e} info={info} compact /></div>
      <div className="qn-actions">
        <button className="primary" onClick={() => onSave(e)} disabled={!e.title.trim() || !e.heading.trim()}><Check size={14} /> Apply</button>
        <button className="secondary" onClick={onCancel}><X size={14} /> Cancel</button>
      </div>
    </div>
  );
}

export default function EventsPage() {
  useTrackView('site', 'events');
  const { isAdmin } = useAdmin();
  const [cfg, setCfg] = useState<DykConfig>(DEFAULT_CONFIG);
  const [edit, setEdit] = useState<DykEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const info = dateInfo(cfg.offset);
  const [, bump] = useState(0);
  useEffect(() => { loadDyk().then(setCfg); }, []);
  useEffect(() => { let on = true; fetchHijri(cfg.offset).then((ok) => on && ok && bump((n) => n + 1)); return () => { on = false; }; }, [cfg.offset]);

  const persist = async (next: DykConfig) => {
    setCfg(next); setBusy(true); setMsg('');
    try { await saveDyk(next); setMsg('Saved'); } catch (e: any) { setMsg('Not saved: ' + (e?.message || 'admin login required')); }
    setBusy(false);
  };
  const upsert = (e: DykEvent) => {
    const exists = cfg.events.some((x) => x.id === e.id);
    persist({ ...cfg, events: exists ? cfg.events.map((x) => (x.id === e.id ? e : x)) : [...cfg.events, e] });
    setEdit(null);
  };
  const sorted = [...cfg.events].sort((a, b) => a.month - b.month || a.day - b.day);

  return (
    <div className="qn-page">
      <HijriHero info={info} admin={isAdmin} />
      <HijriCalendar cfg={cfg} />
      <h2 className="qn-h2">Upcoming events</h2>
      <UpcomingList cfg={cfg} limit={8} admin={isAdmin} />
      {isAdmin && (
        <div className="qn-box">
          <label className="qn-inline">Hijri date adjustment (days)
            <select value={cfg.offset} onChange={(e) => persist({ ...cfg, offset: +e.target.value })}>{[-2, -1, 0, 1, 2].map((n) => <option key={n} value={n}>{n > 0 ? '+' : ''}{n}</option>)}</select>
          </label>
          <button className="primary" onClick={() => setEdit(blank())}><Plus size={14} /> New event</button>
          {busy && <Loader2 size={15} className="spin" />}{msg && <span className="qn-msg">{msg}</span>}
        </div>
      )}
      {edit && <EventForm key={edit.id} ev={edit} onSave={upsert} onCancel={() => setEdit(null)} />}

      {matchEvents(cfg, info).length
        ? <><h2 className="qn-h2">Today's event</h2><div className="qn-evlist">{matchEvents(cfg, info).map((e) => <DykCard key={e.id} e={e} info={info} compact />)}</div></>
        : null}
      {isAdmin && <>
      <h2 className="qn-h2">All events</h2>
      <p className="qn-lead">Events repeat every Hijri year automatically.</p>
      <div className="qn-evlist">
        {sorted.map((e) => (
          <div key={e.id} className={`qn-ev${e.enabled ? '' : ' off'}`}>
            <DykCard e={e} info={info} compact />
            <div className="qn-evbar">
              <span>{bnNum(e.day)}{e.endDay ? `–${bnNum(e.endDay)}` : ''} {HIJRI_MONTHS_BN[e.month - 1]} · {MOOD_LABEL[e.mood].split(' ')[0]} · {presetOf(e.style).label}</span>
              {isAdmin && <>
                <button className="secondary" onClick={() => setEdit(e)}><Pencil size={13} /> Edit</button>
                <button className="secondary" onClick={() => upsert({ ...e, enabled: !e.enabled })}>{e.enabled ? 'Disable' : 'Enable'}</button>
                <button className="secondary danger" onClick={() => { if (confirm('Delete this event?')) persist({ ...cfg, events: cfg.events.filter((x) => x.id !== e.id) }); }}><Trash2 size={13} /></button>
              </>}
            </div>
          </div>
        ))}
      </div>
      </>}
      {isAdmin && <button className="secondary" onClick={() => { if (confirm('Reset all events to the built-in defaults?')) persist(DEFAULT_CONFIG); }}><Save size={13} /> Reset to defaults</button>}
    </div>
  );
}
