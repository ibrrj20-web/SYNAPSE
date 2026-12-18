-- ISOLATED DISPOSABLE TEST DATABASE ONLY. Requires two existing synthetic Auth users.
-- Replace only the next two UUID settings with their IDs. Run entire file together.
begin;
set local synapse_test.alice = '11111111-1111-4111-8111-111111111111';
set local synapse_test.bob = '22222222-2222-4222-8222-222222222222';
set local search_path = '';
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $tests$
declare
  a uuid := current_setting('synapse_test.alice')::uuid;
  b uuid := current_setting('synapse_test.bob')::uuid;
  m uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  other uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  device uuid := gen_random_uuid();
  op uuid := gen_random_uuid();
  change jsonb := '[{"entity":"neurons","id":"root","version":1,"deleted":false}]';
  u uuid;
begin
  if current_user<>'postgres' or a=b or (select count(*) from auth.users where id in (a,b))<>2
     or exists(select from synapse.memories) then
    raise exception 'Requires postgres, an empty test schema and two different synthetic users';
  end if;
  foreach u in array array[a,b] loop
    -- Identical IDs for both owners deliberately exercise composite keys.
    insert into synapse.memories(owner_id,memory_id,revision) values(u,m,1);
    insert into synapse.neurons(owner_id,memory_id,id,parent_id,kind,name,author,x,y,collapsed,order_index,learning_state,purpose)
      values (u,m,'root',null,'root','لغة',null,1.25,-2,true,0,'learning','اقرأ Read'),
             (u,m,'child','root','level','A',null,2,3,false,1,null,null),
             (u,m,'book','child','book','Text','كاتب',4,5,false,2,'planned',null);
    insert into synapse.synapses(owner_id,memory_id,id,source_id,target_id,explanation,order_index)
      values (u,m,'ab','root','child','سبب',0),(u,m,'bc','child','book',null,1),(u,m,'ca','book','root','cycle',2);
    insert into synapse.notebook_entries(owner_id,memory_id,id,node_id,section,title,source,pages,body,draft,created_at,updated_at,order_index)
      values (u,m,'draft','book','ideas','','','','{"type":"doc","content":[{"type":"paragraph"}]}',true,now(),now(),1),
      (u,m,'note','root','quotations','','Source','2–4',
       '{"type":"doc","content":[{"type":"bullet","content":[{"type":"item","content":[{"type":"paragraph","content":[{"type":"text","text":"عربي English","marks":[{"type":"strong"},{"type":"italic"}]}]}]}]}]}',
       false,now(),now(),0),
      (u,m,'شرح-1','child','explanations','شرح','','',
       '{"type":"doc","content":[{"type":"heading","content":[{"type":"text","text":"عنوان"}]}]}',
       false,'2026-12-01T10:00:00Z','2026-12-02T10:00:00Z',3),
      (u,m,'summary','child','summaries','Summary','','',
       '{"type":"doc","content":[{"type":"numbered","content":[{"type":"item","content":[{"type":"paragraph","content":[{"type":"text","text":"One"}]}]}]}]}',
       false,now(),now(),2);
    insert into synapse.device_cursors(owner_id,memory_id,device_id) values(u,m,device);
    insert into synapse.change_batches(owner_id,memory_id,revision,device_id,operation_id,request_digest,changes)
      values(u,m,1,device,op,repeat('a',64),change);
  end loop;

  insert into synapse.memories(owner_id,memory_id) values(a,other);
  insert into synapse.neurons(owner_id,memory_id,id,kind,name,x,y,collapsed,order_index)
    values(a,other,'foreign','root','Other',0,0,false,0),(b,m,'bob-only','root','Other',0,0,false,3);

  begin
    update synapse.neurons set parent_id='book',kind='free' where owner_id=a and id='root';
    raise exception 'Cycle accepted';
  exception when check_violation then null; end;
  begin
    insert into synapse.neurons(owner_id,memory_id,id,parent_id,kind,name,x,y,collapsed,order_index)
      values(a,m,'x','y','free','X',0,0,false,3),(a,m,'y','x','free','Y',0,0,false,4);
    raise exception 'Multi-row cycle accepted';
  exception when check_violation then null; end;
  begin
    update synapse.neurons set parent_id='foreign' where owner_id=a and id='book';
    raise exception 'Cross-memory parent accepted';
  exception when foreign_key_violation then null; end;
  begin
    update synapse.synapses set source_id='bob-only' where owner_id=a and id='ab';
    raise exception 'Cross-owner endpoint accepted';
  exception when foreign_key_violation then null; end;
  begin
    update synapse.notebook_entries set node_id='foreign' where owner_id=a and id='note';
    raise exception 'Cross-memory entry accepted';
  exception when foreign_key_violation then null; end;
  begin
    update synapse.synapses set source_id=target_id where owner_id=a and id='ab';
    raise exception 'Self link accepted';
  exception when check_violation then null; end;
  begin
    insert into synapse.synapses(owner_id,memory_id,id,source_id,target_id,order_index)
      values(a,m,'reverse','child','root',3);
    raise exception 'Reverse duplicate accepted';
  exception when unique_violation then null; end;
  begin
    update synapse.notebook_entries set draft=false where owner_id=a and id='draft';
    raise exception 'Draft mismatch accepted';
  exception when check_violation then null; end;
  begin
    update synapse.notebook_entries set body='{"type":"doc","content":[{"type":"script"}]}'
      where owner_id=a and id='draft';
    raise exception 'Illegal document accepted';
  exception when check_violation then null; end;
  begin
    update synapse.neurons set deleted_at=now() where owner_id=a and id='book';
    raise exception 'Deleted with live dependents';
  exception when check_violation then null; end;
  begin
    update synapse.memories set deleted_at=now() where owner_id=a and memory_id=m;
    raise exception 'Deleted live memory';
  exception when check_violation then null; end;
  begin
    update synapse.device_cursors set acknowledged_revision=2 where owner_id=a;
    raise exception 'Future cursor accepted';
  exception when check_violation then null; end;
  begin
    update synapse.memories set revision=2 where owner_id=a and memory_id=m;
    insert into synapse.change_batches(owner_id,memory_id,revision,device_id,operation_id,request_digest,changes)
      values(a,m,2,device,gen_random_uuid(),repeat('a',64),change || change);
    raise exception 'Duplicate change accepted';
  exception when check_violation then null; end;
  begin
    update synapse.neurons set memory_id=other where owner_id=a and id='child';
    raise exception 'Moved neuron across memories';
  exception when check_violation then null; end;
  begin
    update synapse.notebook_entries set owner_id=b where owner_id=a and id='note';
    raise exception 'Reassigned entry owner';
  exception when check_violation then null; end;
  begin
    update synapse.change_batches set changes=change where owner_id=a;
    raise exception 'Batch modified';
  exception when check_violation then null; end;
  begin
    update synapse.memories set revision=2 where owner_id=a and memory_id=m;
    insert into synapse.change_batches(owner_id,memory_id,revision,device_id,operation_id,request_digest,changes)
      values(a,m,2,device,gen_random_uuid(),repeat('a',64),jsonb_set(change,'{0,id}','"bob-only"'));
    raise exception 'Cross-owner batch metadata accepted';
  exception when check_violation then null; end;
  begin
    update synapse.memories set revision=2 where owner_id=a and memory_id=m;
    insert into synapse.change_batches(owner_id,memory_id,revision,device_id,operation_id,request_digest,changes)
      values(a,m,2,device,op,repeat('a',64),change);
    raise exception 'Operation replay accepted';
  exception when unique_violation then null; end;

  update synapse.neurons set name='Updated',row_version=999 where owner_id=a and id='child';
  if (select row_version from synapse.neurons where owner_id=a and id='child') is distinct from 2 then
    raise exception 'Version override'; end if;
  begin
    update synapse.neurons set x='NaN'::float8 where owner_id=a and id='root';
    raise exception 'Invalid coordinate accepted';
  exception when check_violation then null; end;
  begin
    update synapse.neurons set learning_state='unknown' where owner_id=a and id='root';
    raise exception 'Invalid learning state accepted';
  exception when check_violation then null; end;
  begin
    update synapse.notebook_entries set body='{"type":"doc","content":[{"type":"heading","content":[{"type":"text","text":"x","marks":[{"type":"link"}]}]}]}'
      where owner_id=a and id='note';
    raise exception 'Unknown mark accepted';
  exception when check_violation then null; end;
  begin
    update synapse.synapses set deleted_at=now() where owner_id=a and id in ('bc','ca');
    update synapse.notebook_entries set deleted_at=now() where owner_id=a and id='draft';
    update synapse.neurons set deleted_at=now() where owner_id=a and id='book';
    if (select count(*) from synapse.neurons where owner_id=a and memory_id=m and deleted_at is null)<>2
       or exists(select from synapse.neurons where owner_id=b and deleted_at is not null) then
      raise exception 'Wrong soft-delete scope';
    end if;
    -- Undo this successful subtest so both readers still see their original notebooks.
    raise exception using errcode='ZX001',message='Undo isolated deletion';
  exception when sqlstate 'ZX001' then null; end;
  update synapse.neurons set deleted_at=now() where owner_id=a and id='foreign';
  begin
    update synapse.neurons set deleted_at=null where owner_id=a and id='foreign';
    raise exception 'Resurrection allowed';
  exception when check_violation then null; end;
  begin
    insert into synapse.neurons(owner_id,memory_id,id,parent_id,kind,name,x,y,collapsed,order_index)
      values(a,other,'new','foreign','free','Invalid',0,0,false,1);
    raise exception 'Live child of deleted parent';
  exception when foreign_key_violation then null; end;
  update synapse.memories set deleted_at=now() where owner_id=a and memory_id=other;
end $tests$;

-- Mock JWTs only within this disposable transaction. Never generate real tokens.
set local role anon;
do $anon$
begin
  begin
    perform 1 from synapse.memories;
    raise exception 'anon read allowed';
  exception when insufficient_privilege then null; end;
end $anon$;
reset role;
set local role authenticated;
do $rls$
declare
  a text := current_setting('synapse_test.alice');
  b text := current_setting('synapse_test.bob');
  u text;
  t text;
  n integer;
  expected integer;
begin
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{}',true);
  if exists(select from synapse.memories) then raise exception 'Missing identity visible'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'is_anonymous',true)::text,true);
  if exists(select from synapse.memories) then raise exception 'Anonymous Auth session visible'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  if exists(select from synapse.memories) then raise exception 'Missing anonymous flag accepted'; end if;
  foreach u in array array[a,b] loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','is_anonymous',false)::text,true);
    if auth.uid() is distinct from u::uuid then raise exception 'Invalid test identity'; end if;
    foreach t in array array['memories','neurons','synapses','notebook_entries','device_cursors','change_batches'] loop
      expected := case when t='neurons' and u=b then 4 when t in ('neurons','synapses') then 3
                       when t='notebook_entries' then 4 else 1 end;
      execute format('select count(*) from synapse.%I',t) into n;
      if n<>expected then raise exception 'Unexpected visible count for %',t; end if;
      execute format('select count(*) from synapse.%I where owner_id<>$1',t) into n using u::uuid;
      if n<>0 then raise exception 'Cross-owner read on %',t; end if;
      begin
        execute format('update synapse.%I set owner_id=$1',t) using b::uuid;
        raise exception 'Direct update allowed on %',t;
      exception when insufficient_privilege then null; end;
      begin
        execute format('delete from synapse.%I',t);
        raise exception 'Direct delete allowed on %',t;
      exception when insufficient_privilege then null; end;
      begin
        execute format('insert into synapse.%I(owner_id) values ($1)',t) using a::uuid;
        raise exception 'Direct insert allowed on %',t;
      exception when insufficient_privilege then null; end;
    end loop;
    if (select array_agg(id order by order_index) from synapse.notebook_entries)
       is distinct from array['note','draft','summary','شرح-1'] then raise exception 'Wrong entry ordering'; end if;
    if (select body#>>'{content,0,content,0,content,0,content,0,text}' from synapse.notebook_entries where id='note')
       is distinct from 'عربي English' then raise exception 'Mixed text lost'; end if;
    begin
      if not exists (select from synapse.neurons where id='root' and parent_id is null and name='لغة'
           and x=1.25 and y=-2 and collapsed and learning_state='learning' and purpose='اقرأ Read')
         or not exists (select from synapse.neurons where id='child' and parent_id='root')
         or not exists (select from synapse.neurons where id='book' and parent_id='child' and author='كاتب')
         or not exists (select from synapse.synapses where id='ab' and source_id='root'
           and target_id='child' and explanation='سبب')
         or not exists (select from synapse.notebook_entries where id='draft' and node_id='book' and draft
           and body='{"type":"doc","content":[{"type":"paragraph"}]}')
         or not exists (select from synapse.notebook_entries where id='شرح-1' and title='شرح'
           and section='explanations' and created_at='2026-12-01T10:00:00Z' and updated_at='2026-12-02T10:00:00Z'
           and body#>>'{content,0,content,0,text}'='عنوان')
         or not exists (select from synapse.notebook_entries where id='summary' and section='summaries'
           and body#>>'{content,0,type}'='numbered')
         or not exists (select from synapse.notebook_entries where id='note' and node_id='root' and not draft
           and section='quotations' and source='Source' and pages='2–4'
           and body#>'{content,0,content,0,content,0,content,0,marks}'='[{"type":"strong"},{"type":"italic"}]')
      then raise exception 'Record contents or relationships changed'; end if;
    end;
    begin
      perform synapse.has_text('{}','document');
      raise exception 'Helper execution allowed';
    exception when insufficient_privilege then null; end;
  end loop;
end $rls$;
reset role;
select 'PASS: all fixture and role assertions completed' as result;
rollback;
