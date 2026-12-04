import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CornerDownRight, BookOpen, Globe, FileText, Image as ImageIcon, Link2, Film, Plus, Upload, Loader2, X, Paperclip, ListTree, Library, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { AttachKind, QAnswer, QAttachment, QLink, QQuestion, guessKind, linkTarget, newId, patchQuestion } from '../../lib/qna';
import { uploadFile, uploadImage } from '../../lib/supabase';
import type { QnaData } from './parts';
import { plural, sortAnswers } from './Thread';

/* ---------------------------------------------------------------------------
   Side material of a thread:
   - Attachments (left rail): supporting files the admin adds. Not sources.
   - In this thread + Sources (right rail): outline of answers, and every source/link used anywhere in the thread.
   Desktop ≥1200px shows rails; smaller screens open the same panels in a drawer / bottom sheet.
   --------------------------------------------------------------------------- */

export interface SourceUse { label: string; anchor: string; reply?: boolean }
export interface SourceItem { key: string; label: string; href: string; external: boolean; host: string; uses: SourceUse[]; inText: boolean; related: boolean }

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const norm = (href: string) => href.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();

/** Hyperlinks inside rich text (link marks and nodes with href). */
function docLinks(doc: any): { label: string; url: string }[] {
  const out: { label: string; url: string }[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    (n.marks || []).forEach((m: any) => { if (m.type === 'link' && m.attrs?.href) out.push({ label: n.text || m.attrs.href, url: m.attrs.href }); });
    if (n.attrs?.href && n.type !== 'text') out.push({ label: n.attrs.label || n.attrs.text || n.attrs.href, url: n.attrs.href });
    (n.content || []).forEach(walk);
  };
  walk(doc);
  return out;
}

/** Every source and link used in the thread, deduplicated, most-used first. */
export function collectSources(root: QQuestion, d: QnaData, isAdmin: boolean): SourceItem[] {
  const vis = (x: { visibility: boolean }) => x.visibility || isAdmin;
  const map = new Map<string, SourceItem>();
  const add = (l: QLink, use: SourceUse, inText = false, related = false) => {
    if (!l.url && !l.heading_id) return;
    const t = linkTarget(l);
    const key = l.heading_id ? `f:${l.heading_id}` : norm(t.href);
    const cur = map.get(key) || { key, label: l.label || (t.external ? host(t.href) || t.href : 'Finding'), href: t.href, external: t.external, host: t.external ? host(t.href) : '', uses: [], inText, related };
    if (!cur.uses.some((u) => u.anchor === use.anchor)) cur.uses.push(use);
    if (!inText) cur.inText = false;
    if (!related) cur.related = false;
    if (l.label && cur.label === host(cur.href)) cur.label = l.label;
    map.set(key, cur);
  };
  const seen = new Set<string>();
  const walkQ = (q: QQuestion, depth: number) => {
    if (seen.has(q.id)) return; seen.add(q.id);
    const qLabel = depth ? 'a follow-up question' : 'the question';
    (q.links || []).forEach((l) => add(l, { label: `${qLabel} (related)`, anchor: depth ? `q-${q.id}` : 'top' }, false, true));
    (q.sources || []).forEach((l) => add(l, { label: qLabel, anchor: depth ? `q-${q.id}` : 'top' }));
    docLinks(q.description).forEach((l) => add({ label: l.label, url: l.url }, { label: qLabel, anchor: depth ? `q-${q.id}` : 'top' }, true));
    d.answers.filter((a) => a.question_id === q.id && vis(a)).forEach((a) => {
      const who = (a.person_id && d.personById[a.person_id]?.name) || 'Answer';
      (a.sources || []).forEach((l) => add(l, { label: who, anchor: `a-${a.id}`, reply: depth > 0 }));
      docLinks(a.content).forEach((l) => add({ label: l.label, url: l.url }, { label: who, anchor: `a-${a.id}`, reply: depth > 0 }, true));
    });
    (d.kids[q.id] || []).filter(vis).forEach((k) => walkQ(k, depth + 1));
  };
  walkQ(root, 0);
  return [...map.values()].sort((a, b) => b.uses.length - a.uses.length || Number(a.inText) - Number(b.inText) || a.label.localeCompare(b.label));
}

const KINDS: { k: AttachKind; label: string; Icon: any }[] = [
  { k: 'document', label: 'Documents', Icon: FileText }, { k: 'image', label: 'Images', Icon: ImageIcon }, { k: 'link', label: 'Links', Icon: Link2 }, { k: 'media', label: 'Audio / video', Icon: Film },
];

/** Attachments of a question: grouped list, image thumbnails with a lightbox, admin add/remove/reorder. */
export function AttachmentsPanel({ q, isAdmin, reload }: { q: QQuestion; isAdmin: boolean; reload: () => Promise<void> }) {
  const items = q.attachments || [];
  const [adding, setAdding] = useState(false);
  const [lb, setLb] = useState<QAttachment | null>(null);
  const save = async (next: QAttachment[]) => { try { await patchQuestion(q, { attachments: next }, 'attachments'); await reload(); } catch (e: any) { alert(e?.message || 'Not saved'); } };
  const move = (i: number, dir: -1 | 1) => { const n = [...items]; const j = i + dir; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; save(n); };
  return (
    <div className="mq-att">
      {!items.length && !adding && <p className="mq-rail__empty">{isAdmin ? 'No attachments yet. Add files, images or links that help readers (not sources).' : 'No attachments.'}</p>}
      {KINDS.map(({ k, label, Icon }) => {
        const list = items.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === k);
        if (!list.length) return null;
        return (
          <div key={k} className="mq-att__grp">
            <h4>{label} <small>{list.length}</small></h4>
            {k === 'image'
              ? <div className="mq-att__imgs">{list.map(({ x, i }) => <span key={x.id} className="mq-att__img"><button onClick={() => setLb(x)} title={x.label}><img src={x.url} alt={x.label} loading="lazy" /></button>{isAdmin && <AttMenu onUp={() => move(i, -1)} onDown={() => move(i, 1)} onDel={() => { if (confirm('Remove this attachment?')) save(items.filter((y) => y.id !== x.id)); }} />}</span>)}</div>
              : <ul>{list.map(({ x, i }) => (
                  <li key={x.id}>
                    <a href={x.url} target="_blank" rel="noopener noreferrer"><Icon size={14} aria-hidden="true" /><span><b>{x.label}</b><small>{[x.note, host(x.url), x.size ? `${(x.size / 1048576).toFixed(1)} MB` : ''].filter(Boolean).join(' · ')}</small></span></a>
                    {isAdmin && <AttMenu onUp={() => move(i, -1)} onDown={() => move(i, 1)} onDel={() => { if (confirm('Remove this attachment?')) save(items.filter((y) => y.id !== x.id)); }} />}
                  </li>
                ))}</ul>}
          </div>
        );
      })}
      {isAdmin && (adding ? <AttachForm onCancel={() => setAdding(false)} onAdd={async (a) => { await save([...items, a]); setAdding(false); }} /> : <button className="mq-alink" onClick={() => setAdding(true)}><Plus size={13} /> Add attachment</button>)}
      {lb && <div className="mq-lb" role="dialog" aria-label={lb.label} onClick={() => setLb(null)}><figure onClick={(e) => e.stopPropagation()}><img src={lb.url} alt={lb.label} /><figcaption>{lb.label} · <a href={lb.url} target="_blank" rel="noopener noreferrer">Open original</a></figcaption></figure><button className="mq-x mq-lb__x" onClick={() => setLb(null)} aria-label="Close"><X size={18} /></button></div>}
    </div>
  );
}
function AttMenu({ onUp, onDown, onDel }: { onUp: () => void; onDown: () => void; onDel: () => void }) {
  return <span className="mq-att__adm"><button onClick={onUp} aria-label="Move up"><ArrowUp size={12} /></button><button onClick={onDown} aria-label="Move down"><ArrowDown size={12} /></button><button onClick={onDel} aria-label="Remove"><Trash2 size={12} /></button></span>;
}

function AttachForm({ onAdd, onCancel }: { onAdd: (a: QAttachment) => Promise<void>; onCancel: () => void }) {
  const [url, setUrl] = useState(''); const [label, setLabel] = useState(''); const [kind, setKind] = useState<AttachKind | ''>(''); const [note, setNote] = useState('');
  const [size, setSize] = useState<number | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const up = async (f?: File) => {
    if (!f) return; setBusy(true); setErr('');
    try { const u = f.type.startsWith('image/') ? await uploadImage(f, 'qna-attachments') : await uploadFile(f, 'qna-attachments'); setUrl(u); setSize(f.size); if (!label) setLabel(f.name.replace(/\.[^.]+$/, '')); setKind(guessKind(f.name, f.type)); }
    catch { setErr('Upload failed. Paste a link instead.'); }
    setBusy(false);
  };
  const k = kind || (url ? guessKind(url) : 'link');
  const ok = url.trim() && label.trim();
  return (
    <form className="mq-attf" onSubmit={async (e) => { e.preventDefault(); if (!ok) return; setBusy(true); await onAdd({ id: newId(), url: url.trim(), label: label.trim(), kind: k, note: note.trim() || undefined, size, added_at: new Date().toISOString() }); setBusy(false); }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); up(e.dataTransfer.files?.[0]); }}>
      <label>Link or file<span className="mq-attf__row"><input value={url} onChange={(e) => { setUrl(e.target.value); setSize(null); }} placeholder="https://… or upload / drop a file" autoFocus />
        <button type="button" className="mq-abtn mq-abtn--sm" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} Upload</button>
        <input ref={fileRef} type="file" hidden onChange={(e) => up(e.target.files?.[0])} /></span></label>
      <label>Label<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What is it?" /></label>
      <label>Kind<select value={k} onChange={(e) => setKind(e.target.value as AttachKind)}>{KINDS.map((x) => <option key={x.k} value={x.k}>{x.label}</option>)}</select></label>
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. scan of p. 12" /></label>
      {err && <p className="qn-err">{err}</p>}
      <div className="mq-attf__act"><button type="submit" className="mq-abtn mq-abtn--main" disabled={!ok || busy}>Add</button><button type="button" className="mq-abtn" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

/** The thread's answers as an outline with follow-up counts; highlights the one being read. */
export function Outline({ answers, d, current, onJump, fuCount }: { answers: QAnswer[]; d: QnaData; current: string | null; onJump: (id: string) => void; fuCount: (a: QAnswer) => number }) {
  if (!answers.length) return <p className="mq-rail__empty">No answers yet.</p>;
  return (
    <ol className="mq-outline">
      {answers.map((a, i) => {
        const p = a.person_id ? d.personById[a.person_id] : null; const f = d.ferkaOf(a); const n = fuCount(a);
        return (
          <li key={a.id} className={current === a.id ? 'on' : ''}>
            <button onClick={() => onJump(a.id)}><i style={{ background: f ? d.ferkaColor(f) : 'var(--muted)' }} aria-hidden="true" /><span>{p?.name || `Answer ${i + 1}`}</span>{n > 0 && <small title={plural(n, 'follow-up')} aria-label={plural(n, 'follow-up')}><CornerDownRight size={10} aria-hidden="true" />{n}</small>}</button>
          </li>
        );
      })}
    </ol>
  );
}

/** Sources at a glance: label, where it is used, click to jump. */
export function SourcesPanel({ items, onJump }: { items: SourceItem[]; onJump: (anchor: string) => void }) {
  const [filter, setFilter] = useState<'all' | 'cited' | 'text'>('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cyc = useRef<Record<string, number>>({});
  const shown = items.filter((s) => filter === 'all' || (filter === 'text' ? s.inText : !s.inText));
  if (!items.length) return <p className="mq-rail__empty">No sources in this thread yet.</p>;
  const hasText = items.some((s) => s.inText) && items.some((s) => !s.inText);
  // where a source is used, grouped by who used it: "Rahman (reply) ×17"; clicking again goes to the next place
  const byWho = (s: SourceItem) => { const m = new Map<string, string[]>(); const rep: Record<string, number> = {}; s.uses.forEach((u) => { (m.get(u.label) || m.set(u.label, []).get(u.label)!).push(u.anchor); if (u.reply) rep[u.label] = (rep[u.label] || 0) + 1; }); return [...m.entries()].map(([w, a]) => [w, a, rep[w] || 0] as [string, string[], number]); };
  const go = (key: string, anchors: string[]) => { const i = cyc.current[key] || 0; onJump(anchors[i % anchors.length]); cyc.current[key] = i + 1; };
  return (
    <div className="mq-srcs">
      {hasText && <p className="mq-srcs__f" role="group" aria-label="Filter sources">{(['all', 'cited', 'text'] as const).map((f) => <button key={f} className={filter === f ? 'on' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'cited' ? 'Listed' : 'In text'}</button>)}</p>}
      <ol>
        {shown.map((s) => {
          const Icon = s.external ? Globe : BookOpen;
          const groups = byWho(s);
          const more = groups.length > 3 && openKey !== s.key;
          return (
            <li key={s.key}>
              {s.external ? <a href={s.href} target="_blank" rel="noopener noreferrer" className="mq-srcs__t"><Icon size={13} aria-hidden="true" /><span>{s.label}</span></a> : <Link to={s.href} className="mq-srcs__t"><Icon size={13} aria-hidden="true" /><span>{s.label}</span></Link>}
              <small className="mq-srcs__m">{s.related && <em className="mq-srcs__rel">related link · </em>}{s.inText && !s.related && <em className="mq-srcs__rel">link in text · </em>}{s.host && s.host !== s.label ? `${s.host} · ` : ''}{`used ${s.uses.length}× · in `}{(more ? groups.slice(0, 3) : groups).map(([who, anchors, reps], i) => <React.Fragment key={who}>{i > 0 && ', '}<button onClick={() => go(s.key + who, anchors)} title={anchors.length > 1 ? 'Click again for the next place' : 'Go there'}>{who}</button>{anchors.length > 1 && <span className="mq-srcs__x"> ×{anchors.length}{reps ? ` (${reps === anchors.length ? 'in replies' : `${reps} in replies`})` : ''}</span>}</React.Fragment>)}{more && <> <button onClick={() => setOpenKey(s.key)}>+{groups.length - 3} more</button></>}</small>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Drawer (≥768px, from the right) or bottom sheet (phones). The page behind does not scroll while it is open. */
export function Drawer({ open, onClose, tab, setTab, tabs, children }: { open: boolean; onClose: () => void; tab: string; setTab: (t: string) => void; tabs: { id: string; label: string; count?: number; Icon: any }[]; children: React.ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const y = window.scrollY; const b = document.body.style;
    const prev = { position: b.position, top: b.top, width: b.width, overflow: b.overflow };
    b.position = 'fixed'; b.top = `-${y}px`; b.width = '100%'; b.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    setTimeout(() => boxRef.current?.focus(), 30);
    return () => { Object.assign(b, prev); window.scrollTo(0, y); document.removeEventListener('keydown', key); };
  }, [open]); // eslint-disable-line
  if (!open) return null;
  return (
    <div className="mq-drawer" role="dialog" aria-modal="true" aria-label="Thread details">
      <div className="mq-drawer__bg" onClick={onClose} />
      <div className="mq-drawer__box" ref={boxRef} tabIndex={-1}>
        <div className="mq-drawer__grip" aria-hidden="true" />
        <div className="mq-drawer__tabs" role="tablist">
          {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}><t.Icon size={14} aria-hidden="true" /> {t.label}{t.count != null && <small>{t.count}</small>}</button>)}
          <button className="mq-x" onClick={onClose} aria-label="Close"><X size={17} /></button>
        </div>
        <div className="mq-drawer__body">{children}</div>
      </div>
    </div>
  );
}

export const RailIcons = { Paperclip, ListTree, Library };

/** Which answer is on screen (for the outline and the thread bar). */
export function useCurrentAnswer(ids: string[]) {
  const [cur, setCur] = useState<string | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    if (!ids.length) return;
    let raf = 0;
    // the answer that contains the reading line (120px from the top): the last one whose top is above it
    const pick = () => { raf = 0; let best: string | null = null; for (const id of ids) { const el = document.getElementById(`a-${id}`); if (el && el.getBoundingClientRect().top <= 140) best = id; } setCur(best || ids[0]); };
    const on = () => { if (!raf) raf = requestAnimationFrame(pick); };
    pick(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (raf) cancelAnimationFrame(raf); };
  }, [key]); // eslint-disable-line
  return cur;
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const h = () => setM(mq.matches); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h); }, [q]);
  return m;
}
export const useSourceList = (q: QQuestion, d: QnaData, isAdmin: boolean) => useMemo(() => collectSources(q, d, isAdmin), [q, d, isAdmin]);
