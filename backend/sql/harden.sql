-- Semantic-search index writers are called only by the embed-index function (service key). Close them to
-- visitors and logins when they exist (a backup without privileges would leave them open to everyone).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('sm_store_heading_chunks', 'sm_store_category_embedding', 'sm_mark_all_stale',
                                                         'sm_pending_headings', 'sm_pending_categories') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
