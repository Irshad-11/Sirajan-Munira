-- Row count of every table that matters, as  schema.table <TAB> rows  (used by backup.sh and verify-local.sh)
select t.table_schema || '.' || t.table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', t.table_schema, t.table_name), false, true, '')))[1]::text::bigint
from information_schema.tables t
where t.table_type = 'BASE TABLE'
  and (t.table_schema = 'public'
       or (t.table_schema, t.table_name) in (('auth', 'users'), ('auth', 'identities'), ('storage', 'buckets'), ('storage', 'objects')))
order by 1;
