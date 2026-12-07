-- Points every stored file link at another Storage server (e.g. the local one after a restore).
-- psql "$DB_URL" -v old='https://<ref>.supabase.co/storage/v1/object/public' -v new='http://127.0.0.1:54321/storage/v1/object/public' -f rewrite-storage-urls.sql
select set_config('sm.old', :'old', false), set_config('sm.new', :'new', false);
set session_replication_role = replica;  -- no triggers (keeps updated_at etc. as they were)
do $$
declare r record; o text := current_setting('sm.old'); n text := current_setting('sm.new'); k bigint; total bigint := 0;
begin
  if o = n or o = '' then raise notice 'nothing to do'; return; end if;
  for r in select c.table_name, c.column_name, c.data_type from information_schema.columns c
            join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
           where c.table_schema = 'public' and c.data_type in ('text', 'character varying', 'jsonb', 'json') loop
    if r.data_type in ('jsonb', 'json') then
      execute format('update public.%I set %I = replace(%I::text, $1, $2)::%s where %I::text like ''%%'' || $1 || ''%%''', r.table_name, r.column_name, r.column_name, r.data_type, r.column_name) using o, n;
    else
      execute format('update public.%I set %I = replace(%I, $1, $2) where %I like ''%%'' || $1 || ''%%''', r.table_name, r.column_name, r.column_name, r.column_name) using o, n;
    end if;
    get diagnostics k = row_count;
    if k > 0 then raise notice '%.%: % rows', r.table_name, r.column_name, k; total := total + k; end if;
  end loop;
  raise notice 'links rewritten in % rows', total;
end $$;
set session_replication_role = origin;
