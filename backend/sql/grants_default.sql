-- ============================================================================
-- Only when the database has no privileges yet (a fresh database, or a backup made with --no-privileges):
-- Supabase's defaults — the API roles may use every table in "public" and Row Level Security decides which
-- rows they see. manage.py then re-applies every GRANT/REVOKE of supabase/migrations so the site's own
-- limits win, and closes the semantic-search writer functions to visitors.
-- ============================================================================
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;
