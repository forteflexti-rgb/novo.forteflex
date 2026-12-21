-- Independent monthly scenarios. No updates to ERP, goals or official indices.
create table public.industrial_limit_log (
 revision bigint generated always as identity primary key,
 machine text not null, period date not null, kind text not null, subject text not null,
 amount numeric not null, cost numeric, enabled boolean not null,
 note text not null, author_id uuid not null, author_name text not null,
 created_at timestamptz not null default now()
);
create index industrial_limit_month on public.industrial_limit_log(machine,period,revision desc);
alter table public.industrial_limit_log enable row level security;
revoke all on public.industrial_limit_log from public,anon,authenticated;

create function public.production_scenario(p_machine text,p_month date,p_edit jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor text;
 finish date:=(p_month+interval '1 month')::date;
 k text:=p_edit->>'kind';
 s text:=trim(p_edit->>'subject');
 v numeric:=(p_edit->>'amount')::numeric;
 c numeric:=(p_edit->>'cost')::numeric;
 memo text:=trim(p_edit->>'note');
 prev bigint;
 events jsonb;
 shifts jsonb;
begin
  select p.full_name into actor from public.profiles p where p.id=auth.uid()
    and p.is_active and p.role='admin' and p.password_required_at is null
    and (coalesce(p.permissions->>'custom_menu','false')<>'true' or p.permissions->>'screen_admin-catalog'='true');
  if actor is null then raise exception 'Acesso restrito' using errcode='42501'; end if;
  if not exists(select from public.resources where id=p_machine and active) then raise exception 'Máquina inválida'; end if;
 if p_month is null or extract(day from p_month)<>1 or extract(year from p_month) not between 2000 and 2100 then raise exception 'Mês inválido'; end if;
 select coalesce(jsonb_agg(distinct code),'[]') into shifts from public.operator_shift_schedules
 where resource_id=p_machine and valid_from<finish and (valid_to is null or valid_to>=p_month-1);

 select coalesce(jsonb_agg(t),'[]') into events from (
 select e.product_id product,e.order_id op,e.production_date as day,e.net_weight_kg kg,
 case when nullif(trim(e.operator_name),'')=trim(x.payload->>'nome_operador')
 and nullif(trim(x.payload->>'operador'),'')<>'0'
 then x.empresa::text||'/'||trim(x.payload->>'operador') end badge,
 e.operator_name person,
 (select case when count(*)=1 then min(a.code) end
 from public.operator_shift_schedules a cross join lateral
 (values ((e.started_at at time zone 'America/Sao_Paulo')::date),
 ((e.started_at at time zone 'America/Sao_Paulo')::date-1)) as d(day)
 where a.resource_id=p_machine and d.day>=a.valid_from and (a.valid_to is null or d.day<=a.valid_to)
 and e.ended_at>e.started_at
 and e.started_at >= ((d.day+a.start_time) at time zone 'America/Sao_Paulo')
 and e.ended_at <= ((d.day+(a.end_time<=a.start_time)::int+a.end_time) at time zone 'America/Sao_Paulo')) shift
 from public.production_events e
 left join public.iniflex_raw_records x on x.command='EXP_AP_PRODUCAO_V1'
 and x.empresa::text=split_part(e.source_ref,'|',2) and x.record_key=split_part(e.source_ref,'|',3)
 where e.resource_id=p_machine and e.source='iniflex_api' and e.production_date>=p_month and e.production_date<finish
 ) t;

 if p_edit is not null then
 perform pg_advisory_xact_lock(hashtextextended(p_machine,0));
 select coalesce(max(revision),0) into prev from public.industrial_limit_log
 where machine=p_machine and period=p_month and kind=k and subject=s;
 if prev is distinct from (p_edit->>'revision')::bigint then raise exception 'Versão alterada. Recarregue os dados.'; end if;
 if not coalesce(
 (k in ('machine','hour') and s='') or
 (k='product' and exists(select from public.products where id=s and active)) or
 (k='shift' and shifts ? s) or
 (k='badge' and exists(select from jsonb_array_elements(events) r where r->>'badge'=s)),false)
 or v is null or v not between 0 and 999999999 or (k='product' and v>100)
 or (k<>'product' and v=0) or (c is not null and (k<>'product' or c<=0 or c>999999999))
 or memo is null or length(memo) not between 5 and 500 or (p_edit->>'enabled') is null
 then raise exception 'Confira o parâmetro, valor e justificativa'; end if;
 insert into public.industrial_limit_log(machine,period,kind,subject,amount,cost,enabled,note,author_id,author_name)
 values(p_machine,p_month,k,s,v,c,(p_edit->>'enabled')::boolean,memo,auth.uid(),actor);
 end if;

 return jsonb_build_object('events',events,'shifts',shifts,
 'losses',(select coalesce(jsonb_agg(jsonb_build_object('product',product_id,'op',order_id,'day',production_date,'kg',weight_kg)),'[]')
 from public.loss_events where resource_id=p_machine and source='iniflex_api' and production_date>=p_month and production_date<finish),
 'history',(select coalesce(jsonb_agg(to_jsonb(h)-'author_id' order by revision desc),'[]')
 from public.industrial_limit_log h where machine=p_machine and period=p_month),
 'rules',public.stop_policies(p_machine),
 'stops',public.stop_policies(p_machine,'preview',jsonb_build_object('start',p_month,'end',finish-1)));
end $$;
revoke all on function public.production_scenario(text,date,jsonb) from public,anon,authenticated;
grant execute on function public.production_scenario(text,date,jsonb) to authenticated;
