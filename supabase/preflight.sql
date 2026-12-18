-- Read-only. One row, no application records or user IDs.
with objects as (
  select to_regnamespace('synapse') as namespace_collision,
         to_regclass('auth.users') as users_table,
         to_regprocedure('auth.uid()') as uid_function,
         to_regprocedure('auth.jwt()') as jwt_function
), roles as (
  select count(*)=3 as required_roles_present,
         exists (
           select from pg_roles api cross join pg_roles inherited
           where api.rolname in ('authenticated','anon')
             and pg_has_role(api.oid,inherited.oid,'MEMBER')
             and (inherited.rolsuper or inherited.rolbypassrls or inherited.rolcreaterole
                  or inherited.rolname in ('pg_read_all_data','pg_write_all_data','service_role'))
         ) as unsafe_api_role,
         bool_or(rolname in ('anon','authenticated') and pg_has_role(oid,'postgres','MEMBER')) as api_inherits_admin,
         bool_or(rolname='anon' and pg_has_role(oid,to_regrole('authenticated'),'MEMBER')) as anon_inherits_authenticated
  from pg_roles where rolname in ('anon','authenticated','service_role')
)
select current_database() as database_name, current_user as executor,
       current_setting('server_version') as postgres_version,
       current_setting('server_encoding') as encoding,
       current_setting('transaction_read_only') as read_only_session,
       pg_is_in_recovery() as replica,
       (select rolsuper or rolbypassrls from pg_roles where rolname=current_user) as admin_bypass,
       has_database_privilege(current_database(),'CREATE') as can_create_schema,
       objects.*,roles.*,
       exists(select from pg_attribute a where a.attrelid=users_table and a.attname='id'
         and a.atttypid='uuid'::regtype and not a.attisdropped
         and has_column_privilege(a.attrelid,a.attnum,'REFERENCES')) as can_reference_user_id,
       has_function_privilege(to_regrole('authenticated')::oid,uid_function::oid,'EXECUTE') as uid_executable,
       has_function_privilege(to_regrole('authenticated')::oid,jwt_function::oid,'EXECUTE') as jwt_executable,
       has_schema_privilege(to_regrole('authenticated')::oid,to_regnamespace('auth')::oid,'USAGE') as auth_usage,
       (select array_agg(c.relname order by c.relname) from pg_class c
        where c.relnamespace='public'::regnamespace and c.relname in
        ('neurons','synapses','memories','notebook_entries','change_batches','device_cursors')) as public_names_to_review,
       (select jsonb_agg(jsonb_build_object('kind',defaclobjtype,'acl',defaclacl::text))
        from pg_default_acl where defaclrole=current_user::regrole and defaclnamespace=0) as global_default_grants
from objects cross join roles;
