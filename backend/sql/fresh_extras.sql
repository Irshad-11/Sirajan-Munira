-- ============================================================================
-- ONLY for `manage.py init-db --fresh`: parts the live Supabase database has but the repository's SQL files
-- do not (supabase/migrations/20260924_search_pagination.sql is empty). An imported backup brings the real
-- versions, so this file is never applied to it. Every object is created only when it is missing.
-- ============================================================================

-- ---- derived heading columns (the site reads title_text / search_text) ----
alter table public.headings add column if not exists importance_level smallint;
alter table public.headings add column if not exists title_text text;
alter table public.headings add column if not exists search_text text;

create or replace function public.sm_doc_text(doc jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(t #>> '{}', ' '), '') from jsonb_path_query(coalesce(doc, '{}'::jsonb), 'strict $.**.text') t
  where jsonb_typeof(t) = 'string'
$$;

create or replace function public.sm_headings_derive() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.content is distinct from old.content or new.title_text is null or new.search_text is null then
    new.title_text := btrim(regexp_replace(public.sm_doc_text(new.content -> 'content' -> 0), '\s+', ' ', 'g'));
    new.search_text := btrim(regexp_replace(public.sm_doc_text(new.content), '\s+', ' ', 'g'));
  end if;
  return new;
end $$;
drop trigger if exists sm_headings_derive on public.headings;
create trigger sm_headings_derive before insert or update on public.headings for each row execute function public.sm_headings_derive();
update public.headings set title_text = null where title_text is null;   -- fills the derived columns of existing rows

-- ---- collections: visibility and timestamps ----
alter table public.categories add column if not exists visibility boolean not null default true;
alter table public.categories add column if not exists created_at timestamptz not null default now();
alter table public.categories add column if not exists updated_at timestamptz not null default now();

-- ---- site settings (Did-you-know, AI concepts …) ----
create table if not exists public.site_settings (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_settings') then
    create policy "anyone reads settings" on public.site_settings for select using (true);
    create policy "admin writes settings" on public.site_settings for all to authenticated using (true) with check (true);
  end if;
end $$;

-- ---- counters ----
create or replace function public.get_visitor_count() returns bigint language sql stable security definer set search_path = public as $$
  select count(distinct anon_visitor_id) from analytics_events where anon_visitor_id is not null
$$;

create or replace function public.get_unread_message_count() returns bigint language sql stable as $$
  select count(*) from messages where read is not true
$$;

create or replace function public.sm_book_stats(ids uuid[]) returns table (book_id uuid, heading_count bigint, view_count bigint)
language sql stable security definer set search_path = public as $$
  select b.id,
         (select count(*) from headings h where h.book_id = b.id),
         (select count(*) from analytics_events e where e.target_type = 'book' and e.target_id = b.id::text)
  from books b where b.id = any(ids)
$$;

create or replace function public.sm_category_stats(ids uuid[]) returns table (category_id uuid, entry_count bigint, book_count bigint, view_count bigint)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*) from category_headings ch where ch.category_id = c.id),
         (select count(distinct h.book_id) from category_headings ch join headings h on h.id = ch.heading_id where ch.category_id = c.id),
         (select count(*) from analytics_events e where e.target_type in ('category', 'collection') and e.target_id = c.id::text)
  from categories c where c.id = any(ids)
$$;

-- ---- keyword search (every word must appear); runs with the caller's rights, so hidden books stay hidden ----
create or replace function public.sm_keyword_search(q text, result_limit int default 20, result_offset int default 0, kinds text[] default null)
returns table (kind text, id uuid, heading_id uuid, book_id uuid, book_slug text, book_title text, book_author text, image_url text,
               page_number text, title text, snippet text, color text, rank real, total_count bigint)
language sql stable set search_path = public as $$
  with words as (select w from regexp_split_to_table(lower(btrim(coalesce(q, ''))), '\s+') w where w <> ''),
  hits as (
    select 'heading'::text as kind, h.id, h.id as heading_id, b.id as book_id, b.slug as book_slug, b.title as book_title, b.author as book_author,
           b.cover_image_url as image_url, h.page_number::text as page_number, coalesce(nullif(h.title_text, ''), '') as title,
           left(coalesce(h.search_text, ''), 220) as snippet, null::text as color,
           (case when lower(coalesce(h.title_text, '')) like '%' || lower(btrim(q)) || '%' then 2 else 1 end)::real as rank
      from headings h join books b on b.id = h.book_id
     where (kinds is null or 'heading' = any(kinds))
       and not exists (select 1 from words where lower(coalesce(h.search_text, '') || ' ' || coalesce(h.title_text, '')) not like '%' || w || '%')
    union all
    select 'book', b.id, null, b.id, b.slug, b.title, b.author, b.cover_image_url, null, b.title,
           left(coalesce(public.sm_doc_text(b.description), ''), 220), null, 3::real
      from books b
     where (kinds is null or 'book' = any(kinds))
       and not exists (select 1 from words where lower(b.title || ' ' || coalesce(b.author, '') || ' ' || coalesce(public.sm_doc_text(b.description), '')) not like '%' || w || '%')
    union all
    select 'collection', c.id, null, null, null, null, null, c.banner_image_url, null, c.name,
           left(coalesce(c.description, ''), 220), c.color, 2.5::real
      from categories c
     where (kinds is null or 'collection' = any(kinds)) and c.visibility
       and not exists (select 1 from words where lower(c.name || ' ' || coalesce(c.description, '')) not like '%' || w || '%')
  )
  select hits.*, count(*) over () as total_count from hits
   where exists (select 1 from words)
   order by rank desc, title
   limit greatest(1, least(coalesce(result_limit, 20), 100)) offset greatest(0, coalesce(result_offset, 0))
$$;
