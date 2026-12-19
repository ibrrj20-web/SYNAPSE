-- Read-only. Expect one row, every column true. Does not read personal records.
select
  c.relrowsecurity and c.relforcerowsecurity as forced_rls,
  exists(select from pg_policy where polrelid=c.oid and polname='own_snapshot'
    and polroles=array[w.oid] and polqual is not null and polwithcheck is not null) as owner_policy,
  not (w.rolcanlogin or w.rolsuper or w.rolbypassrls or w.rolinherit) as limited_writer,
  not exists(select from pg_roles r where rolname in ('anon','authenticated','service_role')
    and (pg_has_role(r.oid,w.oid,'MEMBER')
      or has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))) as table_private,
  not api.prosecdef and impl.prosecdef and impl.proowner=w.oid
    and api.proconfig is not null and impl.proconfig is not null as scoped_rpc,
  has_function_privilege('authenticated',api.oid,'EXECUTE')
    and has_function_privilege('authenticated',impl.oid,'EXECUTE')
    and not has_function_privilege('anon',api.oid,'EXECUTE')
    and not has_function_privilege('anon',impl.oid,'EXECUTE') as signed_in_only
from pg_class c, pg_roles w, pg_proc api, pg_proc impl
where c.oid='asb_private.snapshots'::regclass and w.rolname='asb_sync_writer'
  and api.oid='public.asb_sync(uuid,uuid,jsonb)'::regprocedure
  and impl.oid='asb_private.exchange(uuid,uuid,jsonb)'::regprocedure;
