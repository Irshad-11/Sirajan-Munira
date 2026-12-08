-- ============================================================================
-- Always applied: PostgREST's login may switch to the API roles, and the API roles may use the auth helpers.
-- New tables made later by you (the database owner here) get the same privileges as on Supabase.
-- ============================================================================
grant anon, authenticated, service_role to authenticator;
grant usage on schema public, extensions, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role(), auth.jwt(), auth.email() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant select on all tables in schema auth to service_role;
grant all on all tables in schema storage to service_role;
