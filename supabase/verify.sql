-- Read-only. Expect six rows, all checks true. Review the policy expressions.
with expected(name,trigger_count,fk_count,index_count) as (values
 ('memories',1,1,1),('neurons',2,2,3),('synapses',2,3,5),
 ('notebook_entries',2,2,3),('change_batches',1,2,3),('device_cursors',1,1,2)
), functions as (
 select count(distinct p.proname)=5 and count(*)=5 and bool_and(
    p.proname in ('has_text','version_content','check_graph','guard_memory','guard_metadata')
    and p.proowner='postgres'::regrole and not p.prosecdef
    and p.proconfig is not distinct from array['search_path=""']
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE')
    and not has_function_privilege('service_role',p.oid,'EXECUTE')) as functions_locked
 from pg_proc p where p.pronamespace='synapse'::regnamespace
)
select e.name,
 obj_description('synapse'::regnamespace,'pg_namespace')='SYNAPSE 20261218000100' as version_ok,
 c.relowner='postgres'::regrole and c.relrowsecurity and c.relforcerowsecurity as forced_rls,
 not exists (select from pg_roles api cross join pg_roles inherited
   where api.rolname in ('authenticated','anon') and pg_has_role(api.oid,inherited.oid,'MEMBER')
   and (inherited.rolsuper or inherited.rolbypassrls or inherited.rolcreaterole or
     inherited.rolname in ('pg_read_all_data','pg_write_all_data','service_role','postgres')
     or (api.rolname='anon' and inherited.rolname='authenticated'))) as roles_safe,
 (select count(*)=1 and bool_and(polname='owner_read' and polcmd='r'
   and polroles=array['authenticated'::regrole::oid]) from pg_policy where polrelid=c.oid) as owner_select_only,
 (select count(*)=e.trigger_count from pg_trigger where tgrelid=c.oid and not tgisinternal
   and tgenabled in ('O','A')) as triggers_ok,
 not exists(select from pg_constraint where conrelid=c.oid and not convalidated) as constraints_valid,
 (select count(*)=e.fk_count and bool_and(confdeltype='r' and
    (e.name='memories' or (conkey[1:2]=array[1,2]::smallint[] and confkey[1:2]=array[1,2]::smallint[])))
    from pg_constraint where conrelid=c.oid and contype='f') as scoped_foreign_keys,
 (select count(*)=e.index_count and bool_and(indisvalid and indisready)
    from pg_index where indrelid=c.oid) as indexes_valid,
 has_table_privilege('authenticated',c.oid,'SELECT') and
 not has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE,REFERENCES') as read_only_owner,
 not exists (select from (values ('anon'),('service_role')) r(role_name)
    where has_table_privilege(role_name::name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(role_name::name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) as other_roles_blocked,
 has_schema_privilege('authenticated','synapse','USAGE') and
 not has_schema_privilege('authenticated','synapse','CREATE') and
 not has_schema_privilege('anon','synapse','USAGE,CREATE') and
 not has_schema_privilege('service_role','synapse','USAGE,CREATE') as schema_locked,
 functions_locked,
 (select string_agg(pg_get_expr(polqual,polrelid),' | ') from pg_policy where polrelid=c.oid) as review_using
from expected e cross join functions
left join pg_class c on c.relnamespace='synapse'::regnamespace and c.relname=e.name and c.relkind='r'
order by e.name;
