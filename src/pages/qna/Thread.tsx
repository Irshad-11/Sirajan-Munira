import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X, Plus, CornerDownRight, Pin } from 'lucide-react';
import { RichTextView, docToPlainText } from '../../lib/richtext';
import { QAnswer, QHistory, QPerson, QQuestion, deleteAnswer, deleteQuestion, listHistory, qUrl, setFlag } from '../../lib/qna';
import { Avatar, Clamp, CopyBtn, LinkButtons, fmtDate, fmtDateTime, QnaData } from './parts';
import { AnswerForm, QuestionForm } from './QnaForms';

/* ---------------------------------------------------------------------------
   Thread rendering that stays usable with 100+ follow-ups:
   - indentation happens once (first follow-up level); deeper levels stay on the same rail with a "↳ to X" strip
   - each answer shows 2 follow-ups, then "Show N more" in batches of 10; 6+ follow-ups start folded to one line
   - long reply chains show the first and last reply with "N more replies" between
   - deeper than DEPTH_CAP opens in place with "Continue this thread"
   - a jump target (#a-…, #q-…, outline, sources) unfolds everything on its path
   --------------------------------------------------------------------------- */
export const DEPTH_CAP = 3;
const FIRST = 2, BATCH = 10, FOLD_AT = 6;
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const sortAnswers = (arr: QAnswer[]) => [...arr].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sort_order - b.sort_order || +new Date(a.created_at) - +new Date(b.created_at));

export interface ThreadCtxT {
  d: QnaData; isAdmin: boolean; reload: () => Promise<void>;
  path: Set<string>;            // ids on the way to the jump target (answers and questions)
  fold: { v: number; all: boolean | null }; // collapse-all / expand-all, bumped version resets local state
  jump: (id: string) => void;   // id = answer id or question id
  onFollow: (q: QQuestion, a: QAnswer) => void; // admin: open the follow-up composer for this answer
  composer: React.ReactNode;    // the composer to show under the answer it belongs to
  composerFor: string | null;   // answer id the composer belongs to
}
export const ThreadCtx = createContext<ThreadCtxT>(null as any);
const useT = () => useContext(ThreadCtx);

/** Every follow-up (recursively) and reply under a question, for counts. */
export function useCounts(d: QnaData, isAdmin: boolean) {
  return useMemo(() => {
    const vis = (x: { visibility: boolean }) => x.visibility || isAdmin;
    const memo = new Map<string, { fu: number; rep: number; last: string }>();
    const ofQ = (qid: string): { fu: number; rep: number; last: string } => {
      if (memo.has(qid)) return memo.get(qid)!;
      memo.set(qid, { fu: 0, rep: 0, last: '' });
      let fu = 0, rep = 0, last = '';
      (d.kids[qid] || []).filter(vis).forEach((k) => {
        const c = ofQ(k.id); const r = d.answers.filter((a) => a.question_id === k.id && vis(a)).length;
        fu += 1 + c.fu; rep += r + c.rep; const t = [k.created_at, c.last].sort().pop()!; if (t > last) last = t;
      });
      const v = { fu, rep, last }; memo.set(qid, v); return v;
    };
    /** follow-ups under one answer (all levels) */
    const ofAnswer = (a: QAnswer) => {
      let fu = 0, rep = 0, last = '';
      (d.kids[a.question_id] || []).filter((k) => vis(k) && k.parent_answer_id === a.id).forEach((k) => { const c = ofQ(k.id); fu += 1 + c.fu; rep += d.answers.filter((x) => x.question_id === k.id && vis(x)).length + c.rep; const t = [k.created_at, c.last].sort().pop()!; if (t > last) last = t; });
      return { fu, rep, last };
    };
    return { ofQ, ofAnswer };
  }, [d, isAdmin]);
}

/** ids from the thread root down to `id` (answer or question). */
export function pathTo(d: QnaData, id: string | null): Set<string> {
  const s = new Set<string>(); if (!id) return s;
  let a = d.answers.find((x) => x.id === id) || null;
  let q: QQuestion | null | undefined = a ? d.questions.find((x) => x.id === a!.question_id) : d.questions.find((x) => x.id === id);
  if (a) s.add(a.id);
  let guard = 0;
  while (q && guard++ < 200) {
    s.add(q.id);
    if (q.parent_answer_id) s.add(q.parent_answer_id);
    q = q.parent_id ? d.questions.find((x) => x.id === q!.parent_id) : null;
  }
  return s;
}

export function HistoryModal({ entity, id, onClose }: { entity: 'question' | 'answer'; id: string; onClose: () => void }) {
  const [rows, setRows] = useState<QHistory[] | null>(null);
  useEffect(() => { listHistory(entity, id).then(setRows).catch(() => setRows([])); }, [entity, id]);
  const label: Record<string, string> = { create: 'Created', update: 'Edited', visibility: 'Visibility / pin changed', importance: 'Importance changed', delete: 'Deleted' };
  return (
    <div className="qn-modal" role="dialog" aria-label="Edit history" onClick={onClose}>
      <div className="qn-modal__box" onClick={(e) => e.stopPropagation()}>
        <button className="qn-modal__x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        <h3>Edit history</h3>
        {!rows ? <p className="qn-state"><Loader2 size={15} className="spin" /> Loading…</p> : rows.length === 0 ? <p className="qn-state">No changes yet.</p> : (
          <ol className="qn-hist">
            {rows.map((r) => { const s = r.snapshot || {}; const text = s.title || (s.content ? docToPlainText(s.content).slice(0, 220) : ''); return <li key={r.id}><time>{fmtDateTime(r.changed_at)}</time><b>{label[r.action] || r.action}</b>{text && <p>Before: {text}</p>}</li>; })}
          </ol>
        )}
      </div>
    </div>
  );
}

export const run = async (fn: () => Promise<any>, after: () => void | Promise<void>) => { try { await fn(); await after(); } catch (e: any) { alert(e?.message || 'Action failed. Are you logged in?'); } };
export function MoreMenu({ children, label = 'More actions' }: { children: React.ReactNode; label?: string }) {
  return <details className="qn-menu mq-more-menu"><summary aria-label={label} title={label}>⋯</summary><div className="qn-menu__box">{children}</div></details>;
}

/** One answer, or (compact) a reply inside a follow-up. */
export function AnswerBlock({ a, q, compact, showFerka = true, children }: { a: QAnswer; q: QQuestion; compact?: boolean; showFerka?: boolean; children?: React.ReactNode }) {
  const { d, isAdmin, reload, jump, onFollow } = useT();
  const counts = useCounts(d, isAdmin);
  const p = a.person_id ? d.personById[a.person_id] : null;
  const [hist, setHist] = useState(false);
  const [editing, setEditing] = useState(false);
  const desig = a.meta?.designation || p?.designation; const ferka = d.ferkaOf(a);
  const when = a.meta?.answered_on ? fmtDate(a.meta.answered_on) : fmtDate(a.created_at);
  const c = compact ? null : counts.ofAnswer(a);
  const firstKid = c && c.fu ? (d.kids[q.id] || []).find((k) => k.parent_answer_id === a.id && (k.visibility || isAdmin)) : null;
  if (editing) return <AnswerForm data={d} question={q} a={a} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await reload(); }} />;
  return (
    <article id={`a-${a.id}`} className={`mq-a${compact ? ' mq-a--reply' : ''}${a.pinned && !compact ? ' is-pinned' : ''}${a.visibility ? '' : ' is-hidden'}`}>
      <header className="mq-ah">
        {p ? <Link to={`/qna/p/${p.slug}`} className="mq-ah__av" tabIndex={-1} aria-hidden="true"><Avatar p={p} size={compact ? 22 : 32} /></Link> : <Avatar p={null} size={compact ? 22 : 32} />}
        <div className="mq-ah__id">
          <p className="mq-ah__l1">
            {compact && <span className="mq-role">Reply</span>}
            {a.pinned && <Pin size={13} className="mq-pin" aria-label="Pinned answer" />}
            {p ? <Link to={`/qna/p/${p.slug}`} className="mq-name">{p.name}</Link> : <b className="mq-name">Unknown</b>}
            {ferka && showFerka && !compact && <span className="mq-fkl" style={{ ['--fc' as any]: d.ferkaColor(ferka) }}><i />{ferka}</span>}
            {compact && <a className="mq-when" href={`#a-${a.id}`}>{when}</a>}
          </p>
          {!compact && (
            <p className="mq-ah__l2">
              {[desig, a.meta?.medium].filter(Boolean).join(' · ')}{(desig || a.meta?.medium) && ' · '}<a className="mq-when" href={`#a-${a.id}`} title="Link to this answer">{when}</a>
              {!a.visibility && <em> · hidden</em>}
            </p>
          )}
          {compact && !a.visibility && <p className="mq-ah__l2"><em>hidden</em></p>}
        </div>
        <span className="mq-ah__end">
          <span className="mq-hov"><CopyBtn plain text={() => `${qUrl(q.id)}#a-${a.id}`} label="Copy link" done="Copied" /></span>
          {isAdmin && (
            <MoreMenu>
              <button onClick={() => setEditing(true)}>Edit {compact ? 'reply' : 'answer'}</button>
              <button onClick={() => onFollow(q, a)}>Ask follow-up</button>
              <button onClick={() => run(() => setFlag('qna_answers', a.id, { pinned: !a.pinned }, a), reload)}>{a.pinned ? 'Unpin' : 'Pin first'}</button>
              <button onClick={() => run(() => setFlag('qna_answers', a.id, { visibility: !a.visibility }, a), reload)}>{a.visibility ? 'Hide' : 'Show'}</button>
              <button onClick={() => setHist(true)}>History</button>
              <button className="danger" onClick={() => { if (confirm('Delete this answer?')) run(() => deleteAnswer(a), reload); }}>Delete</button>
            </MoreMenu>
          )}
        </span>
      </header>
      <div className="mq-abody">
        <Clamp lines={compact ? 8 : 14}><RichTextView doc={a.content} className="qn-rich mq-rich" /></Clamp>
        <LinkButtons links={a.sources} kind="source" />
        {isAdmin && !compact && <p className="mq-adm-inline"><button className="mq-alink" onClick={() => onFollow(q, a)} title={p ? `Ask ${p.name} a follow-up question` : undefined}><CornerDownRight size={13} /> Ask follow-up</button></p>}
        {children}
      </div>
      {hist && <HistoryModal entity="answer" id={a.id} onClose={() => setHist(false)} />}
    </article>
  );
}

/** Follow-ups under one answer, batched and foldable. */
export function Branch({ items, depth, answer }: { items: QQuestion[]; depth: number; answer?: QAnswer }) {
  const { d, isAdmin, path, fold } = useT();
  const counts = useCounts(d, isAdmin);
  const n = items.length;
  const hit = items.findIndex((k) => path.has(k.id));
  const startOpen = fold.all === true || (fold.all === null && n < FOLD_AT);
  const [open, setOpen] = useState(startOpen);
  const [limit, setLimit] = useState(n > FIRST + 1 ? FIRST : n);
  useEffect(() => { setOpen(fold.all === true || (fold.all === null && n < FOLD_AT)); setLimit(n > FIRST + 1 ? FIRST : n); }, [fold.v]); // eslint-disable-line
  useEffect(() => { if (hit >= 0) { setOpen(true); setLimit((l) => Math.max(l, hit + 1)); } }, [hit]);
  if (!n) return null;
  const tot = items.reduce((acc, k) => { const c = counts.ofQ(k.id); return { fu: acc.fu + 1 + c.fu, rep: acc.rep + d.answers.filter((a) => a.question_id === k.id && (a.visibility || isAdmin)).length + c.rep, last: [acc.last, k.created_at, c.last].sort().pop()! }; }, { fu: 0, rep: 0, last: '' });
  const summary = `${plural(tot.fu, 'follow-up')}${tot.rep ? ` · ${plural(tot.rep, 'reply', 'replies')}` : ''}`;
  const foldRef = React.useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); setLimit(n > FIRST + 1 ? FIRST : n); requestAnimationFrame(() => { const el = foldRef.current; if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'center' }); }); };
  if (!open) return <div ref={foldRef}><button className="mq-fold" onClick={() => setOpen(true)} aria-expanded={false}>▸ <b>{plural(tot.fu, 'follow-up')}</b>{tot.rep ? ` · ${plural(tot.rep, 'reply', 'replies')}` : ''} · last {fmtDate(tot.last)}</button></div>;
  const shown = items.slice(0, limit);
  const rest = n - shown.length;
  const restReplies = items.slice(limit).reduce((m, k) => m + d.answers.filter((a) => a.question_id === k.id && (a.visibility || isAdmin)).length + counts.ofQ(k.id).rep, 0);
  return (
    <div className="mq-branch" id={answer ? `fb-${answer.id}` : undefined} ref={foldRef}>
      {n >= FOLD_AT && <button className="mq-fold mq-fold--open" onClick={close} aria-expanded={true}>▾ {summary}</button>}
      {shown.map((k) => <FollowUp key={k.id} k={k} depth={depth} />)}
      {rest > 0 && <button className="mq-more" onClick={() => setLimit(limit + BATCH)}>{`Show ${Math.min(BATCH, rest)} more follow-up${Math.min(BATCH, rest) > 1 ? 's' : ''}`}<small> · {rest} not shown yet{restReplies ? ` (with ${plural(restReplies, 'reply', 'replies')})` : ''}</small></button>}
      {n >= FOLD_AT && <button className="mq-collapse" onClick={close}>▴ Collapse these {plural(tot.fu, 'follow-up')}</button>}
    </div>
  );
}

/** A follow-up question with its replies and deeper follow-ups. */
export function FollowUp({ k, depth }: { k: QQuestion; depth: number }) {
  const { d, isAdmin, reload, path, composer, composerFor } = useT();
  const counts = useCounts(d, isAdmin);
  const [cmp, setCmp] = useState<null | 'reply' | 'edit'>(null);
  const [hist, setHist] = useState(false);
  const [allReplies, setAllReplies] = useState(false);
  const [deep, setDeep] = useState(false);
  const replies = useMemo(() => sortAnswers(d.answers.filter((a) => a.question_id === k.id && (a.visibility || isAdmin))), [d.answers, k.id, isAdmin]);
  const kids = (d.kids[k.id] || []).filter((x) => x.visibility || isAdmin);
  const to = k.asked_to.map((id) => d.personById[id]).filter(Boolean) as QPerson[];
  const parentAns = k.parent_answer_id ? d.answers.find((a) => a.id === k.parent_answer_id) : null;
  const parentWho = parentAns?.person_id ? d.personById[parentAns.person_id]?.name : null;
  const done = async () => { setCmp(null); await reload(); };
  if (cmp === 'edit') return <QuestionForm data={d} q={k} onClose={() => setCmp(null)} onSaved={done} />;
  const hiddenMid = replies.length > 3 && !allReplies && !replies.slice(1, -1).some((a) => path.has(a.id));
  const visReplies = hiddenMid ? [replies[0], replies[replies.length - 1]] : replies;
  const deeperOpen = depth < DEPTH_CAP || deep || kids.some((x) => path.has(x.id));
  return (
    <section className={`mq-fu${depth > 1 ? ' mq-fu--flat' : ''}${k.visibility ? '' : ' is-hidden'}`} id={`q-${k.id}`}>
      <div className="mq-fu__lbl">
        <CornerDownRight size={13} aria-hidden="true" />
        {depth > 1 && parentWho ? <span>Follow-up · reply to {parentWho}</span> : <span>Follow-up{to.length > 0 && <> to {to.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<Link to={`/qna/p/${p.slug}`}>{p.name}</Link></React.Fragment>)}</>}</span>}
        <span> · {fmtDate(k.created_at)}</span>
        {!replies.length && <span className="mq-await"> · awaiting reply</span>}
        {!k.visibility && <em> · hidden</em>}
        {isAdmin && (
          <MoreMenu>
            <button onClick={() => setCmp('reply')}>Add reply</button>
            <button onClick={() => setCmp('edit')}>Edit follow-up</button>
            <button onClick={() => run(() => setFlag('qna_questions', k.id, { is_main: !k.is_main }, k), reload)}>{k.is_main ? 'Remove from main list' : 'Also list as main question'}</button>
            <button onClick={() => run(() => setFlag('qna_questions', k.id, { visibility: !k.visibility }, k), reload)}>{k.visibility ? 'Hide' : 'Show'}</button>
            <button onClick={() => setHist(true)}>History</button>
            <button className="danger" onClick={() => { if (confirm('Delete this follow-up and its replies?')) run(() => deleteQuestion(k), reload); }}>Delete</button>
          </MoreMenu>
        )}
      </div>
      <h3 className="mq-fu__q"><span className="mq-qmark" aria-hidden="true">Q</span><Link to={`/qna/q/${k.id}`}>{k.title}</Link></h3>
      {k.description && <Clamp lines={3} className="mq-fu__desc"><RichTextView doc={k.description} className="qn-rich mq-rich" /></Clamp>}
      <LinkButtons links={k.links} />
      <LinkButtons links={k.sources} kind="source" />
      {visReplies.map((a, i) => (
        <React.Fragment key={a.id}>
          {hiddenMid && i === 1 && <button className="mq-midmore" onClick={() => setAllReplies(true)}>· {plural(replies.length - 2, 'more reply', 'more replies')} ·</button>}
          <AnswerBlock a={a} q={k} compact>
            {deeperOpen
              ? <Branch items={kids.filter((x) => x.parent_answer_id === a.id)} depth={depth + 1} answer={a} />
              : kids.some((x) => x.parent_answer_id === a.id) && <button className="mq-more" onClick={() => setDeep(true)}>Continue this thread ({counts.ofAnswer(a).fu} more) →</button>}
            {composerFor === a.id && composer}
          </AnswerBlock>
        </React.Fragment>
      ))}
      {deeperOpen && <Branch items={kids.filter((x) => !x.parent_answer_id || !replies.some((a) => a.id === x.parent_answer_id))} depth={depth + 1} />}
      {cmp === 'reply' && <AnswerForm data={d} question={k} onClose={() => setCmp(null)} onSaved={done} />}
      {isAdmin && !cmp && !replies.length && <p className="mq-adm-inline"><button className="mq-alink" onClick={() => setCmp('reply')}><Plus size={13} /> Add reply</button></p>}
      {hist && <HistoryModal entity="question" id={k.id} onClose={() => setHist(false)} />}
    </section>
  );
}
