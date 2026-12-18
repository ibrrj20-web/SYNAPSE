-- SYNAPSE 8.2 / 20261218000100. Run as postgres on a reviewed, empty namespace.
-- Fail closed on collision. No remote API, grants for writers, seed data or Auth changes.
begin;
set local search_path = '';
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $guard$
begin
  if current_setting('server_version_num')::int < 150000
     or current_setting('server_encoding') <> 'UTF8'
     or current_user <> 'postgres'
     or not exists (select from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
     or exists (
       select from pg_roles api cross join pg_roles inherited
       where api.rolname in ('authenticated','anon')
         and pg_has_role(api.oid,inherited.oid,'MEMBER')
         and (inherited.rolsuper or inherited.rolbypassrls or inherited.rolcreaterole
              or inherited.rolname in ('pg_read_all_data','pg_write_all_data','service_role'))
     )
     or not has_schema_privilege('authenticated','auth','USAGE')
     or not has_function_privilege('authenticated','auth.uid()','EXECUTE')
     or not has_function_privilege('authenticated','auth.jwt()','EXECUTE')
     or pg_has_role('anon','authenticated','MEMBER')
     or pg_has_role('authenticated','postgres','MEMBER')
     or pg_has_role('anon','postgres','MEMBER') then
    raise exception 'Unsupported environment or unsafe roles. Review preflight.';
  end if;
end $guard$;

create schema synapse;
comment on schema synapse is 'SYNAPSE 20261218000100';
revoke all on schema synapse from public, anon, authenticated, service_role;

create table synapse.memories (
  owner_id uuid not null references auth.users(id) on delete restrict,
  memory_id uuid not null default gen_random_uuid(),
  schema_version integer not null default 1 check (schema_version = 1),
  revision bigint not null default 0 check (revision >= 0),
  graph_epoch bigint not null default 0 check (graph_epoch >= 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key(owner_id,memory_id)
);

create table synapse.neurons (
  owner_id uuid not null,
  memory_id uuid not null,
  id text collate "C" not null check (id <> ''),
  parent_id text collate "C",
  kind text not null check (kind in ('root','book','level','subdiscipline','free')),
  name text not null,
  author text,
  x double precision not null check (x > '-Infinity'::float8 and x < 'Infinity'::float8),
  y double precision not null check (y > '-Infinity'::float8 and y < 'Infinity'::float8),
  collapsed boolean not null,
  learning_state text check (learning_state in ('unspecified','learning','planned','completed','deferred')),
  purpose text,
  order_index bigint not null check (order_index >= 0),
  row_version bigint not null default 1 check (row_version > 0),
  changed_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key(owner_id,memory_id,id),
  foreign key(owner_id,memory_id) references synapse.memories on delete restrict,
  foreign key(owner_id,memory_id,parent_id) references synapse.neurons on delete restrict,
  check ((kind='root') = (parent_id is null)),
  check (parent_id <> id),
  check (kind <> 'book' or author is not null)
);
create index neuron_children on synapse.neurons(owner_id,memory_id,parent_id);
create unique index neuron_order on synapse.neurons(owner_id,memory_id,order_index) where deleted_at is null;

create table synapse.synapses (
  owner_id uuid not null,
  memory_id uuid not null,
  id text collate "C" not null check (id <> ''),
  source_id text collate "C" not null,
  target_id text collate "C" not null,
  explanation text,
  order_index bigint not null check (order_index >= 0),
  row_version bigint not null default 1 check (row_version > 0),
  changed_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key(owner_id,memory_id,id),
  foreign key(owner_id,memory_id) references synapse.memories on delete restrict,
  foreign key(owner_id,memory_id,source_id) references synapse.neurons on delete restrict,
  foreign key(owner_id,memory_id,target_id) references synapse.neurons on delete restrict,
  check (source_id <> target_id)
);
create unique index synapse_pair on synapse.synapses(owner_id,memory_id,
  least(source_id,target_id), greatest(source_id,target_id)) where deleted_at is null;
create unique index synapse_order on synapse.synapses(owner_id,memory_id,order_index) where deleted_at is null;
create index by_source on synapse.synapses(owner_id,memory_id,source_id);
create index by_target on synapse.synapses(owner_id,memory_id,target_id);

-- Returns whether the subtree has non-whitespace text. Invalid documents raise 23514.
create function synapse.has_text(part jsonb, parent_kind text)
returns boolean language plpgsql immutable strict security invoker set search_path = ''
as $body$
declare
  kind text := part->>'type';
  children jsonb := coalesce(part->'content','[]');
  marks jsonb := coalesce(part->'marks','[]');
  child jsonb;
  found_text boolean := false;
begin
  if jsonb_typeof(part) <> 'object' or kind is null or not (
    (parent_kind='document' and kind='doc') or
    (parent_kind in ('doc','item') and kind in ('heading','paragraph','bullet','numbered')) or
    (parent_kind in ('bullet','numbered') and kind='item') or
    (parent_kind in ('paragraph','heading') and kind='text')
  ) then raise exception 'Unexpected notebook node' using errcode='23514'; end if;
  if kind='text' then
    if part - array['type','text','marks'] <> '{}' or jsonb_typeof(part->'text') is distinct from 'string'
       or part->>'text'='' or marks not in (
         '[]'::jsonb,'[{"type":"strong"}]','[{"type":"italic"}]','[{"type":"strong"},{"type":"italic"}]'
       ) then raise exception 'Unexpected notebook text or mark' using errcode='23514'; end if;
    -- ECMAScript trim whitespace, including NBSP and BOM.
    return btrim(part->>'text', U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> '';
  end if;
  if part - array['type','content'] <> '{}' or jsonb_typeof(children)<>'array'
     or (kind not in ('paragraph','heading') and children='[]') then
    raise exception 'Unexpected notebook structure' using errcode='23514';
  end if;
  for child in select value from jsonb_array_elements(children) loop
    if synapse.has_text(child,kind) then found_text := true; end if;
  end loop;
  return found_text;
end $body$;

create table synapse.notebook_entries (
  owner_id uuid not null,
  memory_id uuid not null,
  id text collate "C" not null check (id <> ''),
  node_id text collate "C" not null,
  section text not null check (section in ('quotations','explanations','summaries','ideas')),
  title text not null,
  source text not null,
  pages text not null,
  body jsonb not null,
  draft boolean not null check (draft = (not synapse.has_text(body,'document'))),
  created_at timestamptz not null check (isfinite(created_at)),
  updated_at timestamptz not null check (isfinite(updated_at)),
  order_index bigint not null check (order_index >= 0),
  row_version bigint not null default 1 check (row_version > 0),
  changed_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key(owner_id,memory_id,id),
  foreign key(owner_id,memory_id) references synapse.memories on delete restrict,
  foreign key(owner_id,memory_id,node_id) references synapse.neurons on delete restrict
);
create unique index entry_order on synapse.notebook_entries(owner_id,memory_id,order_index) where deleted_at is null;
create index entry_section on synapse.notebook_entries(owner_id,memory_id,node_id,section,order_index);

create table synapse.device_cursors (
  owner_id uuid not null,
  memory_id uuid not null,
  device_id uuid not null,
  acknowledged_revision bigint not null default 0 check (acknowledged_revision >= 0),
  last_seen_at timestamptz not null default now(),
  retired_at timestamptz,
  primary key(owner_id,memory_id,device_id),
  foreign key(owner_id,memory_id) references synapse.memories on delete restrict
);
create index device_ack on synapse.device_cursors(owner_id,memory_id,acknowledged_revision) where retired_at is null;

create table synapse.change_batches (
  owner_id uuid not null,
  memory_id uuid not null,
  revision bigint not null check (revision > 0),
  operation_id uuid not null,
  device_id uuid not null,
  committed_at timestamptz not null default now(),
  request_digest text not null check (request_digest ~ '^[0-9a-f]{64}$'),
  changes jsonb not null check (jsonb_typeof(changes)='array' and changes <> '[]'),
  primary key(owner_id,memory_id,revision),
  unique(owner_id,memory_id,operation_id),
  foreign key(owner_id,memory_id) references synapse.memories on delete restrict,
  foreign key(owner_id,memory_id,device_id) references synapse.device_cursors on delete restrict
);
create index device_batches on synapse.change_batches(owner_id,memory_id,device_id,revision);

-- Trusted administrative writes only. Touch a common row before graph changes so
-- conflicting transactions serialize or abort, even under snapshot isolation.
create function synapse.version_content() returns trigger
language plpgsql security invoker set search_path = '' as $fn$
begin
  if tg_op='UPDATE' then
    if (new.owner_id,new.memory_id,new.id) is distinct from (old.owner_id,old.memory_id,old.id)
       or old.deleted_at is not null then
      raise exception 'Immutable identity or tombstone' using errcode='23514';
    end if;
    new.row_version := old.row_version + 1;
  else
    new.row_version := 1;
  end if;
  new.changed_at := clock_timestamp();
  update synapse.memories set graph_epoch=graph_epoch+1
    where owner_id=new.owner_id and memory_id=new.memory_id and deleted_at is null;
  if not found then raise exception 'Missing active memory' using errcode='23503'; end if;
  return new;
end $fn$;

-- AFTER triggers see every row of a multi-row statement. UNION terminates on a loop.
create function synapse.check_graph() returns trigger
language plpgsql security invoker set search_path = '' as $fn$
declare
  targets text[];
  endpoint text;
begin
  if tg_table_name='neurons' then
    if new.parent_id is not null and exists (
      with recursive ancestors(id) as (
        select new.parent_id collate "C"
        union
        select n.parent_id from synapse.neurons n join ancestors a on n.id=a.id
        where n.owner_id=new.owner_id and n.memory_id=new.memory_id and n.parent_id is not null
      ) select from ancestors where id=new.id
    ) then raise exception 'Circular hierarchy' using errcode='23514'; end if;
    if new.deleted_at is not null and (
      exists (select from synapse.neurons where owner_id=new.owner_id and memory_id=new.memory_id
              and parent_id=new.id and deleted_at is null)
      or exists (select from synapse.synapses where owner_id=new.owner_id and memory_id=new.memory_id
              and new.id in (source_id,target_id) and deleted_at is null)
      or exists (select from synapse.notebook_entries where owner_id=new.owner_id and memory_id=new.memory_id
              and node_id=new.id and deleted_at is null)
    ) then raise exception 'Live dependents remain' using errcode='23514'; end if;
    targets := array[new.parent_id];
  elsif tg_table_name='synapses' then
    targets := array[new.source_id,new.target_id];
  else
    targets := array[new.node_id];
  end if;
  if new.deleted_at is null then
    foreach endpoint in array targets loop
      if endpoint is not null and not exists (
        select from synapse.neurons where owner_id=new.owner_id and memory_id=new.memory_id
        and id=endpoint and deleted_at is null
      ) then raise exception 'Missing live neuron in memory' using errcode='23503'; end if;
    end loop;
  end if;
  return null;
end $fn$;

create function synapse.guard_memory() returns trigger
language plpgsql security invoker set search_path = '' as $fn$
begin
  if (old.owner_id,old.memory_id) is distinct from (new.owner_id,new.memory_id)
     or old.deleted_at is not null or new.revision < old.revision or new.graph_epoch < old.graph_epoch then
    raise exception 'Invalid memory update' using errcode='23514';
  end if;
  if new.deleted_at is not null and exists (
    select from synapse.neurons where owner_id=old.owner_id and memory_id=old.memory_id and deleted_at is null
  ) then raise exception 'Live neurons remain' using errcode='23514'; end if;
  return new;
end $fn$;
create trigger memory_guard before update on synapse.memories for each row execute function synapse.guard_memory();

-- Inert protocol records. No synchronization job or write RPC is installed.
create function synapse.guard_metadata() returns trigger
language plpgsql security invoker set search_path = '' as $fn$
declare
  head bigint;
  item jsonb;
begin
  if tg_op='UPDATE' then
    if tg_table_name='change_batches' or
       (old.owner_id,old.memory_id,old.device_id) is distinct from (new.owner_id,new.memory_id,new.device_id)
    then raise exception 'Immutable metadata identity or batch' using errcode='23514'; end if;
    if old.retired_at is not null or new.acknowledged_revision < old.acknowledged_revision then
      raise exception 'Invalid cursor' using errcode='23514';
    end if;
  end if;
  -- Serialize metadata with content and force stale snapshot writers to retry.
  -- A cursor UPDATE already holds its row. Do not take a conflicting device
  -- lock in the batch path while holding the memory row.
  update synapse.memories set graph_epoch=graph_epoch+1
    where owner_id=new.owner_id and memory_id=new.memory_id and deleted_at is null
    returning revision into head;
  if not found then raise exception 'Missing active memory' using errcode='23503'; end if;
  if tg_table_name='device_cursors' then
    if new.acknowledged_revision > head then raise exception 'Future cursor' using errcode='23514'; end if;
  else
    if new.revision <> head or not exists (
      select from synapse.device_cursors where owner_id=new.owner_id and memory_id=new.memory_id
        and device_id=new.device_id and retired_at is null
    ) then raise exception 'Invalid revision or device' using errcode='23514'; end if;
    if exists (
      select from jsonb_array_elements(new.changes)
      group by value->'entity',value->'id' having count(*)>1
    ) then raise exception 'Duplicate change reference' using errcode='23514'; end if;
    for item in select value from jsonb_array_elements(new.changes) loop
      if jsonb_typeof(item) <> 'object' or not (item ?& array['entity','id','version','deleted'])
         or item - array['entity','id','version','deleted'] <> '{}'
         or jsonb_typeof(item->'entity') <> 'string'
         or jsonb_typeof(item->'id') <> 'string' or jsonb_typeof(item->'deleted') <> 'boolean'
         or jsonb_typeof(item->'version') <> 'number' or not exists (
           select from (
             select 'neurons' as entity,id,row_version,deleted_at from synapse.neurons
               where owner_id=new.owner_id and memory_id=new.memory_id
             union all select 'synapses',id,row_version,deleted_at from synapse.synapses
               where owner_id=new.owner_id and memory_id=new.memory_id
             union all select 'notebook_entries',id,row_version,deleted_at from synapse.notebook_entries
               where owner_id=new.owner_id and memory_id=new.memory_id
           ) r where r.entity=item->>'entity' and r.id=item->>'id'
             and to_jsonb(r.row_version)=item->'version' and to_jsonb(r.deleted_at is not null)=item->'deleted'
         ) then raise exception 'Invalid change reference' using errcode='23514'; end if;
    end loop;
  end if;
  return new;
end $fn$;
create trigger cursor_guard before insert or update on synapse.device_cursors
  for each row execute function synapse.guard_metadata();
create trigger batch_guard before insert or update on synapse.change_batches
  for each row execute function synapse.guard_metadata();

do $triggers$
declare t text;
begin
  foreach t in array array['neurons','synapses','notebook_entries'] loop
    execute format('create trigger version_content before insert or update on synapse.%I
      for each row execute function synapse.version_content()',t);
    execute format('create trigger graph_check after insert or update on synapse.%I
      for each row execute function synapse.check_graph()',t);
  end loop;
end $triggers$;

revoke all on all tables in schema synapse from public, anon, authenticated, service_role;
revoke all on all functions in schema synapse from public, anon, authenticated, service_role;
grant usage on schema synapse to authenticated;
grant select on all tables in schema synapse to authenticated;

-- No ALL, INSERT, UPDATE or DELETE policies. Require an explicit non-anonymous JWT.
do $policies$
declare
  t text;
  live text;
begin
  foreach t in array array['memories','neurons','synapses','notebook_entries','change_batches','device_cursors'] loop
    execute format('alter table synapse.%I enable row level security', t);
    execute format('alter table synapse.%I force row level security', t);
    live := case when t='memories' then 'deleted_at is null'
      else format('exists (select from synapse.memories m where m.owner_id=%1$I.owner_id
        and m.memory_id=%1$I.memory_id)',t) end;
    if t in ('neurons','synapses','notebook_entries') then live := live || ' and deleted_at is null'; end if;
    execute format($policy$
      create policy owner_read on synapse.%I for select to authenticated using (
        owner_id=(select auth.uid()) and (select auth.jwt()->'is_anonymous') = 'false'::jsonb
        and %s
      )$policy$,t,live);
  end loop;
end $policies$;

-- Fail on unexpected grants inherited from target-specific default privileges.
do $acl$
begin
  if exists (
    select from pg_roles r cross join pg_class c
    where c.relnamespace='synapse'::regnamespace and c.relkind='r'
      and r.rolname in ('anon','authenticated','service_role')
      and (has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
           or has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES')
           or (r.rolname<>'authenticated' and has_any_column_privilege(r.oid,c.oid,'SELECT')))
  ) then raise exception 'Unsafe effective role privileges'; end if;
  if exists (
    select from (
      select relacl as acl from pg_class where relnamespace='synapse'::regnamespace and relkind='r'
      union all select proacl from pg_proc where pronamespace='synapse'::regnamespace
      union all select nspacl from pg_namespace where nspname='synapse'
    ) objects cross join lateral aclexplode(objects.acl) a
    where a.grantee <> current_user::regrole::oid
      and not (a.grantee='authenticated'::regrole::oid and a.privilege_type in ('SELECT','USAGE') and not a.is_grantable)
  ) then raise exception 'Unexpected default grants. Review target privileges.'; end if;
end $acl$;
commit;
