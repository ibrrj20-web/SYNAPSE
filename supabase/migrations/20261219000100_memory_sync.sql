-- عصب 8.4. One versioned, complete knowledge snapshot per consenting account.
-- All existing tables, policies and Auth settings remain unchanged.
begin;
set local search_path = '';
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $guard$
begin
  if current_user <> 'postgres' or
     not exists(select from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
     or exists(select from pg_roles api cross join pg_roles inherited
       where api.rolname in ('authenticated','anon')
         and pg_has_role(api.oid,inherited.oid,'MEMBER')
         and (inherited.rolsuper or inherited.rolbypassrls or inherited.rolcreaterole
           or inherited.rolname in ('pg_read_all_data','pg_write_all_data','service_role')))
     or
     obj_description('synapse'::regnamespace,'pg_namespace') is distinct from 'SYNAPSE 20261218000100'
     or exists(select from synapse.memories)
     or exists(select from pg_proc where pronamespace='public'::regnamespace and proname='asb_sync')
     or pg_has_role('anon','authenticated','MEMBER') then
    raise exception 'Review foundation version, existing memories, API names and roles before proceeding';
  end if;
end $guard$;

create role asb_sync_writer nologin noinherit nobypassrls;
grant asb_sync_writer to postgres;
create schema asb_private;
revoke all on schema asb_private from public,anon,authenticated,service_role;
grant usage on schema asb_private to authenticated,asb_sync_writer;
grant usage on schema synapse to asb_sync_writer;
grant execute on function synapse.has_text(jsonb,text) to asb_sync_writer;

-- Read only the verified claims installed by PostgREST. No grants on managed Auth objects.
create function asb_private.caller() returns uuid
language sql stable security invoker set search_path='' as $caller$
  select case when claims->>'role'='authenticated' and claims->'is_anonymous'='false'::jsonb
    then (claims->>'sub')::uuid end
  from (select nullif(current_setting('request.jwt.claims',true),'')::jsonb as claims) token
$caller$;
revoke all on function asb_private.caller() from public,anon,authenticated,service_role;
grant execute on function asb_private.caller() to asb_sync_writer;

create table asb_private.snapshots (
  owner_id uuid primary key references auth.users(id) on delete restrict,
  revision uuid not null default gen_random_uuid(),
  payload jsonb not null,
  changed_at timestamptz not null default clock_timestamp()
);
alter table asb_private.snapshots enable row level security;
alter table asb_private.snapshots force row level security;
revoke all on asb_private.snapshots from public,anon,authenticated,service_role;
grant select,insert,update on asb_private.snapshots to asb_sync_writer;
create policy own_snapshot on asb_private.snapshots for all to asb_sync_writer
  using (owner_id=(select asb_private.caller()))
  with check (owner_id=(select asb_private.caller()));

-- Closed wire format. Order lives in arrays. All references must resolve in this snapshot.
create function asb_private.validate_snapshot(doc jsonb) returns void
language plpgsql security invoker set search_path='' as $validate$
declare
  a jsonb;
  k text;
  parents jsonb;
begin
  if (jsonb_typeof(doc)='object' and doc->'version'='1'::jsonb and
      doc-array['version','neurons','synapses','entries','activities']='{}' and
      jsonb_typeof(doc->'neurons')='array' and jsonb_typeof(doc->'synapses')='array' and
      jsonb_typeof(doc->'entries')='array' and jsonb_typeof(doc->'activities')='array') is not true then
    raise exception 'Invalid snapshot format' using errcode='23514';
  end if;
  foreach k in array array['neurons','synapses','entries','activities'] loop
    if exists (select from jsonb_array_elements(doc->k) v where jsonb_typeof(v)<>'object'
       or jsonb_typeof(v->'id') is distinct from 'string' or v->>'id'='')
       or exists (select from jsonb_array_elements(doc->k) v group by v->>'id' having count(*)>1) then
      raise exception 'Invalid or duplicate ID' using errcode='23514';
    end if;
  end loop;
  select coalesce(jsonb_object_agg(v->>'id',v->'parentId'),'{}') into parents
    from jsonb_array_elements(doc->'neurons') v;
  for a in select value from jsonb_array_elements(doc->'neurons') loop
    if (a-array['id','position','name','type','parentId','collapsed','author','learningState','purpose']='{}'
      and jsonb_typeof(a->'name')='string' and jsonb_typeof(a->'collapsed')='boolean'
      and jsonb_typeof(a->'position')='object' and (a->'position')-array['x','y']='{}'
      and jsonb_typeof(a#>'{position,x}')='number' and jsonb_typeof(a#>'{position,y}')='number'
      and ((a->>'type'='root' and a->'parentId'='null'::jsonb)
        or (a->>'type' in ('book','level','subdiscipline','free') and jsonb_typeof(a->'parentId')='string'
        and parents ? (a->>'parentId')))
      and ((not (a ? 'author') and a->>'type'<>'book') or jsonb_typeof(a->'author')='string')
      and (not (a ? 'learningState') or a->>'learningState' in ('unspecified','learning','planned','completed','deferred'))
      and (not (a ? 'purpose') or jsonb_typeof(a->'purpose')='string')) is not true then
      raise exception 'Invalid neuron' using errcode='23514';
    end if;
    perform (a#>>'{position,x}')::float8,(a#>>'{position,y}')::float8;
  end loop;
  -- Traverse from roots once. A cyclic component cannot be reached from a root.
  if (with recursive tree(id) as (
    select key from jsonb_each(parents) where value='null'::jsonb
    union all select p.key from jsonb_each_text(parents) p join tree on p.value=tree.id
  ) select count(*) from tree) <> jsonb_array_length(doc->'neurons') then
    raise exception 'Circular hierarchy' using errcode='23514';
  end if;
  if exists(select from jsonb_array_elements(doc->'synapses') s
      group by least(s->>'source',s->>'target'), greatest(s->>'source',s->>'target') having count(*)>1) then
    raise exception 'Duplicate synapse' using errcode='23514';
  end if;
  for a in select value from jsonb_array_elements(doc->'synapses') loop
    if (a-array['id','source','target','explanation']='{}'
      and jsonb_typeof(a->'source')='string' and jsonb_typeof(a->'target')='string'
      and parents ? (a->>'source') and parents ? (a->>'target') and a->>'source'<>a->>'target'
      and (not (a ? 'explanation') or jsonb_typeof(a->'explanation')='string')) is not true then
      raise exception 'Invalid synapse' using errcode='23514';
    end if;
  end loop;
  for a in select value from jsonb_array_elements(doc->'entries') loop
    if (a-array['id','nodeId','section','title','source','pages','createdAt','updatedAt','body','draft']='{}'
      and parents ? (a->>'nodeId') and a->>'section' in ('ideas','quotations','explanations','summaries')
      and a->'draft'=to_jsonb(not synapse.has_text(a->'body','document'))) is not true then
      raise exception 'Invalid entry' using errcode='23514';
    end if;
    foreach k in array array['nodeId','title','source','pages','createdAt','updatedAt'] loop
      if jsonb_typeof(a->k) is distinct from 'string' then raise exception 'Invalid entry field' using errcode='23514'; end if;
    end loop;
    if not isfinite((a->>'createdAt')::timestamptz) or not isfinite((a->>'updatedAt')::timestamptz) then
      raise exception 'Invalid entry time' using errcode='23514';
    end if;
  end loop;
  for a in select value from jsonb_array_elements(doc->'activities') loop
    if (a-array['id','day','title','description','start','end','nodeId']='{}'
      and jsonb_typeof(a->'day')='number' and a->>'day' ~ '^[0-6]$'
      and jsonb_typeof(a->'title')='string' and btrim(a->>'title')<>''
      and (not (a ? 'nodeId') or (jsonb_typeof(a->'nodeId')='string' and parents ? (a->>'nodeId')))
      and (not (a ? 'description') or jsonb_typeof(a->'description')='string')
      and (not (a ?& array['start','end']) or a->>'start'<a->>'end')) is not true then
      raise exception 'Invalid activity' using errcode='23514';
    end if;
    foreach k in array array['start','end'] loop
      if a ? k and (jsonb_typeof(a->k) <> 'string' or a->>k !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
        raise exception 'Invalid activity time' using errcode='23514';
      end if;
    end loop;
  end loop;
end $validate$;
revoke all on function asb_private.validate_snapshot(jsonb) from public,anon,authenticated,service_role;
grant execute on function asb_private.validate_snapshot(jsonb) to asb_sync_writer;

-- Only the non-login writer can touch the table. The public wrapper runs as caller.
grant create on schema asb_private to asb_sync_writer;
create function asb_private.exchange(expected_owner uuid, expected_revision uuid, proposed jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $exchange$
declare
  caller uuid := asb_private.caller();
  row_data asb_private.snapshots%rowtype;
begin
  if caller is null or expected_owner is distinct from caller then
    raise insufficient_privilege;
  end if;
  if proposed is null then
    select * into row_data from asb_private.snapshots where owner_id=caller;
  else
    perform asb_private.validate_snapshot(proposed);
    if expected_revision is null then
      insert into asb_private.snapshots(owner_id,payload) values(caller,proposed)
        on conflict(owner_id) do nothing returning * into row_data;
    else
      update asb_private.snapshots set revision=gen_random_uuid(),payload=proposed,changed_at=clock_timestamp()
        where owner_id=caller and revision=expected_revision returning * into row_data;
    end if;
    if not found then raise exception 'Cloud revision changed' using errcode='40001'; end if;
  end if;
  return jsonb_build_object('owner',caller,'revision',row_data.revision,'payload',row_data.payload,'changedAt',row_data.changed_at);
end $exchange$;
alter function asb_private.exchange(uuid,uuid,jsonb) owner to asb_sync_writer;
revoke create on schema asb_private from asb_sync_writer;
revoke all on function asb_private.exchange(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function asb_private.exchange(uuid,uuid,jsonb) to authenticated;

create function public.asb_sync(expected_owner uuid, expected_revision uuid, proposed jsonb)
returns jsonb language sql volatile security invoker set search_path=''
as 'select asb_private.exchange(expected_owner,expected_revision,proposed)';
revoke all on function public.asb_sync(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.asb_sync(uuid,uuid,jsonb) to authenticated;
do $check$
begin
  if exists(select from pg_roles r where rolname in ('anon','authenticated','service_role')
    and (pg_has_role(r.oid,'asb_sync_writer','MEMBER')
      or has_table_privilege(r.oid,'asb_private.snapshots','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      or (rolname<>'authenticated' and has_function_privilege(r.oid,'public.asb_sync(uuid,uuid,jsonb)','EXECUTE'))))
    then raise exception 'Unsafe sync grants'; end if;
end $check$;
notify pgrst,'reload schema';
commit;
