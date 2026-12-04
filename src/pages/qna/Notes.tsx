import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Pin, PinOff, Archive, Trash2, Loader2, X, StickyNote, ArrowUpRight, RotateCcw } from 'lucide-react';
import { useAdmin } from '../../lib/context';
import { QNote, QQuestion, deleteNote, listNotes, saveNote } from '../../lib/qna';
import { Crumbs, fmtDate, useQna } from './parts';
import { QuestionForm } from './QnaForms';

/* ---------------------------------------------------------------------------
   Admin quick notes: jot a thought without writing a formal question.
   Capture: press N anywhere in QnA (or "Quick note"), type, Ctrl/⌘+Enter. First line = title.
   Notes can be linked to a question, pinned, archived, or turned into a question / follow-up.
   --------------------------------------------------------------------------- */

let cache: QNote[] | null = null; let err = '';
const subs = new Set<() => void>();
export async function refreshNotes() { try { cache = await listNotes(); err = ''; } catch (e: any) { cache = []; err = e?.message || 'Could not load notes'; } subs.forEach((f) => f()); }
export function useNotes(enabled: boolean) {
  const [, f] = useState(0);
  useEffect(() => { if (!enabled) return; const h = () => f((n) => n + 1); subs.add(h); if (!cache) refreshNotes(); return () => { subs.delete(h); }; }, [enabled]);
  return { notes: cache || [], loading: enabled && !cache, error: err };
}
const firstLine = (s: string) => s.trim().split('\n')[0].slice(0, 140);
const restText = (s: string) => s.trim().split('\n').slice(1).join('\n').trim();
const toDoc = (s: string) => (s ? { type: 'doc', content: s.split(/\n{2,}|\n/).filter(Boolean).map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) } : null);
export const noteToQuestion = (n: QNote): Partial<QQuestion> => ({ title: firstLine(n.body), description: toDoc(restText(n.body)) as any });

/** Bottom sheet / popover to capture a note quickly. */
export function NoteCapture({ questionId, questionTitle, onClose }: { questionId?: string | null; questionTitle?: string; onClose: () => void }) {
  const [body, setBody] = useState(''); const [link, setLink] = useState(!!questionId); const [busy, setBusy] = useState(false); const [e, setE] = useState('');
  const save = async () => { if (!body.trim()) return; setBusy(true); try { await saveNote({ body: body.trim(), question_id: link ? questionId || null : null }); await refreshNotes(); onClose(); } catch (x: any) { setE(x?.message || 'Not saved'); } setBusy(false); };
  return (
    <div className="mq-sheet" role="dialog" aria-modal="true" aria-label="Quick note" onKeyDown={(ev) => { if (ev.key === 'Escape') onClose(); }}>
      <div className="mq-sheet__bg" onClick={onClose} />
      <form className="mq-sheet__box" onSubmit={(ev) => { ev.preventDefault(); save(); }}>
        <div className="mq-sheet__top"><b><StickyNote size={15} /> Quick note</b><button type="button" className="mq-x" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
        <textarea autoFocus rows={5} value={body} onChange={(ev) => setBody(ev.target.value)} placeholder={'A thought, a possible question, something to check…\nThe first line becomes the title.'} aria-label="Note"
          onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); save(); } }} />
        {questionId && <label className="mq-ai__full"><input type="checkbox" checked={link} onChange={(ev) => setLink(ev.target.checked)} /> Link to “{(questionTitle || '').slice(0, 60)}”</label>}
        {e && <p className="qn-err">{e}</p>}
        <div className="mq-sheet__act"><button className="mq-abtn mq-abtn--main" disabled={!body.trim() || busy}>{busy && <Loader2 size={13} className="spin" />} Save note</button><small>Ctrl/⌘ + Enter</small><span className="qn-grow" /><Link to="/qna/notes" className="mq-alink mq-alink--mut" onClick={onClose}>All notes</Link></div>
      </form>
    </div>
  );
}

/** Press N (outside text fields) to open the capture sheet. Mounted on QnA pages for the admin. */
export function NotesHotkey({ questionId, questionTitle }: { questionId?: string | null; questionTitle?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'n' && e.key !== 'N') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('[contenteditable="true"],[role="dialog"]'))) return;
      e.preventDefault(); setOpen(true);
    };
    const o = () => setOpen(true);
    document.addEventListener('keydown', h); window.addEventListener('mq:note', o);
    return () => { document.removeEventListener('keydown', h); window.removeEventListener('mq:note', o); };
  }, []);
  return open ? <NoteCapture questionId={questionId} questionTitle={questionTitle} onClose={() => setOpen(false)} /> : null;
}
export const openNoteCapture = () => window.dispatchEvent(new Event('mq:note'));

/** Notes linked to one question, inside the admin area of the question page. */
export function QuestionNotes({ q, onFollow }: { q: QQuestion; onFollow: (n: QNote) => void }) {
  const { notes } = useNotes(true);
  const mine = notes.filter((n) => n.question_id === q.id && n.status !== 'archived');
  const [open, setOpen] = useState(false);
  if (!mine.length) return null;
  return (
    <section className="mq-plan mq-qnotes" aria-label="Notes on this question">
      <button className="mq-plan__h" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '▾' : '▸'} Notes <small>{mine.length}</small><span className="mq-plan__note">only you see this</span></button>
      {open && <ul className="mq-qnotes__l">{mine.map((n) => <li key={n.id}><b>{firstLine(n.body)}</b>{restText(n.body) && <p>{restText(n.body).slice(0, 240)}</p>}<span className="mq-plan__a"><small>{fmtDate(n.updated_at)}{n.status === 'used' ? ' · used' : ''}</small><button className="mq-alink" onClick={() => onFollow(n)}>Make follow-up</button><Link className="mq-alink mq-alink--mut" to={`/qna/notes#n-${n.id}`}>Open</Link></span></li>)}</ul>}
    </section>
  );
}

type Tab = 'open' | 'pinned' | 'used' | 'archived';
export default function QnaNotes() {
  const { isAdmin } = useAdmin();
  const d = useQna();
  const { notes, loading, error } = useNotes(isAdmin);
  const [tab, setTab] = useState<Tab>('open');
  const [qs, setQs] = useState(''); const [linked, setLinked] = useState('');
  const [body, setBody] = useState(''); const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<string | null>(null); const [eb, setEb] = useState('');
  const [make, setMake] = useState<QNote | null>(null);
  const capRef = useRef<HTMLTextAreaElement>(null);
  const qById = useMemo(() => Object.fromEntries(d.questions.map((q) => [q.id, q])), [d.questions]);
  const counts = { open: notes.filter((n) => n.status === 'open').length, pinned: notes.filter((n) => n.pinned && n.status !== 'archived').length, used: notes.filter((n) => n.status === 'used').length, archived: notes.filter((n) => n.status === 'archived').length };
  const shown = useMemo(() => {
    const f = qs.trim().toLowerCase();
    return notes.filter((n) => (tab === 'pinned' ? n.pinned && n.status !== 'archived' : n.status === tab) && (!linked || (linked === '_none' ? !n.question_id : n.question_id === linked)) && (!f || n.body.toLowerCase().includes(f)))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || +new Date(b.updated_at) - +new Date(a.updated_at));
  }, [notes, tab, qs, linked]);
  const act = async (fn: () => Promise<any>) => { try { await fn(); await refreshNotes(); } catch (e: any) { alert(e?.message || 'Failed'); } };
  const add = async () => { if (!body.trim()) return; setBusy(true); await act(() => saveNote({ body: body.trim() })); setBody(''); setBusy(false); capRef.current?.focus(); };
  useEffect(() => { if (location.hash.startsWith('#n-') && notes.length) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' }), 100); }, [notes.length]);
  if (!isAdmin) return <div className="qn-page qt-page"><Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Notes' }]} /><p className="qn-state">Notes are for the admin only. Log in first.</p></div>;
  const linkedQs = [...new Set(notes.map((n) => n.question_id).filter(Boolean) as string[])].map((id) => qById[id]).filter(Boolean);
  return (
    <div className="qn-page qt-page mq-notes">
      <Crumbs items={[{ to: '/', label: 'Home' }, { to: '/qna', label: 'QnA' }, { label: 'Notes' }]} />
      <h1 className="mq-notes__h">Notes <small>quick thoughts, only you see them</small></h1>
      <form className="mq-notes__cap" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <textarea ref={capRef} rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'Jot a thought… first line is the title. Ctrl/⌘ + Enter to save.\nTip: press N anywhere in QnA to open this.'} aria-label="New note"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }} />
        <div><button className="mq-abtn mq-abtn--main" disabled={!body.trim() || busy}>{busy && <Loader2 size={13} className="spin" />} Save note</button></div>
      </form>
      {error && <p className="qn-err">{error}</p>}
      <div className="mq-notes__bar">
        <div className="mq-notes__tabs" role="tablist">{(['open', 'pinned', 'used', 'archived'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)} <small>{counts[t]}</small></button>)}</div>
        <label className="mq-notes__find"><Search size={14} aria-hidden="true" /><input value={qs} onChange={(e) => setQs(e.target.value)} placeholder="Search notes" aria-label="Search notes" /></label>
        {linkedQs.length > 0 && <select value={linked} onChange={(e) => setLinked(e.target.value)} aria-label="Linked question"><option value="">Any question</option><option value="_none">Not linked</option>{linkedQs.map((q) => <option key={q.id} value={q.id}>{q.title.slice(0, 50)}</option>)}</select>}
      </div>
      {make && <QuestionForm data={d} preset={noteToQuestion(make)} onClose={() => setMake(null)} onSaved={async (q) => { await act(() => saveNote({ ...make, status: 'used', question_id: q.id })); setMake(null); await d.reload(); }} />}
      {loading ? <p className="qn-state"><Loader2 size={15} className="spin" /> Loading…</p> : !shown.length ? <p className="qn-state">{tab === 'open' && !notes.length ? 'No notes yet. Write one above, or press N anywhere in QnA.' : 'Nothing here.'}</p> : (
        <ul className="mq-notes__list">
          {shown.map((n) => {
            const q = n.question_id ? qById[n.question_id] : null;
            return (
              <li key={n.id} id={`n-${n.id}`} className={n.pinned ? 'is-pinned' : ''}>
                {edit === n.id ? (
                  <form onSubmit={(e) => { e.preventDefault(); act(() => saveNote({ ...n, body: eb })); setEdit(null); }}>
                    <textarea rows={4} value={eb} onChange={(e) => setEb(e.target.value)} autoFocus aria-label="Edit note" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); act(() => saveNote({ ...n, body: eb })); setEdit(null); } }} />
                    <div className="mq-notes__act"><button className="mq-abtn mq-abtn--main">Save</button><button type="button" className="mq-abtn" onClick={() => setEdit(null)}>Cancel</button></div>
                  </form>
                ) : (
                  <>
                    <button className="mq-notes__body" onClick={() => { setEdit(n.id); setEb(n.body); }} title="Edit">
                      <b>{n.pinned && <Pin size={12} className="mq-pin" aria-label="Pinned" />}{firstLine(n.body)}</b>
                      {restText(n.body) && <span>{restText(n.body)}</span>}
                    </button>
                    <p className="mq-notes__meta">{fmtDate(n.updated_at)}{q && <> · on <Link to={`/qna/q/${q.id}`}>{q.title.length > 50 ? q.title.slice(0, 50) + '…' : q.title}</Link></>}{n.status === 'used' && ' · used'}</p>
                    <div className="mq-notes__act">
                      {n.status !== 'used' && <button className="mq-alink" onClick={() => setMake(n)}><ArrowUpRight size={13} /> Make question</button>}
                      {!q && <select className="mq-notes__link" value={n.question_id || ''} onChange={(e) => act(() => saveNote({ ...n, question_id: e.target.value || null }))} aria-label="Link to question"><option value="">Link to a question…</option>{d.questions.filter((x) => !x.parent_id).map((x) => <option key={x.id} value={x.id}>{x.title.slice(0, 60)}</option>)}</select>}
                      {q && <button className="mq-alink mq-alink--mut" onClick={() => act(() => saveNote({ ...n, question_id: null }))}>Unlink</button>}
                      <span className="qn-grow" />
                      <button className="mq-alink mq-alink--mut" onClick={() => act(() => saveNote({ ...n, pinned: !n.pinned }))} aria-label={n.pinned ? 'Unpin' : 'Pin'} title={n.pinned ? 'Unpin' : 'Pin'}>{n.pinned ? <PinOff size={13} /> : <Pin size={13} />}</button>
                      {n.status === 'archived'
                        ? <button className="mq-alink mq-alink--mut" onClick={() => act(() => saveNote({ ...n, status: 'open' }))} title="Restore"><RotateCcw size={13} /></button>
                        : <button className="mq-alink mq-alink--mut" onClick={() => act(() => saveNote({ ...n, status: 'archived' }))} title="Archive" aria-label="Archive"><Archive size={13} /></button>}
                      <button className="mq-alink mq-alink--mut" onClick={() => { if (confirm('Delete this note?')) act(() => deleteNote(n.id)); }} title="Delete" aria-label="Delete"><Trash2 size={13} /></button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
