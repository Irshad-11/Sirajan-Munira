-- ============================================================================
-- QnA (প্রশ্নোত্তর) — run once in Supabase SQL Editor. Safe to re-run.
-- Events for "Did you know" live in site_settings (key: did_you_know), no table needed.
-- ============================================================================
create extension if not exists pgcrypto;

create table if not exists qna_people (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  avatar_url text,
  designation text,
  ferka text,                       -- school / group label, answers are grouped by this
  bio text,
  links jsonb not null default '[]'::jsonb,   -- [{label,url}]
  visibility boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists qna_topics (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  sort_order int not null default 0
);
create table if not exists qna_tags (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null
);
create table if not exists qna_questions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description jsonb,
  topic_id uuid references qna_topics(id) on delete set null,
  tag_ids uuid[] not null default '{}',
  links jsonb not null default '[]'::jsonb,     -- [{label,url,heading_id?}]
  sources jsonb not null default '[]'::jsonb,   -- [{label,url}]
  visibility boolean not null default true,
  pinned boolean not null default false,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists qna_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references qna_questions(id) on delete cascade,
  person_id uuid references qna_people(id) on delete set null,
  content jsonb,
  sources jsonb not null default '[]'::jsonb,
  visibility boolean not null default true,
  pinned boolean not null default false,
  sort_order int not null default 0,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists qna_ratings (
  target_type text not null check (target_type in ('question','answer')),
  target_id uuid not null,
  visitor_id text not null,
  stars int not null check (stars between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (target_type, target_id, visitor_id)
);
create table if not exists qna_history (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('question','answer','person')),
  entity_id uuid not null,
  action text not null,                   -- create | update | delete | visibility
  snapshot jsonb,                         -- state BEFORE the change
  changed_at timestamptz not null default now()
);
create index if not exists qna_answers_q on qna_answers(question_id);
create index if not exists qna_answers_p on qna_answers(person_id);
create index if not exists qna_history_e on qna_history(entity, entity_id, changed_at desc);

create or replace view qna_rating_stats as
  select target_type, target_id, count(*)::int as votes, round(avg(stars)::numeric, 2) as average
  from qna_ratings group by target_type, target_id;

alter table qna_people enable row level security;
alter table qna_topics enable row level security;
alter table qna_tags enable row level security;
alter table qna_questions enable row level security;
alter table qna_answers enable row level security;
alter table qna_ratings enable row level security;
alter table qna_history enable row level security;

do $$ declare t text; begin
  foreach t in array array['qna_people','qna_topics','qna_tags','qna_questions','qna_answers','qna_history'] loop
    execute format('drop policy if exists "admin write %1$s" on %1$s', t);
    execute format('create policy "admin write %1$s" on %1$s for all using (auth.role() = ''authenticated'') with check (auth.role() = ''authenticated'')', t);
  end loop;
end $$;
drop policy if exists "public read qna_people" on qna_people;
create policy "public read qna_people" on qna_people for select using (visibility or auth.role() = 'authenticated');
drop policy if exists "public read qna_topics" on qna_topics;
create policy "public read qna_topics" on qna_topics for select using (true);
drop policy if exists "public read qna_tags" on qna_tags;
create policy "public read qna_tags" on qna_tags for select using (true);
drop policy if exists "public read qna_questions" on qna_questions;
create policy "public read qna_questions" on qna_questions for select using (visibility or auth.role() = 'authenticated');
drop policy if exists "public read qna_answers" on qna_answers;
create policy "public read qna_answers" on qna_answers for select using (
  (visibility and exists (select 1 from qna_questions q where q.id = question_id and q.visibility)) or auth.role() = 'authenticated');
drop policy if exists "public read qna_history" on qna_history;
create policy "public read qna_history" on qna_history for select using (auth.role() = 'authenticated');
-- ratings: no direct table access for visitors; they go through qna_rate() below
drop policy if exists "anyone rates" on qna_ratings;
drop policy if exists "anyone updates own rating" on qna_ratings;
drop policy if exists "public read ratings" on qna_ratings;
drop policy if exists "admin read ratings" on qna_ratings;
create policy "admin read ratings" on qna_ratings for select using (auth.role() = 'authenticated');
create or replace function qna_rate(p_type text, p_id uuid, p_visitor text, p_stars int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_stars < 1 or p_stars > 5 or coalesce(length(p_visitor),0) < 8 then raise exception 'bad rating'; end if;
  if p_type = 'question' then
    if not exists (select 1 from qna_questions where id = p_id and visibility) then raise exception 'not found'; end if;
  elsif p_type = 'answer' then
    if not exists (select 1 from qna_answers a join qna_questions q on q.id = a.question_id where a.id = p_id and a.visibility and q.visibility) then raise exception 'not found'; end if;
  else raise exception 'bad type'; end if;
  insert into qna_ratings(target_type, target_id, visitor_id, stars, updated_at) values (p_type, p_id, p_visitor, p_stars, now())
  on conflict (target_type, target_id, visitor_id) do update set stars = excluded.stars, updated_at = now();
end $$;
revoke all on function qna_rate(text, uuid, text, int) from public;
grant execute on function qna_rate(text, uuid, text, int) to anon, authenticated;
grant select on qna_rating_stats to anon, authenticated;


-- ============================================================================
-- v08.26.34 (2): conversation threads. Safe to re-run.
--   follow-up questions: parent_id (+ parent_answer_id = which answer it follows, asked_to = who it is for)
--   is_main: show in the main question list (follow-ups default to false, can be toggled on)
--   answers.meta: per-answer snapshot {designation, ferka, answered_on, medium}
-- ============================================================================
alter table qna_questions add column if not exists parent_id uuid references qna_questions(id) on delete set null;
alter table qna_questions add column if not exists parent_answer_id uuid references qna_answers(id) on delete set null;
alter table qna_questions add column if not exists asked_to uuid[] not null default '{}';
alter table qna_questions add column if not exists is_main boolean not null default true;
alter table qna_answers add column if not exists meta jsonb not null default '{}'::jsonb;
create index if not exists qna_questions_parent_idx on qna_questions(parent_id);
alter table qna_questions drop constraint if exists qna_no_self_parent;
alter table qna_questions add constraint qna_no_self_parent check (parent_id is distinct from id);
