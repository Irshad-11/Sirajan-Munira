-- ============================================================================
-- QnA v3: thread attachments (public), planned follow-ups and quick notes (admin only). Run once in the Supabase SQL Editor. Safe to re-run.
-- (Run 20261204_qna_importance.sql first if you have not.)
-- ============================================================================
alter table qna_questions add column if not exists attachments jsonb not null default '[]'::jsonb;        -- supporting files/links (public)

-- Planned follow-ups: admin-only reminders (titles) of possible counter-questions.
create table if not exists qna_planned (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references qna_questions(id) on delete cascade,
  title text not null,
  person_id uuid references qna_people(id) on delete set null,
  asked_id uuid references qna_questions(id) on delete set null,   -- the real follow-up, once asked
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists qna_planned_question_idx on qna_planned(question_id);
alter table qna_planned enable row level security;
drop policy if exists "admin all qna_planned" on qna_planned;
create policy "admin all qna_planned" on qna_planned for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
revoke all on qna_planned from anon;

create table if not exists qna_notes (
  id uuid primary key default gen_random_uuid(),
  body text not null default '',
  question_id uuid references qna_questions(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'used', 'archived')),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qna_notes_question_idx on qna_notes(question_id);
alter table qna_notes enable row level security;
drop policy if exists "admin all qna_notes" on qna_notes;
create policy "admin all qna_notes" on qna_notes for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
revoke all on qna_notes from anon;
