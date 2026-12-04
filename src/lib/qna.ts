import { supabase, RichDoc } from './supabase';
import { docToPlainText } from './richtext';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface QLink { label: string; url: string; heading_id?: string | null }
export interface QPerson {
  id: string; slug: string; name: string; avatar_url: string | null; designation: string | null; ferka: string | null;
  bio: string | null; links: QLink[]; visibility: boolean; created_at: string; updated_at: string;
}
export interface QTopic { id: string; slug: string; name: string; sort_order: number }
export interface QTag { id: string; slug: string; name: string }
export interface QQuestion {
  id: string; title: string; description: RichDoc | null; topic_id: string | null; tag_ids: string[]; links: QLink[]; sources: QLink[];
  visibility: boolean; pinned: boolean; search_text: string; created_at: string; updated_at: string;
  parent_id: string | null; parent_answer_id: string | null; asked_to: string[]; is_main: boolean;
  /** 1–5, set by the admin only (migration 20261204_qna_importance.sql). Null = not set. */
  importance?: number | null;
  /** Supporting files/links for this thread (not sources). Migration 20261205_qna_v3.sql. */
  attachments?: QAttachment[] | null;
}
export type AttachKind = 'document' | 'image' | 'link' | 'media';
export interface QAttachment { id: string; label: string; url: string; kind: AttachKind; note?: string; size?: number | null; added_at?: string }
/** Admin-only reminder of a possible follow-up (table qna_planned). asked_id = the real follow-up once asked. */
export interface QPlanned { id: string; question_id: string; title: string; person_id: string | null; asked_id: string | null; done_at: string | null; created_at: string }
export interface QNote { id: string; body: string; question_id: string | null; status: 'open' | 'used' | 'archived'; pinned: boolean; created_at: string; updated_at: string }
export interface AnswerMeta { designation?: string; ferka?: string; answered_on?: string; medium?: string }
export interface QAnswer {
  id: string; question_id: string; person_id: string | null; content: RichDoc | null; sources: QLink[];
  visibility: boolean; pinned: boolean; sort_order: number; search_text: string; created_at: string; updated_at: string;
  meta: AnswerMeta;
}
export interface QHistory { id: string; entity: 'question' | 'answer' | 'person'; entity_id: string; action: string; snapshot: any; changed_at: string }

const slugify = (s: string) => (s.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-|-$/g, '') || 'item') + '-' + Math.random().toString(36).slice(2, 6);

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------
async function all<T>(table: string, order?: string, asc = true): Promise<T[]> {
  let q: any = supabase.from(table).select('*');
  if (order) q = q.order(order, { ascending: asc });
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as T[];
}
export const listPeople = () => all<QPerson>('qna_people', 'name');
export const listTopics = () => all<QTopic>('qna_topics', 'sort_order');
export const listTags = () => all<QTag>('qna_tags', 'name');
export const listQuestions = () => all<QQuestion>('qna_questions', 'created_at', false);
export const listAnswers = async (questionId?: string) => {
  let q: any = supabase.from('qna_answers').select('*').order('sort_order').order('created_at');
  if (questionId) q = q.eq('question_id', questionId);
  const { data, error } = await q; if (error) throw error;
  return (data || []) as QAnswer[];
};
export async function getQuestion(id: string): Promise<QQuestion | null> {
  const { data } = await supabase.from('qna_questions').select('*').eq('id', id).maybeSingle();
  return (data as QQuestion) || null;
}
export async function getPerson(slugOrId: string): Promise<QPerson | null> {
  const col = /^[0-9a-f-]{36}$/i.test(slugOrId) ? 'id' : 'slug';
  const { data } = await supabase.from('qna_people').select('*').eq(col, slugOrId).maybeSingle();
  return (data as QPerson) || null;
}
export async function listHistory(entity: string, id: string): Promise<QHistory[]> {
  const { data } = await supabase.from('qna_history').select('*').eq('entity', entity).eq('entity_id', id).order('changed_at', { ascending: false });
  return (data || []) as QHistory[];
}

// ---------------------------------------------------------------------------
// Admin writes (every update stores the previous state in qna_history)
// ---------------------------------------------------------------------------
async function logHistory(entity: QHistory['entity'], id: string, action: string, before: any) {
  await supabase.from('qna_history').insert({ entity, entity_id: id, action, snapshot: before ?? null });
}
const qText = (title: string, desc: RichDoc | null) => `${title} ${desc ? docToPlainText(desc) : ''}`.trim();

export async function saveQuestion(input: Partial<QQuestion> & { title: string }, before?: QQuestion | null): Promise<QQuestion> {
  const row: any = {
    title: input.title.trim(), description: input.description ?? null, topic_id: input.topic_id || null, tag_ids: input.tag_ids || [],
    links: input.links || [], sources: input.sources || [], visibility: input.visibility ?? true, pinned: input.pinned ?? false,
    parent_id: input.parent_id || null, parent_answer_id: input.parent_answer_id || null, asked_to: input.asked_to || [], is_main: input.is_main ?? !input.parent_id,
    search_text: qText(input.title, input.description ?? null), updated_at: new Date().toISOString(),
  };
  if (input.importance != null) row.importance = input.importance;   // only sent when set, so the app still works before the importance migration
  if (input.id) {
    const { data, error } = await supabase.from('qna_questions').update(row).eq('id', input.id).select().single();
    if (error) throw error; if (before) await logHistory('question', input.id, 'update', before); return data as QQuestion;
  }
  const { data, error } = await supabase.from('qna_questions').insert(row).select().single();
  if (error) throw error; await logHistory('question', (data as any).id, 'create', null); return data as QQuestion;
}
export async function deleteQuestion(q: QQuestion) {
  const { error } = await supabase.from('qna_questions').delete().eq('id', q.id); if (error) throw error;
  await logHistory('question', q.id, 'delete', q);
}
export async function saveAnswer(input: Partial<QAnswer> & { question_id: string }, before?: QAnswer | null): Promise<QAnswer> {
  const row: any = {
    question_id: input.question_id, person_id: input.person_id || null, content: input.content ?? null, sources: input.sources || [],
    visibility: input.visibility ?? true, pinned: input.pinned ?? false, sort_order: input.sort_order ?? 0, meta: input.meta || {},
    search_text: input.content ? docToPlainText(input.content) : '', updated_at: new Date().toISOString(),
  };
  if (input.id) {
    const { data, error } = await supabase.from('qna_answers').update(row).eq('id', input.id).select().single();
    if (error) throw error; if (before) await logHistory('answer', input.id, 'update', before); return data as QAnswer;
  }
  const { data, error } = await supabase.from('qna_answers').insert(row).select().single();
  if (error) throw error; await logHistory('answer', (data as any).id, 'create', null); return data as QAnswer;
}
export async function deleteAnswer(a: QAnswer) {
  const { error } = await supabase.from('qna_answers').delete().eq('id', a.id); if (error) throw error;
  await logHistory('answer', a.id, 'delete', a);
}
/** Admin-only importance (1–5, or null to clear). Visitors only see it. */
export async function setImportance(q: QQuestion, value: number | null) {
  const { error } = await supabase.from('qna_questions').update({ importance: value, updated_at: new Date().toISOString() }).eq('id', q.id);
  if (error) throw new Error(/importance/.test(error.message) ? 'Run supabase/migrations/20261204_qna_importance.sql once, then try again.' : error.message);
  await logHistory('question', q.id, 'importance', q);
}
const V3 = 'Run supabase/migrations/20261205_qna_v3.sql once in Supabase, then try again.';
/** Saves only the given jsonb fields of a question (attachments / planned follow-ups). */
export async function patchQuestion(q: QQuestion, patch: Pick<QQuestion, 'attachments'>, action = 'update') {
  const { error } = await supabase.from('qna_questions').update(patch).eq('id', q.id);
  if (error) throw new Error(/attachments|column/.test(error.message) ? V3 : error.message);
  if (action !== 'silent') await logHistory('question', q.id, action, q);
}
export const newId = () => (crypto as any).randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
export function guessKind(url: string, mime?: string): AttachKind {
  const u = url.toLowerCase(); const m = (mime || '').toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/.test(u)) return 'image';
  if (m.startsWith('audio/') || m.startsWith('video/') || /\.(mp3|m4a|wav|ogg|mp4|webm|mov)(\?|$)/.test(u) || /youtu\.?be|vimeo|soundcloud/.test(u)) return 'media';
  if (m.includes('pdf') || m.includes('document') || m.includes('text') || /\.(pdf|docx?|xlsx?|pptx?|txt|md|epub|odt|csv)(\?|$)/.test(u)) return 'document';
  return 'link';
}

// Planned follow-ups (table qna_planned, admin-only)
export async function listPlanned(): Promise<QPlanned[]> {
  const { data, error } = await supabase.from('qna_planned').select('*').order('created_at', { ascending: true });
  if (error) return [];   // table missing (migration not run) or not admin: just show none
  return (data || []) as QPlanned[];
}
export async function savePlanned(p: Partial<QPlanned> & { question_id: string; title: string }): Promise<QPlanned> {
  const row: any = { question_id: p.question_id, title: p.title.trim(), person_id: p.person_id ?? null, asked_id: p.asked_id ?? null, done_at: p.done_at ?? null };
  const q = p.id ? supabase.from('qna_planned').update(row).eq('id', p.id) : supabase.from('qna_planned').insert(row);
  const { data, error } = await q.select().single();
  if (error) throw new Error(/qna_planned|relation|schema cache/.test(error.message) ? V3 : error.message);
  return data as QPlanned;
}
export async function deletePlanned(id: string) { const { error } = await supabase.from('qna_planned').delete().eq('id', id); if (error) throw error; }

// Admin quick notes (table qna_notes, admin-only)
export async function listNotes(): Promise<QNote[]> {
  const { data, error } = await supabase.from('qna_notes').select('*').order('updated_at', { ascending: false });
  if (error) throw new Error(/qna_notes|relation|schema cache/.test(error.message) ? V3 : error.message);
  return (data || []) as QNote[];
}
export async function saveNote(n: Partial<QNote> & { body: string }): Promise<QNote> {
  const row: any = { body: n.body, question_id: n.question_id ?? null, status: n.status || 'open', pinned: !!n.pinned, updated_at: new Date().toISOString() };
  const q = n.id ? supabase.from('qna_notes').update(row).eq('id', n.id) : supabase.from('qna_notes').insert(row);
  const { data, error } = await q.select().single();
  if (error) throw new Error(/qna_notes|relation|schema cache/.test(error.message) ? V3 : error.message);
  return data as QNote;
}
export async function deleteNote(id: string) { const { error } = await supabase.from('qna_notes').delete().eq('id', id); if (error) throw error; }

export async function setFlag(table: 'qna_questions' | 'qna_answers', id: string, patch: { visibility?: boolean; pinned?: boolean; is_main?: boolean }, before: any) {
  const { error } = await supabase.from(table).update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id); if (error) throw error;
  await logHistory(table === 'qna_questions' ? 'question' : 'answer', id, 'visibility', before);
}
export async function savePerson(p: Partial<QPerson> & { name: string }, before?: QPerson | null): Promise<QPerson> {
  const row: any = { name: p.name.trim(), avatar_url: p.avatar_url || null, designation: p.designation || null, ferka: p.ferka?.trim() || null, bio: p.bio || null, links: p.links || [], visibility: p.visibility ?? true, updated_at: new Date().toISOString() };
  if (p.id) {
    if (before) await logHistory('person', p.id, 'update', before);
    const { data, error } = await supabase.from('qna_people').update(row).eq('id', p.id).select().single(); if (error) throw error; return data as QPerson;
  }
  const { data, error } = await supabase.from('qna_people').insert({ ...row, slug: slugify(p.name) }).select().single(); if (error) throw error; return data as QPerson;
}
export async function deletePerson(p: QPerson) { await logHistory('person', p.id, 'delete', p); const { error } = await supabase.from('qna_people').delete().eq('id', p.id); if (error) throw error; }
export async function saveTopic(t: Partial<QTopic> & { name: string }): Promise<QTopic | null> {
  if (t.id) { const { error } = await supabase.from('qna_topics').update(t.sort_order == null ? { name: t.name } : { name: t.name, sort_order: t.sort_order }).eq('id', t.id); if (error) throw error; return null; }
  const { data, error } = await supabase.from('qna_topics').insert({ name: t.name.trim(), slug: slugify(t.name), sort_order: t.sort_order ?? 0 }).select().single(); if (error) throw error; return data as QTopic;
}
export async function deleteTopic(id: string) { const { error } = await supabase.from('qna_topics').delete().eq('id', id); if (error) throw error; }
export async function saveTag(t: Partial<QTag> & { name: string }): Promise<QTag | null> {
  if (t.id) { const { error } = await supabase.from('qna_tags').update({ name: t.name }).eq('id', t.id); if (error) throw error; return null; }
  const { data, error } = await supabase.from('qna_tags').insert({ name: t.name.trim(), slug: slugify(t.name) }).select().single(); if (error) throw error; return data as QTag;
}
export async function deleteTag(id: string) { const { error } = await supabase.from('qna_tags').delete().eq('id', id); if (error) throw error; }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export const qUrl = (id: string) => `${window.location.origin}/qna/q/${id}`;
/** Turns "heading id / site link / external url" into a router-safe target. */
export function linkTarget(l: QLink): { href: string; external: boolean } {
  if (l.heading_id) return { href: `/f/${l.heading_id}`, external: false };
  const u = (l.url || '').trim();
  if (/^https?:\/\//i.test(u)) { try { const x = new URL(u); if (x.origin === window.location.origin) return { href: x.pathname + x.search + x.hash, external: false }; } catch { /* ignore */ } return { href: u, external: true }; }
  if (u.startsWith('/')) return { href: u, external: false };
  return { href: 'https://' + u, external: true };
}
const SAVED = 'sm_qna_saved';
export const savedQuestions = (): string[] => { try { return JSON.parse(localStorage.getItem(SAVED) || '[]'); } catch { return []; } };
export function toggleSaved(id: string): boolean {
  const s = new Set(savedQuestions()); const on = !s.has(id); on ? s.add(id) : s.delete(id);
  try { localStorage.setItem(SAVED, JSON.stringify([...s])); } catch { /* ignore */ }
  return on;
}
