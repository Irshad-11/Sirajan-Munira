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
export function QuestionForm({ data, q, parent, onClose, onSaved }: { data: QnaData; q?: QQuestion | null; parent?: ParentCtx | null; onClose: () => void; onSaved: (q: QQuestion) => void }) {
  const pq = parent?.question || (q?.parent_id ? data.questions.find((x) => x.id === q.parent_id) : null) || null;
  const [f, setF] = useState<QQuestion>(q || {
    id: '', title: '', description: null, topic_id: pq?.topic_id || null, tag_ids: pq ? [...pq.tag_ids] : [], links: [], sources: [], visibility: true, pinned: false, search_text: '', created_at: '', updated_at: '',
    parent_id: parent?.question.id || null, parent_answer_id: parent?.answer?.id || null, asked_to: parent?.person ? [parent.person.id] : [], is_main: !parent,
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
      <textarea className="qc-title" rows={2} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={isFollow ? 'Your follow-up question' : 'Write the question'} aria-label="Question title" autoFocus />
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
      </div>
      {err && <p className="qn-err">{err}</p>}
      <div className="qn-actions"><button className="primary" disabled={!f.title.trim() || busy} onClick={submit}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {q ? 'Save changes' : isFollow ? 'Add follow-up' : 'Add question'}</button><button className="secondary" onClick={onClose}><X size={14} /> Cancel</button></div>
    </div>
  );
}

/** Answer composer: the person's profile fills the meta fields, everything stays editable. */
export function AnswerForm({ data, question, a, defaultPersonId, onClose, onSaved }: { data: QnaData; question: QQuestion; a?: QAnswer | null; defaultPersonId?: string | null; onClose: () => void; onSaved: () => void }) {
  const last = useMemo(() => [...data.answers].sort((x, y) => +new Date(y.created_at) - +new Date(x.created_at))[0], [data.answers]);
  const startPerson = a?.person_id || defaultPersonId || question.asked_to[0] || last?.person_id || null;
  const fill = (pid: string | null, keepMedium?: string) => {
    const p = pid ? data.personById[pid] : null;
    const prev = data.answers.filter((x) => x.person_id === pid).sort((x, y) => +new Date(y.created_at) - +new Date(x.created_at))[0];
    return { designation: p?.designation || '', ferka: p?.ferka || '', answered_on: today(), medium: keepMedium ?? prev?.meta?.medium ?? '' };
  };
  const [f, setF] = useState<QAnswer>(a || { id: '', question_id: question.id, person_id: startPerson, content: null, sources: [], visibility: true, pinned: false, sort_order: 0, search_text: '', created_at: '', updated_at: '', meta: fill(startPerson) });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (p: Partial<QAnswer>) => setF((x) => ({ ...x, ...p }));
  const meta = (p: Partial<QAnswer['meta']>) => setF((x) => ({ ...x, meta: { ...x.meta, ...p } }));
  const mk = useCreators(data);
  const person = f.person_id ? data.personById[f.person_id] : null;
  const pick = (id: string | null) => setF((x) => { const n = fill(id, x.meta?.medium); return { ...x, person_id: id, meta: { ...x.meta, designation: n.designation, ferka: n.ferka, answered_on: x.meta?.answered_on || n.answered_on, medium: x.meta?.medium || n.medium } }; });
  const submit = async () => { setBusy(true); setErr(''); try { await saveAnswer({ ...f, id: a?.id }, a || null); onSaved(); } catch (e: any) { setErr(e?.message || 'Not saved. Are you logged in as admin?'); } setBusy(false); };
  return (
    <div className="qc qc--answer" role="dialog" aria-label={a ? 'Edit answer' : 'New answer'}>
      <div className="qc-head"><b>{a ? 'Edit answer' : 'Add answer'}</b><span>to “{question.title.length > 60 ? question.title.slice(0, 60) + '…' : question.title}”</span></div>
      <Combo label="Answered by" options={peopleOpts(data)} value={f.person_id} onChange={pick} onCreate={mk.person} clearable={false} placeholder="Choose or add a person" createLabel="Add person" />
      <div className="qc-meta">
        <label>Designation<input value={f.meta?.designation || ''} onChange={(e) => meta({ designation: e.target.value })} placeholder={person?.designation || 'e.g. Researcher'} /></label>
        <label>Ferka / school<input value={f.meta?.ferka || ''} onChange={(e) => meta({ ferka: e.target.value })} placeholder={person?.ferka || 'e.g. Hanafi'} list="qn-ferka-list" /></label>
        <label>Answered on<input type="date" value={f.meta?.answered_on || ''} onChange={(e) => meta({ answered_on: e.target.value })} /></label>
        <label>Medium / where<input value={f.meta?.medium || ''} onChange={(e) => meta({ medium: e.target.value })} placeholder="e.g. Live session, Book, Message" /></label>
        <datalist id="qn-ferka-list">{[...new Set(data.people.map((p) => p.ferka).filter(Boolean) as string[])].map((x) => <option key={x} value={x} />)}</datalist>
      </div>
      <p className="qn-hint">These four fields come from the person's profile. Change them here and only this answer changes.</p>
      <div className="qc-ed" aria-label="Answer">
        <span className="qp-lbl">Answer. Use the link button for hyperlinks or link-buttons; paste images directly.</span>
        <RichEditor content={f.content as any} onChange={(d) => set({ content: d })} placeholder="Write the answer…" imagePathPrefix="qna" />
      </div>
      <LinkListEditor title="Sources" value={f.sources} onChange={(sources) => set({ sources })} />
      <div className="qc-flags">
        <label className="qn-check"><input type="checkbox" checked={f.visibility} onChange={(e) => set({ visibility: e.target.checked })} /> Visible</label>
        <label className="qn-check"><input type="checkbox" checked={f.pinned} onChange={(e) => set({ pinned: e.target.checked })} /> Pin first</label>
        <label className="qc-order">Order<input type="number" value={f.sort_order} onChange={(e) => set({ sort_order: +e.target.value })} /></label>
      </div>
      {err && <p className="qn-err">{err}</p>}
      <div className="qn-actions"><button className="primary" disabled={!f.person_id || busy} onClick={submit}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {a ? 'Save changes' : 'Add answer'}</button><button className="secondary" onClick={onClose}><X size={14} /> Cancel</button></div>
    </div>
  );
}

export function PersonForm({ p, ferkas, onClose, onSaved }: { p?: QPerson | null; ferkas: string[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<QPerson>(p || { id: '', slug: '', name: '', avatar_url: null, designation: '', ferka: '', bio: '', links: [], visibility: true, created_at: '', updated_at: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (x: Partial<QPerson>) => setF((v) => ({ ...v, ...x }));
  const up = async (file?: File) => { if (!file) return; setBusy(true); try { set({ avatar_url: await uploadImage(file, 'qna-people') }); } catch { setErr('Upload failed. Paste an image URL instead.'); } setBusy(false); };
  const submit = async () => { setBusy(true); setErr(''); try { await savePerson({ ...f, id: p?.id }, p || null); onSaved(); } catch (e: any) { setErr(e?.message || 'Not saved'); } setBusy(false); };
  return (
    <div className="qn-form" role="dialog" aria-label="Person editor">
      <h3>{p ? 'Edit profile' : 'New person'}</h3>
      <div className="qn-grid2">
        <label>Name<input value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Designation<input value={f.designation || ''} onChange={(e) => set({ designation: e.target.value })} placeholder="e.g. Researcher, Teacher" /></label>
      </div>
      <div className="qn-grid2">
        <label>Ferka / school<input list="qn-ferkas" value={f.ferka || ''} onChange={(e) => set({ ferka: e.target.value })} /><datalist id="qn-ferkas">{ferkas.map((x) => <option key={x} value={x} />)}</datalist></label>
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
