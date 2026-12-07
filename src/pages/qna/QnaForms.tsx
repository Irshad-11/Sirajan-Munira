import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Check, X, Loader2, Upload, Link2, CornerDownRight } from 'lucide-react';
import { RichEditor } from '../../components/Editor';
import { uploadImage } from '../../lib/supabase';
import { QLink, QQuestion, QAnswer, QPerson, saveQuestion, saveAnswer, savePerson, saveTag, saveTopic } from '../../lib/qna';
import type { QnaData } from './parts';
import { Combo, MultiCombo } from './Pickers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

/** Rows of {label, link or finding id}. Pasting a finding ID makes it an internal link automatically. */
export function LinkListEditor({ value, onChange, title, hint }: { value: QLink[]; onChange: (v: QLink[]) => void; title: string; hint?: string }) {
  const upd = (i: number, p: Partial<QLink>) => onChange(value.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <fieldset className="qn-fs">
      <legend>{title}</legend>
      {hint && <p className="qn-hint">{hint}</p>}
      {value.map((l, i) => (
        <div key={i} className="qn-linkrow">
          <input placeholder="Button text" value={l.label} onChange={(e) => upd(i, { label: e.target.value })} aria-label="Button text" />
          <input placeholder="https://… or finding ID or /book/…" aria-label="Link or finding ID" value={l.heading_id || l.url}
            onChange={(e) => { const v = e.target.value.trim(); const m = v.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i); upd(i, UUID.test(v) || (m && !/^https?:/i.test(v) && !v.startsWith('/') && !v.includes('.')) ? { heading_id: (m ? m[0] : v).toLowerCase(), url: '' } : { url: v, heading_id: null }); }} />
          <button type="button" className="qn-ic" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label="Remove"><Trash2 size={14} /></button>
        </div>
      ))}
      <button type="button" className="qn-btn" onClick={() => onChange([...value, { label: '', url: '' }])}><Plus size={13} /> Add</button>
    </fieldset>
  );
}

/** Free-text input with suggestions from values already used. Typing a new value simply creates it. */
export function SuggestInput({ label, value, onChange, options, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: string[]; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const v = value.trim().toLowerCase();
  const list = options.filter((o) => o && o.toLowerCase() !== v && (!v || o.toLowerCase().includes(v))).slice(0, 8);
  const isNew = !!value.trim() && !options.some((o) => o.toLowerCase() === v);
  const choose = (o: string) => { onChange(o); setOpen(false); };
  return (
    <label className="qs-sug">{label}
      <span className="qs-sug__box">
        <input value={value} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={open && list.length > 0} aria-autocomplete="list"
          onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => { if (!open || !list.length) return; if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % list.length); } else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi - 1 + list.length) % list.length); } else if (e.key === 'Enter') { e.preventDefault(); choose(list[hi]); } else if (e.key === 'Escape') setOpen(false); }} />
        {open && list.length > 0 && <ul className="qs-sug__list" role="listbox">{list.map((o, i) => <li key={o} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(o); }}>{o}</li>)}</ul>}
      </span>
      {isNew && <small className="qs-sug__new">New: “{value.trim()}” will be added to the list</small>}
    </label>
  );
}
/** Every designation / ferka already used (profiles and answers), most used first. */
export function usedValues(d: QnaData, key: 'designation' | 'ferka'): string[] {
  const c = new Map<string, number>();
  const add = (x?: string | null) => { const t = (x || '').trim(); if (t) c.set(t, (c.get(t) || 0) + 1); };
  d.people.forEach((p) => add(p[key])); d.answers.forEach((a) => add(a.meta?.[key]));
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
}

/** Creates a topic / tag / person right where it is needed, then refreshes the shared data. */
export function useCreators(data: QnaData) {
  return useMemo(() => ({
    topic: async (name: string) => { const t = await saveTopic({ name }); await data.reload(); return t?.id || null; },
    tag: async (name: string) => { const t = await saveTag({ name }); await data.reload(); return t?.id || null; },
    person: async (name: string) => { const p = await savePerson({ name }); await data.reload(); return p.id; },
  }), [data]);
}
export const topicOpts = (d: QnaData) => d.topics.map((t) => ({ id: t.id, label: t.name }));
export const tagOpts = (d: QnaData) => d.tags.map((t) => ({ id: t.id, label: t.name }));
export const peopleOpts = (d: QnaData) => d.people.map((p) => ({ id: p.id, label: p.name, sub: [p.designation, p.ferka].filter(Boolean).join(' · ') }));

export interface ParentCtx { question: QQuestion; answer?: QAnswer | null; person?: QPerson | null }

/** Question composer. With `parent` it becomes a follow-up (a link in a conversation). */
export function QuestionForm({ data, q, parent, preset, onClose, onSaved }: { data: QnaData; q?: QQuestion | null; parent?: ParentCtx | null; preset?: Partial<QQuestion>; onClose: () => void; onSaved: (q: QQuestion) => void }) {
  const pq = parent?.question || (q?.parent_id ? data.questions.find((x) => x.id === q.parent_id) : null) || null;
  const [f, setF] = useState<QQuestion>(q || {
    id: '', title: '', description: null, topic_id: pq?.topic_id || null, tag_ids: pq ? [...pq.tag_ids] : [], links: [], sources: [], visibility: true, pinned: false, search_text: '', created_at: '', updated_at: '',
    parent_id: parent?.question.id || null, parent_answer_id: parent?.answer?.id || null, asked_to: parent?.person ? [parent.person.id] : [], is_main: !parent, ...(preset || {}),
  });
  const [more, setMore] = useState(!!(q && (q.links.length || q.sources.length)));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (p: Partial<QQuestion>) => setF((x) => ({ ...x, ...p }));
  const mk = useCreators(data);
  const isFollow = !!f.parent_id;
  const submit = async () => {
    setBusy(true); setErr('');
    try { onSaved(await saveQuestion({ ...f, id: q?.id }, q || null)); } catch (e: any) { setErr(e?.message || 'Not saved. Are you logged in as admin?'); }
    setBusy(false);
  };
  return (
    <div className={`qc${isFollow ? ' qc--follow' : ''}`} role="dialog" aria-label={q ? 'Edit question' : isFollow ? 'New follow-up question' : 'New question'}>
      <div className="qc-head">
        {isFollow ? <><CornerDownRight size={15} /> <b>{q ? 'Edit follow-up' : 'Follow-up question'}</b>{pq && <span>to “{pq.title.length > 60 ? pq.title.slice(0, 60) + '…' : pq.title}”</span>}</> : <b>{q ? 'Edit question' : 'New question'}</b>}
      </div>
      <textarea className="qc-title" rows={3} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={isFollow ? 'Your follow-up question' : 'Write the question'} aria-label="Question title" autoFocus />
      <div className="qc-ed" aria-label="Context">
        <span className="qp-lbl">Context (optional). Add background, quotes, images and links, so the question stands on its own.</span>
        <RichEditor content={f.description as any} onChange={(d) => set({ description: d })} placeholder="Describe the context of this question…" imagePathPrefix="qna" />
      </div>
      <div className="qc-row">
        <Combo label="Topic" options={topicOpts(data)} value={f.topic_id} onChange={(id) => set({ topic_id: id })} onCreate={mk.topic} placeholder="Choose or create a topic" createLabel="Create topic" />
        <MultiCombo label="Tags" options={tagOpts(data)} values={f.tag_ids} onChange={(ids) => set({ tag_ids: ids })} onCreate={mk.tag} prefix="#" placeholder="Add tags" createLabel="Create tag" />
      </div>
      <div className="qc-row">
        <MultiCombo label={isFollow ? 'Asked to' : 'Asked to (optional)'} options={peopleOpts(data)} values={f.asked_to} onChange={(ids) => set({ asked_to: ids })} onCreate={mk.person} placeholder="Who is this question for?" createLabel="Add person" />
      </div>
      <button type="button" className="qc-more" onClick={() => setMore((v) => !v)}><Link2 size={13} /> Linked findings, links and sources {more ? '▴' : '▾'}</button>
      {more && <>
        <LinkListEditor title="Linked findings and links" hint="Paste a finding ID to link that heading directly. Outside links open in a new tab." value={f.links} onChange={(links) => set({ links })} />
        <LinkListEditor title="Sources" value={f.sources} onChange={(sources) => set({ sources })} />
      </>}
      <div className="qc-flags">
        {isFollow && <label className="qn-check qc-toggle"><input type="checkbox" checked={f.is_main} onChange={(e) => set({ is_main: e.target.checked })} /> <span><b>Also list as a main question</b><small>Off: it appears only as a chained follow-up inside its thread.</small></span></label>}
        <label className="qn-check"><input type="checkbox" checked={f.visibility} onChange={(e) => set({ visibility: e.target.checked })} /> Visible to everyone</label>
        {!isFollow && <label className="qn-check"><input type="checkbox" checked={f.pinned} onChange={(e) => set({ pinned: e.target.checked })} /> Pin to top</label>}
        <label className="qc-order">Importance<select value={f.importance || ''} onChange={(e) => set({ importance: e.target.value ? +e.target.value : null })}><option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      </div>
      {err && <p className="qn-err">{err}</p>}
      <div className="qn-actions"><button className="primary" disabled={!f.title.trim() || busy} onClick={submit}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {q ? 'Save changes' : isFollow ? 'Add follow-up' : 'Add question'}</button><button className="secondary" onClick={onClose}><X size={14} /> Cancel</button></div>
    </div>
  );
}

/** Answer composer. Choosing a person fills designation and ferka from their profile (or from their earlier answer),
 *  a reply to a follow-up starts with the person the follow-up was asked to. Everything stays editable. */
export function AnswerForm({ data, question, a, defaultPersonId, onClose, onSaved }: { data: QnaData; question: QQuestion; a?: QAnswer | null; defaultPersonId?: string | null; onClose: () => void; onSaved: () => void }) {
  const parentAnswer = question.parent_answer_id ? data.answers.find((x) => x.id === question.parent_answer_id) : null;
  const last = useMemo(() => [...data.answers].sort((x, y) => +new Date(y.created_at) - +new Date(x.created_at))[0], [data.answers]);
  const startPerson = a?.person_id || defaultPersonId || question.asked_to[0] || parentAnswer?.person_id || (question.parent_id ? null : last?.person_id) || null;
  const fill = (pid: string | null) => {
    const p = pid ? data.personById[pid] : null;
    // the answer this follow-up replies to, else this person's latest answer
    const prev = (parentAnswer && parentAnswer.person_id === pid ? parentAnswer : null) || data.answers.filter((x) => x.person_id === pid).sort((x, y) => +new Date(y.created_at) - +new Date(x.created_at))[0];
    return { designation: p?.designation || prev?.meta?.designation || '', ferka: p?.ferka || prev?.meta?.ferka || '', answered_on: today(), medium: prev?.meta?.medium || '' };
  };
  const [f, setF] = useState<QAnswer>(a || { id: '', question_id: question.id, person_id: startPerson, content: null, sources: [], visibility: true, pinned: false, sort_order: 0, search_text: '', created_at: '', updated_at: '', meta: fill(startPerson) });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (p: Partial<QAnswer>) => setF((x) => ({ ...x, ...p }));
  const meta = (p: Partial<QAnswer['meta']>) => setF((x) => ({ ...x, meta: { ...x.meta, ...p } }));
  const mk = useCreators(data);
  const person = f.person_id ? data.personById[f.person_id] : null;
  const pick = (id: string | null) => setF((x) => { const n = fill(id); return { ...x, person_id: id, meta: { ...x.meta, designation: n.designation, ferka: n.ferka, answered_on: x.meta?.answered_on || n.answered_on, medium: x.meta?.medium || n.medium } }; });
  const desigs = useMemo(() => usedValues(data, 'designation'), [data]);
  const ferkas = useMemo(() => usedValues(data, 'ferka'), [data]);
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      await saveAnswer({ ...f, id: a?.id }, a || null);
      // A new designation/ferka typed here also fills the person's profile when that field is still empty.
      if (person && ((!person.designation && f.meta?.designation) || (!person.ferka && f.meta?.ferka))) {
        try { await savePerson({ ...person, designation: person.designation || f.meta?.designation || '', ferka: person.ferka || f.meta?.ferka || '' }, person); } catch { /* the answer is saved anyway */ }
      }
      onSaved();
    } catch (e: any) { setErr(e?.message || 'Not saved. Are you logged in as admin?'); }
    setBusy(false);
  };
  const isReply = !!question.parent_id;
  return (
    <div className="qc qc--answer" role="dialog" aria-label={a ? 'Edit answer' : isReply ? 'New reply' : 'New answer'}>
      <div className="qc-head"><b>{a ? 'Edit answer' : isReply ? 'Add reply' : 'Add answer'}</b><span>to “{question.title.length > 60 ? question.title.slice(0, 60) + '…' : question.title}”</span></div>
      <Combo label={isReply ? 'Reply by' : 'Answered by'} options={peopleOpts(data)} value={f.person_id} onChange={pick} onCreate={mk.person} clearable={false} placeholder="Choose or add a person" createLabel="Add person" />
      <div className="qc-meta">
        <SuggestInput label="Designation" value={f.meta?.designation || ''} onChange={(v) => meta({ designation: v })} options={desigs} placeholder={person?.designation || 'e.g. Researcher'} />
        <SuggestInput label="Ferka / school" value={f.meta?.ferka || ''} onChange={(v) => meta({ ferka: v })} options={ferkas} placeholder={person?.ferka || 'e.g. Sunni, Shia'} />
        <label>Answered on<input type="date" value={f.meta?.answered_on || ''} onChange={(e) => meta({ answered_on: e.target.value })} /></label>
        <label>Medium / where<input value={f.meta?.medium || ''} onChange={(e) => meta({ medium: e.target.value })} placeholder="e.g. Live session, Book, Message" /></label>
      </div>
      <p className="qn-hint">{person ? <>Filled from {person.name}'s profile{parentAnswer?.person_id === person.id ? ' and the answer this follow-up replies to' : ''}. Changes here apply to this answer only; a value the profile does not have yet is saved to the profile too.</> : 'Choose a person and their profile fills these fields.'}</p>
      <div className="qc-ed" aria-label="Answer">
        <span className="qp-lbl">{isReply ? 'Reply' : 'Answer'}. Use the link button for hyperlinks or link-buttons; paste images directly.</span>
        <RichEditor content={f.content as any} onChange={(d) => set({ content: d })} placeholder={isReply ? 'Write the reply…' : 'Write the answer…'} imagePathPrefix="qna" />
      </div>
      <LinkListEditor title="Sources" value={f.sources} onChange={(sources) => set({ sources })} />
      <div className="qc-flags">
        <label className="qn-check"><input type="checkbox" checked={f.visibility} onChange={(e) => set({ visibility: e.target.checked })} /> Visible</label>
        <label className="qn-check"><input type="checkbox" checked={f.pinned} onChange={(e) => set({ pinned: e.target.checked })} /> Pin first</label>
        <label className="qc-order">Order<input type="number" value={f.sort_order} onChange={(e) => set({ sort_order: +e.target.value })} /></label>
      </div>
      {err && <p className="qn-err">{err}</p>}
      <div className="qn-actions"><button className="primary" disabled={!f.person_id || busy} onClick={submit}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {a ? 'Save changes' : isReply ? 'Add reply' : 'Add answer'}</button><button className="secondary" onClick={onClose}><X size={14} /> Cancel</button></div>
    </div>
  );
}

export function PersonForm({ p, ferkas, designations = [], onClose, onSaved }: { p?: QPerson | null; ferkas: string[]; designations?: string[]; onClose: () => void; onSaved: (p?: QPerson) => void }) {
  const [f, setF] = useState<QPerson>(p || { id: '', slug: '', name: '', avatar_url: null, designation: '', ferka: '', bio: '', links: [], visibility: true, created_at: '', updated_at: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (x: Partial<QPerson>) => setF((v) => ({ ...v, ...x }));
  const up = async (file?: File) => { if (!file) return; setBusy(true); try { set({ avatar_url: await uploadImage(file, 'qna-people') }); } catch { setErr('Upload failed. Paste an image URL instead.'); } setBusy(false); };
  const submit = async () => { setBusy(true); setErr(''); try { const r = await savePerson({ ...f, id: p?.id }, p || null); onSaved(r); } catch (e: any) { setErr(e?.message || 'Not saved'); } setBusy(false); };
  return (
    <div className="qn-form" role="dialog" aria-label="Person editor">
      <h3>{p ? 'Edit profile' : 'New person'}</h3>
      <div className="qn-grid2">
        <label>Name<input value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <SuggestInput label="Designation" value={f.designation || ''} onChange={(v) => set({ designation: v })} options={designations} placeholder="e.g. Researcher, Teacher" />
      </div>
      <div className="qn-grid2">
        <SuggestInput label="Ferka / school" value={f.ferka || ''} onChange={(v) => set({ ferka: v })} options={ferkas} placeholder="e.g. Sunni, Shia" />
        <label>Picture URL<input value={f.avatar_url || ''} onChange={(e) => set({ avatar_url: e.target.value })} placeholder="https://…" />
          <span className="qn-upload"><Upload size={13} /> or upload <input type="file" accept="image/*" onChange={(e) => up(e.target.files?.[0])} /></span></label>
      </div>
      <label>About<textarea rows={4} value={f.bio || ''} onChange={(e) => set({ bio: e.target.value })} /></label>
      <LinkListEditor title="Social and media links" value={f.links} onChange={(links) => set({ links })} />
      <label className="qn-check"><input type="checkbox" checked={f.visibility} onChange={(e) => set({ visibility: e.target.checked })} /> Profile visible</label>
      {err && <p className="qn-err">{err}</p>}
      <div className="qn-actions"><button className="primary" disabled={!f.name.trim() || busy} onClick={submit}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Save</button><button className="secondary" onClick={onClose}><X size={14} /> Cancel</button></div>
    </div>
  );
}
