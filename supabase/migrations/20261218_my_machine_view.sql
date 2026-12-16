create table public.iniflex_person_links (
 profile_id uuid not null references public.profiles(id), code text not null, erp_name text not null,
 created_by uuid not null references public.profiles(id), created_at timestamptz not null default now(),
 ended_by uuid references public.profiles(id), ended_at timestamptz,
 primary key(profile_id,created_at)
);
create unique index one_person_account on public.iniflex_person_links(profile_id) where ended_at is null;
create unique index one_person_code on public.iniflex_person_links(code) where ended_at is null;
alter table public.iniflex_person_links enable row level security;
revoke all on public.iniflex_person_links from public, anon, authenticated;

create function public.my_machine_view(action text, account uuid default null, employee text default null, until_day date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); permission text; outcome jsonb; link public.iniflex_person_links%rowtype; label text;
begin
 select role into permission from public.profiles where id=who and is_active;
 if permission='admin' and action in ('list','attach','detach') then
   if action='attach' then
     if not exists(select 1 from public.profiles where id=account and role='operator' and is_active) then raise exception 'Conta indisponível'; end if;
     select min(payload->>'nome_operador') into label from public.iniflex_raw_records
     where empresa=1 and command='EXP_AP_PRODUCAO_V1' and payload->>'operador'=employee and employee ~ '^[0-9]+$'
     having count(distinct payload->>'nome_operador')=1;
     if nullif(trim(label),'') is null then raise exception 'Confira o código no Iniflex'; end if;
     insert into public.iniflex_person_links(profile_id,code,erp_name,created_by) values(account,employee,label,who);
   elsif action='detach' then
     update public.iniflex_person_links set ended_at=now(), ended_by=who where profile_id=account and code=employee and ended_at is null;
     if not found then raise exception 'Vínculo alterado'; end if;
   end if;
   return jsonb_build_object('accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'login',p.username,'code',l.code,'erp',l.erp_name) order by p.full_name),'[]')
     from public.profiles p left join public.iniflex_person_links l on l.profile_id=p.id and l.ended_at is null where (p.role='operator' and p.is_active) or l.code is not null),
     'people',(select coalesce(jsonb_agg(x order by x.name),'[]') from (select payload->>'operador' code,min(payload->>'nome_operador') name from public.iniflex_raw_records where empresa=1 and command='EXP_AP_PRODUCAO_V1' and payload->>'operador' ~ '^[0-9]+$' group by 1 having count(distinct payload->>'nome_operador')=1) x));
 end if;
 if permission is distinct from 'operator' or action is distinct from 'mine' or account is not null or employee is not null then raise exception 'Acesso restrito' using errcode='42501'; end if;
 select * into link from public.iniflex_person_links where profile_id=who and ended_at is null;
 if not found then return '{"linked":false}'::jsonb; end if;
 if until_day is null or until_day >= ((now() at time zone 'America/Sao_Paulo')-interval '6 hours')::date then raise exception 'Selecione dia encerrado'; end if;
 with mine as materialized (
 select e.id,e.resource_id,e.order_id,e.production_date,e.started_at,e.ended_at,e.net_weight_kg,e.source
 from public.production_events e join public.iniflex_raw_records r
 on r.empresa=1 and r.command='EXP_AP_PRODUCAO_V1' and r.record_key=split_part(e.source_ref,'|',3)
 and split_part(e.source_ref,'|',2)='1'
 where e.source='iniflex_api' and r.payload->>'operador'=link.code and r.payload->>'nome_operador'=link.erp_name
 and e.production_date between until_day-13 and until_day
 ), ord as (select id,order_number from public.production_orders where id in(select order_id from mine)),
 plans as (select o.* from public.production_order_operations o where o.source='iniflex_api' and o.resource_id in(select resource_id from mine))
 select jsonb_build_object('linked',true,
 'events',coalesce((select jsonb_agg(m) from mine m),'[]'),
 'resources',coalesce((select jsonb_agg(jsonb_build_object('id',id,'code',code)) from public.resources where id in(select resource_id from mine)),'[]'),
 'orders',coalesce((select jsonb_agg(a) from ord a),'[]'),
 'orderOperations',coalesce((select jsonb_agg(x) from (select resource_id,resource_code,order_number,planned_weight_kg,planned_minutes,scheduled_start,scheduled_end,setup_minutes,source from plans where order_number in(select order_number from ord)) x),'[]'),
 'medians',coalesce((select jsonb_object_agg(resource_id,v) from (select resource_id,percentile_cont(0.5) within group(order by planned_weight_kg::float8/planned_minutes*60) v from plans where planned_minutes>0 and planned_weight_kg>0 group by resource_id) b),'{}')
 ) into outcome;
 return outcome;
end $$;
revoke all on function public.my_machine_view(text,uuid,text,date) from public,anon;
grant execute on function public.my_machine_view(text,uuid,text,date) to authenticated;
