-- Catalog guard: fails if any table in schema "agency" lacks RLS, is granted to anon/PUBLIC,
-- has a policy for a role other than authenticated, or has no policy without being on the deny-all list.
do $$
declare r record; n int; bad text := '';
begin
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'agency' and c.relkind = 'r';
  assert n = 32, 'expected 32 agency tables (update this test and docs/RLS_AUDIT.md when adding one), found '||n;
  for r in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'agency' and c.relkind = 'r' and not c.relrowsecurity loop
    bad := bad || ' no-RLS:' || r.relname; end loop;
  for r in select distinct table_name, grantee from information_schema.role_table_grants where table_schema = 'agency' and grantee in ('anon','PUBLIC') loop
    bad := bad || ' grant:' || r.grantee || '@' || r.table_name; end loop;
  for r in select c.relname, p.polname from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'agency' and not (p.polroles = array[(select oid from pg_roles where rolname = 'authenticated')]) loop
    bad := bad || ' role:' || r.relname || '.' || r.polname; end loop;
  for r in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'agency' and c.relkind = 'r'
           and not exists (select 1 from pg_policy p where p.polrelid = c.oid) and c.relname not in ('credentials','sessions') loop
    bad := bad || ' no-policy:' || r.relname; end loop;
  for r in select table_name from information_schema.role_table_grants where table_schema = 'agency' and grantee = 'authenticated' and table_name in ('credentials','sessions') loop
    bad := bad || ' secret-table-granted:' || r.table_name; end loop;
  for r in select distinct routine_name from information_schema.role_routine_grants where routine_schema = 'agency' and grantee in ('anon','PUBLIC') loop
    bad := bad || ' fn-public:' || r.routine_name; end loop;
  if has_function_privilege('authenticated', 'agency.create_login_user(text)', 'execute') then bad := bad || ' fn-authenticated:create_login_user'; end if;
  assert bad = '', 'catalog violations:' || bad;
  raise exception 'RLS_TEST_PASSED (rolled back)';
end $$;
