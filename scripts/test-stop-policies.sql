-- Standalone fixture for an empty local PostgreSQL database only.
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table profiles(id uuid,full_name text,role text,is_active boolean,password_required_at timestamptz,permissions jsonb);
insert into profiles values(auth.uid(),'Teste','admin',true,null,'{}');
create table resources(id text,active boolean);
create table sectors(id text,name text,active boolean);
create table downtime_reasons(id text,active boolean);
create table downtime_records(resource_id text,reason_id text,status text,duration_minutes integer,source text,production_date date,started_at timestamptz default now(),ended_at timestamptz default now()+interval '20 minutes');
insert into resources values('101',true),('201',true);
insert into sectors values('A','Área',true);
insert into downtime_reasons values('R',true);
insert into downtime_records values('101','R','closed',20,'iniflex_api',current_date),
('101','R','closed',10,'manual',current_date),('201','R','closed',30,'iniflex_api',current_date);
\ir ../supabase/migrations/20270104_stop_policies.sql
set role authenticated;
do $test$
declare x jsonb; args jsonb:='{"reason":"R","machine_rule":"reduce","operator_rule":"excess","department":"A","setup_minutes":10,"revision":0,"note":"Teste"}';
begin
  begin perform * from stop_policy_log; raise exception 'direct access'; exception when insufficient_privilege then null; end;
  x:=stop_policies('101','draft',args);
  if x->0->>'state' is distinct from 'draft' then raise exception 'draft';end if;
  begin perform stop_policies('101','draft',args);raise exception 'stale';exception when serialization_failure then null;end;
  x:=stop_policies('101','approved',args||jsonb_build_object('revision',x->0->'revision','setup_minutes',99));
  if x->0->>'setup_minutes' is distinct from '10' then raise exception 'approval tampering';end if;
  x:=stop_policies('101','withdrawn',args||jsonb_build_object('revision',x->0->'revision'));
  if jsonb_array_length(x)<>3 or x->0->>'state'<>'withdrawn' then raise exception 'history';end if;
  if stop_policies('201')<>'[]' then raise exception 'scope';end if;
  x:=stop_policies('101','preview',jsonb_build_object('start',current_date,'end',current_date));
  if x is distinct from '[{"reason":"R","minutes":20,"occurrences":1}]'::jsonb then raise exception 'preview';end if;
  begin perform stop_policies('201','draft',args||'{"setup_minutes":-1}'::jsonb);raise exception 'negative';exception when check_violation then null;end;
end $test$;
reset role;
update profiles set role='operator';
set role authenticated;
do $$begin perform stop_policies('101');raise exception 'permissions';exception when insufficient_privilege then null;end$$;
