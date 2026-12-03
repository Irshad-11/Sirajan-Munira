import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X, ChevronDown, Check } from 'lucide-react';

export interface Opt { id: string; label: string; sub?: string }

function useOutside(ref: React.RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    const f = (e: MouseEvent | TouchEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', f); document.addEventListener('touchstart', f);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('touchstart', f); };
  }, [ref, close]);
}

const norm = (s: string) => s.trim().toLowerCase();

/** One value. Type to search; if nothing matches exactly, "Create …" appears right there. */
export function Combo({ label, options, value, onChange, onCreate, placeholder = 'Search…', clearable = true, createLabel = 'Create' }: {
  label: string; options: Opt[]; value: string | null; onChange: (id: string | null) => void;
  onCreate?: (name: string) => Promise<string | null>; placeholder?: string; clearable?: boolean; createLabel?: string;
}) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null); useOutside(ref, () => setOpen(false));
  const cur = options.find((o) => o.id === value);
  const shown = useMemo(() => options.filter((o) => !q || norm(o.label).includes(norm(q)) || norm(o.sub || '').includes(norm(q))).slice(0, 60), [options, q]);
  const exact = options.some((o) => norm(o.label) === norm(q));
  const create = async () => {
    if (!onCreate || !q.trim()) return; setBusy(true); setErr('');
    try { const id = await onCreate(q.trim()); if (id) onChange(id); setQ(''); setOpen(false); } catch (e: any) { setErr(e?.message || 'Could not create'); }
    setBusy(false);
  };
  return (
    <div className="qp" ref={ref}>
      <span className="qp-lbl">{label}</span>
      <button type="button" className="qp-btn" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
        <span className={cur ? '' : 'qp-ph'}>{cur ? cur.label : placeholder}</span>
        {cur && clearable ? <i role="button" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange(null); }}><X size={13} /></i> : <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="qp-pop" role="listbox">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search or create" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const hit = options.find((o) => norm(o.label) === norm(q)); if (hit) { onChange(hit.id); setOpen(false); setQ(''); } else if (shown[0] && (!onCreate || !q.trim())) { onChange(shown[0].id); setOpen(false); setQ(''); } else create(); } if (e.key === 'Escape') setOpen(false); }} />
          <ul>
            {shown.map((o) => <li key={o.id}><button type="button" role="option" aria-selected={o.id === value} onClick={() => { onChange(o.id); setOpen(false); setQ(''); }}>{o.id === value && <Check size={13} />}<span>{o.label}</span>{o.sub && <small>{o.sub}</small>}</button></li>)}
            {!shown.length && !onCreate && <li className="qp-empty">No match</li>}
            {onCreate && q.trim() && !exact && <li><button type="button" className="qp-create" disabled={busy} onClick={create}><Plus size={13} /> {createLabel} “{q.trim()}”</button></li>}
          </ul>
          {err && <p className="qn-err">{err}</p>}
        </div>
      )}
    </div>
  );
}

/** Many values as chips (tags, people). Same create-in-place behaviour. */
export function MultiCombo({ label, options, values, onChange, onCreate, placeholder = 'Add…', prefix = '', createLabel = 'Create' }: {
  label: string; options: Opt[]; values: string[]; onChange: (ids: string[]) => void;
  onCreate?: (name: string) => Promise<string | null>; placeholder?: string; prefix?: string; createLabel?: string;
}) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null); useOutside(ref, () => setOpen(false));
  const byId = useMemo(() => Object.fromEntries(options.map((o) => [o.id, o])), [options]);
  const shown = useMemo(() => options.filter((o) => !values.includes(o.id) && (!q || norm(o.label).includes(norm(q)) || norm(o.sub || '').includes(norm(q)))).slice(0, 60), [options, q, values]);
  const exact = options.some((o) => norm(o.label) === norm(q));
  const add = (id: string) => { if (!values.includes(id)) onChange([...values, id]); setQ(''); };
  const create = async () => {
    if (!onCreate || !q.trim()) return; setBusy(true); setErr('');
    try { const id = await onCreate(q.trim()); if (id) add(id); } catch (e: any) { setErr(e?.message || 'Could not create'); }
    setBusy(false);
  };
  return (
    <div className="qp" ref={ref}>
      <span className="qp-lbl">{label}</span>
      <div className="qp-chips" onClick={() => setOpen(true)}>
        {values.map((id) => byId[id] && <span key={id} className="qp-chip">{prefix}{byId[id].label}<button type="button" aria-label={`Remove ${byId[id].label}`} onClick={(e) => { e.stopPropagation(); onChange(values.filter((x) => x !== id)); }}><X size={11} /></button></span>)}
        <input value={q} placeholder={values.length ? '' : placeholder} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (!q.trim()) return; const hit = options.find((o) => norm(o.label) === norm(q)); if (hit) add(hit.id); else if (!onCreate) { if (shown[0]) add(shown[0].id); } else create(); }
            if (e.key === 'Backspace' && !q && values.length) onChange(values.slice(0, -1));
            if (e.key === 'Escape') setOpen(false);
          }} />
      </div>
      {open && (shown.length > 0 || (onCreate && q.trim() && !exact)) && (
        <div className="qp-pop"><ul>
          {shown.map((o) => <li key={o.id}><button type="button" onClick={() => add(o.id)}><span>{prefix}{o.label}</span>{o.sub && <small>{o.sub}</small>}</button></li>)}
          {onCreate && q.trim() && !exact && <li><button type="button" className="qp-create" disabled={busy} onClick={create}><Plus size={13} /> {createLabel} “{q.trim()}”</button></li>}
        </ul>{err && <p className="qn-err">{err}</p>}</div>
      )}
    </div>
  );
}
