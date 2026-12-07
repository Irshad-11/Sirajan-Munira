-- ============================================================================
-- v11.26.34 — login protection, backup helpers, richer analytics.
-- Run once in the Supabase SQL Editor (after the earlier migrations). Safe to re-run.
--
-- What it adds
--   1. analytics_events.meta (device type, referrer host, language, path) — optional, the app works without it.
--   2. Login protection
--        sm_admin_sessions   one row per admin login (device, IP, start, last seen, logout time + reason)
--        sm_login_attempts   every login attempt (failed and successful) with time, device and IP
--        sm_login_locks      lock state per device id and per IP
--      Rules: a login lasts at most 3 days; 3 failed tries are allowed from one device (or IP), then the
--      login is locked for 10 minutes, and every further failure doubles the lock (10, 20, 40, 80 … minutes,
--      capped at ~7 days). The counter starts again after a successful login or after 24 hours without a failure.
--      Remote logout: the admin can end any session; it stops working at once for every write and every
--      admin-only read (restrictive RLS policies call sm_session_ok()), and its refresh token is deleted.
--   3. sm_schema_info(): live schema overview for the Backend Backup page (tables, columns, row counts,
--      RLS, policies, functions, storage buckets).
--   4. Optional: sm_access_token_hook — enable it in Dashboard → Authentication → Hooks →
--      "Customize Access Token (JWT) Claims" to also refuse token refreshes of ended/expired sessions.
--
-- Emergency unlock (if you ever lock yourself out): run   delete from sm_login_locks;
-- Turn the session guard off again:                      see the block "SESSION GUARD" at the end.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Analytics: extra, non-personal context per event
-- ---------------------------------------------------------------------------
alter table analytics_events add column if not exists meta jsonb;
create index if not exists idx_analytics_created on analytics_events(created_at);

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists sm_admin_sessions (
  session_id    uuid primary key,                 -- = auth.sessions.id = JWT claim session_id
  user_id       uuid,
  email         text,
  device_id     text,                             -- random id kept in that browser's localStorage
  device        jsonb not null default '{}'::jsonb, -- browser, os, type, screen, timezone, language
  ip            text,
  user_agent    text,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '3 days'),
  logged_out_at timestamptz,
  logout_reason text                              -- self | remote | expired | revoked
);
create index if not exists sm_admin_sessions_created_idx on sm_admin_sessions(created_at desc);

create table if not exists sm_login_attempts (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  email      text,
  device_id  text,
  ip         text,
  user_agent text,
  device     jsonb not null default '{}'::jsonb,
  success    boolean not null default false
);
create index if not exists sm_login_attempts_at_idx on sm_login_attempts(at desc);
create index if not exists sm_login_attempts_dev_idx on sm_login_attempts(device_id);
create index if not exists sm_login_attempts_ip_idx on sm_login_attempts(ip);

create table if not exists sm_login_locks (
  key             text primary key,               -- 'd:<device id>' or 'ip:<address>'
  failures        int not null default 0,
  locked_until    timestamptz,
  last_failure_at timestamptz,
  lock_count      int not null default 0
);

alter table sm_admin_sessions enable row level security;
alter table sm_login_attempts enable row level security;
alter table sm_login_locks enable row level security;
-- Readable by the signed-in admin; written only through the functions below.
drop policy if exists "admin read sm_admin_sessions" on sm_admin_sessions;
create policy "admin read sm_admin_sessions" on sm_admin_sessions for select using (auth.role() = 'authenticated');
drop policy if exists "admin read sm_login_attempts" on sm_login_attempts;
create policy "admin read sm_login_attempts" on sm_login_attempts for select using (auth.role() = 'authenticated');
drop policy if exists "admin read sm_login_locks" on sm_login_locks;
create policy "admin read sm_login_locks" on sm_login_locks for select using (auth.role() = 'authenticated');
revoke all on sm_admin_sessions, sm_login_attempts, sm_login_locks from anon;

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
create or replace function sm_max_session() returns interval language sql immutable as $$ select interval '3 days' $$;
create or replace function sm_free_tries() returns int language sql immutable as $$ select 3 $$;
/** lock length after `failures` consecutive failures: 0, 0, then 10, 20, 40 … minutes (cap 2^10 × 10 min) */
create or replace function sm_lock_minutes(failures int) returns int language sql immutable as $$
  select case when failures < sm_free_tries() then 0 else (10 * power(2, least(10, failures - sm_free_tries())))::int end
$$;

/** Caller's IP as PostgREST sees it (Supabase passes the request headers). */
create or replace function sm_client_ip() returns text language plpgsql stable as $$
declare h json; v text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  if h is null then return null; end if;
  v := coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(h->>'x-real-ip', ''), nullif(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1), ''));
  return left(trim(v), 64);
end $$;

create or replace function sm_client_ua() returns text language plpgsql stable as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then return null; end;
  return left(h->>'user-agent', 400);
end $$;

create or replace function sm_clean_device(d jsonb) returns jsonb language sql immutable as $$
  select case when d is null or jsonb_typeof(d) <> 'object' or length(d::text) > 2000 then '{}'::jsonb else d end
$$;

/** The current JWT's session id (null for anon / service role / tokens without one). */
create or replace function sm_jwt_session() returns uuid language plpgsql stable as $$
begin
  return nullif(auth.jwt()->>'session_id', '')::uuid;
exception when others then return null;
end $$;

/** Is the caller's admin session still valid? (not signed out remotely, not older than 3 days, not deleted) */
create or replace function sm_session_ok() returns boolean
language plpgsql stable security definer set search_path = public, auth as $$
declare sid uuid; started timestamptz; r sm_admin_sessions%rowtype; in_auth boolean;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return true; end if;
  sid := sm_jwt_session();
  if sid is null then return true; end if;
  select * into r from sm_admin_sessions where session_id = sid;
  if found and r.logged_out_at is not null then return false; end if;
  begin
    select s.created_at into started from auth.sessions s where s.id = sid;
    in_auth := found;
  exception when others then in_auth := null;             -- no read access to auth.sessions: rely on our table
  end;
  if in_auth is false then return false; end if;           -- the auth session row is gone: signed out / revoked
  started := coalesce(started, r.created_at);
  if started is not null and started < now() - sm_max_session() then return false; end if;
  return true;
end $$;

/** Ends sessions older than 3 days (our log + the auth session, so the refresh token stops working). */
create or replace function sm_expire_sessions() returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int := 0;
begin
  update sm_admin_sessions set logged_out_at = now(), logout_reason = 'expired'
   where logged_out_at is null and created_at < now() - sm_max_session();
  get diagnostics n = row_count;
  begin
    delete from auth.sessions where created_at < now() - sm_max_session();
  exception when others then null;
  end;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Login flow (called by the login box)
-- ---------------------------------------------------------------------------
/** Before a login: may this device / IP try now? */
create or replace function sm_login_gate(p_device_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text := sm_client_ip(); v_until timestamptz; v_fails int;
begin
  perform sm_expire_sessions();
  select max(locked_until), coalesce(max(failures), 0) into v_until, v_fails
    from sm_login_locks
   where key in ('d:' || left(coalesce(p_device_id, ''), 80), 'ip:' || coalesce(v_ip, '-'))
     and (last_failure_at is null or last_failure_at > now() - interval '24 hours' or locked_until > now());
  return jsonb_build_object(
    'allowed', v_until is null or v_until <= now(),
    'locked_until', case when v_until > now() then v_until end,
    'wait_seconds', case when v_until > now() then ceil(extract(epoch from v_until - now()))::int else 0 end,
    'failures', v_fails,
    'remaining', greatest(0, sm_free_tries() - v_fails),
    'next_lock_minutes', sm_lock_minutes(v_fails + 1));
end $$;

/** After a failed login: log it, count it, lock when needed. Returns the same shape as sm_login_gate. */
create or replace function sm_login_failed(p_device_id text, p_email text default null, p_device jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text := sm_client_ip(); v_dev text := left(coalesce(p_device_id, ''), 80); k text; f int;
begin
  -- flood guard: at most 30 logged attempts per IP per minute (locks still count)
  if (select count(*) from sm_login_attempts a where a.ip is not distinct from v_ip and a.at > now() - interval '1 minute') < 30 then
    insert into sm_login_attempts(email, device_id, ip, user_agent, device, success)
    values (left(p_email, 200), v_dev, v_ip, sm_client_ua(), sm_clean_device(p_device), false);
  end if;
  foreach k in array array['d:' || v_dev, 'ip:' || coalesce(v_ip, '-')] loop
    insert into sm_login_locks as l(key, failures, last_failure_at) values (k, 1, now())
    on conflict (key) do update set
      failures = case when l.last_failure_at < now() - interval '24 hours' and (l.locked_until is null or l.locked_until < now()) then 1 else l.failures + 1 end,
      last_failure_at = now();
    select failures into f from sm_login_locks where key = k;
    if sm_lock_minutes(f) > 0 then
      update sm_login_locks set locked_until = now() + make_interval(mins => sm_lock_minutes(f)), lock_count = lock_count + 1 where key = k;
    end if;
  end loop;
  delete from sm_login_attempts where at < now() - interval '180 days';
  return sm_login_gate(p_device_id);
end $$;

/** After a successful login (called with the new session's token). */
create or replace function sm_login_succeeded(p_device_id text, p_device jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare sid uuid := sm_jwt_session(); v_ip text := sm_client_ip(); v_dev text := left(coalesce(p_device_id, ''), 80); started timestamptz;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then raise exception 'not signed in'; end if;
  insert into sm_login_attempts(email, device_id, ip, user_agent, device, success)
  values (left(auth.jwt()->>'email', 200), v_dev, v_ip, sm_client_ua(), sm_clean_device(p_device), true);
  delete from sm_login_locks where key in ('d:' || v_dev, 'ip:' || coalesce(v_ip, '-'));
  if sid is null then return jsonb_build_object('ok', true, 'session_id', null); end if;
  begin select created_at into started from auth.sessions where id = sid; exception when others then started := null; end;
  started := coalesce(started, now());
  insert into sm_admin_sessions(session_id, user_id, email, device_id, device, ip, user_agent, created_at, last_seen_at, expires_at)
  values (sid, auth.uid(), auth.jwt()->>'email', v_dev, sm_clean_device(p_device), v_ip, sm_client_ua(), started, now(), started + sm_max_session())
  on conflict (session_id) do update set device_id = excluded.device_id, device = excluded.device, ip = excluded.ip,
    user_agent = excluded.user_agent, last_seen_at = now();
  perform sm_expire_sessions();
  return jsonb_build_object('ok', true, 'session_id', sid, 'expires_at', started + sm_max_session());
end $$;

/** Every minute while the admin is on the site: still valid? (also registers sessions that started before this migration) */
create or replace function sm_session_heartbeat(p_device_id text default null, p_device jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare sid uuid := sm_jwt_session(); started timestamptz; r sm_admin_sessions%rowtype;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if sid is null then return jsonb_build_object('ok', true, 'session_id', null); end if;
  perform sm_expire_sessions();
  select * into r from sm_admin_sessions where session_id = sid;
  if not found then
    begin select created_at into started from auth.sessions where id = sid; exception when others then started := null; end;
    started := coalesce(started, now());
    insert into sm_admin_sessions(session_id, user_id, email, device_id, device, ip, user_agent, created_at, last_seen_at, expires_at)
    values (sid, auth.uid(), auth.jwt()->>'email', left(p_device_id, 80), sm_clean_device(p_device), sm_client_ip(), sm_client_ua(), started, now(), started + sm_max_session())
    on conflict (session_id) do nothing;
    select * into r from sm_admin_sessions where session_id = sid;
  end if;
  if r.logged_out_at is not null then return jsonb_build_object('ok', false, 'reason', coalesce(r.logout_reason, 'revoked')); end if;
  if not sm_session_ok() then
    update sm_admin_sessions set logged_out_at = now(),
      logout_reason = case when created_at < now() - sm_max_session() then 'expired' else 'revoked' end
     where session_id = sid and logged_out_at is null;
    select * into r from sm_admin_sessions where session_id = sid;
    return jsonb_build_object('ok', false, 'reason', coalesce(r.logout_reason, 'revoked'));
  end if;
  update sm_admin_sessions set last_seen_at = now(), ip = coalesce(sm_client_ip(), ip) where session_id = sid;
  return jsonb_build_object('ok', true, 'session_id', sid, 'expires_at', r.created_at + sm_max_session());
end $$;

/** The admin's own logout button (marks the log before the client signs out). */
create or replace function sm_session_logout() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update sm_admin_sessions set logged_out_at = now(), logout_reason = 'self' where session_id = sm_jwt_session() and logged_out_at is null;
  return true;
end $$;

create or replace function sm_require_admin() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' or not sm_session_ok() then raise exception 'admin only' using errcode = '42501'; end if;
end $$;

/** Security page data. */
create or replace function sm_security_overview() returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare cur uuid := sm_jwt_session(); live jsonb := '[]'::jsonb;
begin
  perform sm_require_admin();
  perform sm_expire_sessions();
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'created_at', created_at, 'updated_at', updated_at, 'refreshed_at', refreshed_at, 'user_agent', user_agent, 'ip', host(ip))), '[]'::jsonb)
      into live from auth.sessions;
  exception when others then live := '[]'::jsonb;
  end;
  return jsonb_build_object(
    'current_session_id', cur,
    'policy', jsonb_build_object('max_session_hours', extract(epoch from sm_max_session()) / 3600, 'free_tries', sm_free_tries(), 'first_lock_minutes', sm_lock_minutes(sm_free_tries())),
    'sessions', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'active', s.logged_out_at is null and s.created_at > now() - sm_max_session() and (jsonb_array_length(live) = 0 or exists (select 1 from jsonb_array_elements(live) x where (x->>'id')::uuid = s.session_id)),
        'refreshed_at', (select x->>'refreshed_at' from jsonb_array_elements(live) x where (x->>'id')::uuid = s.session_id limit 1))
        order by s.created_at desc) from sm_admin_sessions s), '[]'::jsonb),
    'unlogged_auth_sessions', coalesce((select jsonb_agg(x) from jsonb_array_elements(live) x where not exists (select 1 from sm_admin_sessions s where s.session_id = (x->>'id')::uuid)), '[]'::jsonb),
    'attempts', coalesce((select jsonb_agg(to_jsonb(a) order by a.at desc) from (select * from sm_login_attempts order by at desc limit 300) a), '[]'::jsonb),
    'locks', coalesce((select jsonb_agg(to_jsonb(l) order by l.last_failure_at desc nulls last) from sm_login_locks l), '[]'::jsonb),
    'totals', jsonb_build_object(
      'logins', (select count(*) from sm_login_attempts where success),
      'failed', (select count(*) from sm_login_attempts where not success),
      'failed_24h', (select count(*) from sm_login_attempts where not success and at > now() - interval '24 hours'),
      'active', (select count(*) from sm_admin_sessions where logged_out_at is null and created_at > now() - sm_max_session()),
      'sessions', (select count(*) from sm_admin_sessions)));
end $$;

/** Remote logout of one session (also works for the current one). */
create or replace function sm_revoke_session(p_session_id uuid) returns boolean
language plpgsql security definer set search_path = public, auth as $$
begin
  perform sm_require_admin();
  insert into sm_admin_sessions(session_id, created_at, logged_out_at, logout_reason) values (p_session_id, now(), now(), 'remote')
  on conflict (session_id) do update set logged_out_at = coalesce(sm_admin_sessions.logged_out_at, now()),
    logout_reason = coalesce(sm_admin_sessions.logout_reason, case when p_session_id = sm_jwt_session() then 'self' else 'remote' end);
  begin delete from auth.sessions where id = p_session_id; exception when others then null; end;
  return true;
end $$;

/** Log out everywhere except here. */
create or replace function sm_revoke_other_sessions() returns int
language plpgsql security definer set search_path = public, auth as $$
declare cur uuid := sm_jwt_session(); n int := 0;
begin
  perform sm_require_admin();
  update sm_admin_sessions set logged_out_at = now(), logout_reason = 'remote' where logged_out_at is null and session_id is distinct from cur;
  get diagnostics n = row_count;
  begin
    insert into sm_admin_sessions(session_id, created_at, logged_out_at, logout_reason)
      select id, created_at, now(), 'remote' from auth.sessions where id is distinct from cur on conflict (session_id) do nothing;
    delete from auth.sessions where id is distinct from cur;
  exception when others then null;
  end;
  return n;
end $$;

create or replace function sm_unlock_device(p_key text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform sm_require_admin();
  if p_key = '*' then delete from sm_login_locks; else delete from sm_login_locks where key = p_key; end if;
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Backup page: live schema overview (admin only)
-- ---------------------------------------------------------------------------
create or replace function sm_schema_info() returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; v_tables jsonb := '[]'::jsonb; n bigint; cols jsonb; buckets jsonb := '[]'::jsonb; fns jsonb; exts jsonb;
begin
  perform sm_require_admin();
  for t in select c.relname, c.relrowsecurity, c.oid from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname loop
    begin execute format('select count(*) from public.%I', t.relname) into n; exception when others then n := null; end;
    select coalesce(jsonb_agg(jsonb_build_object('name', column_name, 'type', data_type, 'nullable', is_nullable = 'YES', 'default', column_default) order by ordinal_position), '[]'::jsonb)
      into cols from information_schema.columns where table_schema = 'public' and table_name = t.relname;
    v_tables := v_tables || jsonb_build_object('table_name', t.relname, 'row_count', n, 'rls', t.relrowsecurity,
      'policies', (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = t.relname),
      'size_bytes', pg_total_relation_size(t.oid), 'columns', cols);
  end loop;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'public', b.public, 'objects', (select count(*) from storage.objects o where o.bucket_id = b.id),
      'bytes', (select coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.objects o where o.bucket_id = b.id))), '[]'::jsonb)
      into buckets from storage.buckets b;
  exception when others then buckets := '[]'::jsonb;
  end;
  select coalesce(jsonb_agg(distinct p.proname order by p.proname), '[]'::jsonb) into fns
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public';
  select coalesce(jsonb_agg(e.extname || ' ' || e.extversion order by e.extname), '[]'::jsonb) into exts from pg_extension e;
  return jsonb_build_object('generated_at', now(), 'database_bytes', pg_database_size(current_database()), 'postgres', current_setting('server_version'),
    'tables', v_tables, 'buckets', buckets, 'functions', fns, 'extensions', exts);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what
-- ---------------------------------------------------------------------------
revoke all on function sm_login_gate(text), sm_login_failed(text, text, jsonb), sm_login_succeeded(text, jsonb), sm_session_heartbeat(text, jsonb),
  sm_session_logout(), sm_security_overview(), sm_revoke_session(uuid), sm_revoke_other_sessions(), sm_unlock_device(text), sm_schema_info(),
  sm_expire_sessions(), sm_require_admin() from public;
grant execute on function sm_login_gate(text), sm_login_failed(text, text, jsonb) to anon, authenticated;
grant execute on function sm_login_succeeded(text, jsonb), sm_session_heartbeat(text, jsonb), sm_session_logout(), sm_security_overview(),
  sm_revoke_session(uuid), sm_revoke_other_sessions(), sm_unlock_device(text), sm_schema_info() to authenticated;
grant execute on function sm_session_ok(), sm_jwt_session(), sm_client_ip(), sm_client_ua() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. SESSION GUARD — an ended or 3-day-old session can no longer write anything or read admin-only tables,
--    even before its access token expires. (Restrictive policies are AND-ed with the existing ones.)
--    To switch it off:  do $$ declare t text; begin for t in select tablename from pg_policies where policyname like 'sm_guard_%' and schemaname='public' loop
--                          execute format('drop policy if exists sm_guard_ins on %I; drop policy if exists sm_guard_upd on %I; drop policy if exists sm_guard_del on %I; drop policy if exists sm_guard_sel on %I', t, t, t, t); end loop; end $$;
-- ---------------------------------------------------------------------------
do $$
declare t text;
  admin_only text[] := array['drafts', 'draft_folders', 'messages', 'analytics_events', 'qna_history', 'qna_planned', 'qna_notes', 'qna_ratings',
                             'sm_admin_sessions', 'sm_login_attempts', 'sm_login_locks', 'search_query_cache'];
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity loop
    execute format('drop policy if exists sm_guard_ins on public.%I', t);
    execute format('drop policy if exists sm_guard_upd on public.%I', t);
    execute format('drop policy if exists sm_guard_del on public.%I', t);
    execute format('drop policy if exists sm_guard_sel on public.%I', t);
    execute format('create policy sm_guard_ins on public.%I as restrictive for insert to authenticated with check ((select sm_session_ok()))', t);
    execute format('create policy sm_guard_upd on public.%I as restrictive for update to authenticated using ((select sm_session_ok())) with check ((select sm_session_ok()))', t);
    execute format('create policy sm_guard_del on public.%I as restrictive for delete to authenticated using ((select sm_session_ok()))', t);
    if t = any(admin_only) then
      execute format('create policy sm_guard_sel on public.%I as restrictive for select to authenticated using ((select sm_session_ok()))', t);
    end if;
  end loop;
  -- uploads (Storage) follow the same rule; skipped quietly where the project does not allow policies on storage.objects
  begin
    execute 'drop policy if exists sm_guard_storage_ins on storage.objects';
    execute 'drop policy if exists sm_guard_storage_upd on storage.objects';
    execute 'drop policy if exists sm_guard_storage_del on storage.objects';
    execute 'create policy sm_guard_storage_ins on storage.objects as restrictive for insert to authenticated with check ((select public.sm_session_ok()))';
    execute 'create policy sm_guard_storage_upd on storage.objects as restrictive for update to authenticated using ((select public.sm_session_ok()))';
    execute 'create policy sm_guard_storage_del on storage.objects as restrictive for delete to authenticated using ((select public.sm_session_ok()))';
  exception when others then raise notice 'storage guard skipped: %', sqlerrm;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 8. OPTIONAL access-token hook (Dashboard → Authentication → Hooks → Customize Access Token → public.sm_access_token_hook).
--    With it, an ended or 3-day-old session cannot even refresh its token.
-- ---------------------------------------------------------------------------
create or replace function sm_access_token_hook(event jsonb) returns jsonb
language plpgsql stable as $$
declare sid uuid; r record; started timestamptz;
begin
  begin sid := nullif(event->'claims'->>'session_id', '')::uuid; exception when others then sid := null; end;
  if sid is null then return event; end if;
  select logged_out_at into r from public.sm_admin_sessions where session_id = sid;
  if found and r.logged_out_at is not null then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'This login was ended. Please log in again.'));
  end if;
  begin select created_at into started from auth.sessions where id = sid; exception when others then started := null; end;
  if started is not null and started < now() - interval '3 days' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Login expired after 3 days. Please log in again.'));
  end if;
  return event;
end $$;
revoke all on function sm_access_token_hook(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant usage on schema public to supabase_auth_admin';
    execute 'grant execute on function public.sm_access_token_hook(jsonb) to supabase_auth_admin';
    execute 'grant select on public.sm_admin_sessions to supabase_auth_admin';
    execute 'drop policy if exists "auth hook reads sessions" on public.sm_admin_sessions';
    execute 'create policy "auth hook reads sessions" on public.sm_admin_sessions for select to supabase_auth_admin using (true)';
  end if;
end $$;
