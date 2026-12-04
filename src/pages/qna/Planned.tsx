import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Trash2, CornerDownRight } from 'lucide-react';
import { QPlanned, QQuestion, deletePlanned, listPlanned, savePlanned } from '../../lib/qna';
import type { QnaData } from './parts';
import { fmtDate } from './parts';

let cache: QPlanned[] | null = null;
const listeners = new Set<() => void>();
export async function refreshPlanned() { cache = await listPlanned(); listeners.forEach((f) => f()); }
export function usePlanned(enabled: boolean) {
  const [, force] = useState(0);
  useEffect(() => { if (!enabled) return; const f = () => force((n) => n + 1); listeners.add(f); if (!cache) refreshPlanned(); return () => { listeners.delete(f); }; }, [enabled]);
  return cache || [];
}

/** Admin-only: possible follow-up questions to remember, folded by default. "Ask" turns one into a real follow-up. */
export function PlannedFollowups({ q, d, onAsk }: { q: QQuestion; d: QnaData; onAsk: (p: QPlanned) => void }) {
  const all = usePlanned(true).filter((p) => p.question_id === q.id);
  const open = all.filter((p) => !p.done_at); const done = all.filter((p) => p.done_at);
  const answers = d.answers.filter((a) => a.question_id === q.id);
  const [show, setShow] = useState<boolean | null>(null);
  const expanded = show ?? (open.length > 0 && answers.length < 3);
  const [t, setT] = useState(''); const [who, setWho] = useState('');
  const [edit, setEdit] = useState<string | null>(null); const [et, setEt] = useState('');
  const [lim, setLim] = useState(5); const [showDone, setShowDone] = useState(false);
  const people = [...new Set([...q.asked_to, ...answers.map((a) => a.person_id).filter(Boolean) as string[]])].map((id) => d.personById[id]).filter(Boolean);
  const act = async (fn: () => Promise<any>) => { try { await fn(); await refreshPlanned(); } catch (e: any) { alert(e?.message || 'Not saved'); } };
  const add = () => { const v = t.trim(); if (!v) return; act(() => savePlanned({ question_id: q.id, title: v, person_id: who || null })); setT(''); };
  return (
    <section className="mq-plan" aria-label="Planned follow-ups">
      <button className="mq-plan__h" onClick={() => setShow(!expanded)} aria-expanded={expanded}>{expanded ? '▾' : '▸'} Planned follow-ups <small>{open.length}{done.length ? ` · ${done.length} asked` : ''}</small><span className="mq-plan__note">only you see this</span></button>
      {expanded && (
        <div className="mq-plan__body">
          {!all.length && <p className="mq-rail__empty">Note possible counter-questions now, so you remember them when the answers come in.</p>}
          <ul>
            {open.slice(0, lim).map((p) => (
              <li key={p.id}>
                {edit === p.id
                  ? <form className="mq-plan__edit" onSubmit={(e) => { e.preventDefault(); act(() => savePlanned({ ...p, title: et })); setEdit(null); }}><input value={et} onChange={(e) => setEt(e.target.value)} autoFocus aria-label="Edit planned follow-up" /><button className="mq-alink">Save</button><button type="button" className="mq-alink" onClick={() => setEdit(null)}>Cancel</button></form>
                  : <>
                      <span className="mq-plan__t">{p.title}{p.person_id && d.personById[p.person_id] && <small> · for {d.personById[p.person_id].name}</small>}</span>
                      <span className="mq-plan__a">
                        <button className="mq-alink" onClick={() => onAsk(p)}><CornerDownRight size={13} /> Ask</button>
                        <button className="mq-alink mq-alink--mut" onClick={() => { setEdit(p.id); setEt(p.title); }}>Edit</button>
                        <button className="mq-alink mq-alink--mut" onClick={() => act(() => savePlanned({ ...p, done_at: new Date().toISOString() }))} title="Mark as done without asking"><Check size={13} /></button>
                        <button className="mq-alink mq-alink--mut" onClick={() => { if (confirm('Delete this planned follow-up?')) act(() => deletePlanned(p.id)); }} aria-label="Delete"><Trash2 size={13} /></button>
                      </span>
                    </>}
              </li>
            ))}
          </ul>
          {open.length > lim && <button className="mq-alink" onClick={() => setLim(open.length)}>Show all {open.length}</button>}
          <form className="mq-plan__add" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input value={t} onChange={(e) => setT(e.target.value)} placeholder="Add a possible follow-up… (Enter)" aria-label="New planned follow-up" />
            {people.length > 0 && <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="For whom"><option value="">for anyone</option>{people.map((p) => <option key={p!.id} value={p!.id}>for {p!.name}</option>)}</select>}
          </form>
          {done.length > 0 && <button className="mq-alink mq-alink--mut" onClick={() => setShowDone(!showDone)}>{showDone ? '▾' : '▸'} {done.length} done</button>}
          {showDone && <ul className="mq-plan__done">{done.map((p) => <li key={p.id}><s>{p.title}</s> <small>{p.asked_id ? <>asked {fmtDate(p.done_at!)} · <Link to={`/qna/q/${p.asked_id}`}>open</Link></> : `done ${fmtDate(p.done_at!)}`}</small> <button className="mq-alink mq-alink--mut" onClick={() => act(() => savePlanned({ ...p, done_at: null, asked_id: null }))}>Undo</button></li>)}</ul>}
        </div>
      )}
    </section>
  );
}
