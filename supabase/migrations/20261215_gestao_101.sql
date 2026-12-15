-- Histórico administrativo imutável pela API.
create table public.management_101 (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 author uuid not null default auth.uid(),
 kind text not null check(kind in ('plano','avaliação','perda','gargalo')),
 person text not null,
 start_day date not null,
 end_day date not null check(end_day>=start_day),
 subject text not null check(length(trim(subject)) between 1 and 500),
 notes text not null check(length(trim(notes)) between 1 and 1500),
 owner_name text,
 due_day date,
 goal numeric,
 actual numeric,
 loss_id text,
 check (kind<>'plano' or (due_day is not null and goal>0 and goal is not null and nullif(trim(owner_name),'') is not null))
);
alter table public.management_101 enable row level security;
revoke all on public.management_101 from public,anon,authenticated;
grant select on public.management_101 to authenticated;
create policy management_101_read on public.management_101 for select to authenticated using(public.is_admin());
create index management_101_created on public.management_101(created_at desc);
create function public.manage_101(p_kind text,p_person text,p_start date,p_end date,p_subject text,p_notes text,
 p_owner text default null,p_due date default null,p_goal numeric default null,p_actual numeric default null,p_loss text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare machine text; entry uuid; loss_day date; weight numeric;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Acesso restrito' using errcode='42501'; end if;
 select id into strict machine from public.resources where active and trim(code)='101';
 if p_kind='perda' then
   select production_date,weight_kg into strict loss_day,weight from public.loss_events
    where id=p_loss and resource_id=machine and source='iniflex_api'
    and nullif(trim(machine_operator_name),'') is null and production_date between p_start and p_end for update;
   if weight is null or weight<=0 or weight is distinct from p_actual then raise exception 'Peso alterado'; end if;
 elsif p_loss is not null then raise exception 'Vínculo inválido';
 end if;
 if p_kind<>'gargalo' and (nullif(trim(p_person),'') is null or not exists(
   select 1 from public.production_events where resource_id=machine and source='iniflex_api'
   and production_date between coalesce(loss_day,p_start) and coalesce(loss_day,p_end)
   and trim(operator_name)=p_person group by trim(operator_name) having count(distinct operator_id)<=1
 )) then raise exception 'Operador indisponível ou ambíguo'; end if;
 if p_kind='perda' then
   update public.loss_events set machine_operator_name=p_person where id=p_loss;
 end if;
 insert into public.management_101(kind,person,start_day,end_day,subject,notes,owner_name,due_day,goal,actual,loss_id)
 values(p_kind,p_person,coalesce(loss_day,p_start),coalesce(loss_day,p_end),p_subject,p_notes,p_owner,p_due,p_goal,p_actual,p_loss)
 returning id into entry;
 return entry;
end $$;
revoke all on function public.manage_101(text,text,date,date,text,text,text,date,numeric,numeric,text) from public,anon;
grant execute on function public.manage_101(text,text,date,date,text,text,text,date,numeric,numeric,text) to authenticated;
