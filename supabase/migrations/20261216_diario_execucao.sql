-- Diário compartilhado. Nunca produz apontamentos de peso ou paradas oficiais.
create table public.mes_execution_log (
 id bigint generated always as identity primary key,
 actor uuid not null references public.profiles(id),
 operation_id text not null,
 resource_id text not null,
 machine text not null,
 order_number text not null,
 step_code text not null,
 action text not null check(action in ('start','pause','resume','finish')),
 reason text,
 occurred_at timestamptz not null default clock_timestamp()
);
create index mes_execution_by_actor on public.mes_execution_log(actor,operation_id,id desc);
alter table public.mes_execution_log enable row level security;
revoke all on public.mes_execution_log from public, anon, authenticated;
grant select on public.mes_execution_log to authenticated;
create policy mes_read on public.mes_execution_log for select to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active
 and (p.id=actor or p.role in ('admin','ti'))));

create function public.mes_log_transition(p_operation text,p_action text,p_last bigint,p_reason text default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare
 u uuid := auth.uid();
 prev public.mes_execution_log%rowtype;
 op public.production_order_operations%rowtype;
 who public.profiles%rowtype;
 result bigint;
begin
 select * into who from public.profiles where id=u and is_active;
 if not found or who.permissions->>'can_create_records' is distinct from 'true' then
   raise exception 'Perfil sem acesso a apontamentos';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
 select * into prev from public.mes_execution_log where actor=u and operation_id=p_operation order by id desc limit 1;
 if coalesce(prev.id,0) is distinct from p_last then raise exception 'Diário atualizado em outro dispositivo. Atualize a tela.'; end if;
 if p_action='start' and (prev.id is null or prev.action='finish') then
   select o.* into op from public.production_order_operations o join public.resources r on r.id=o.resource_id
    where o.id=p_operation and r.active and o.resource_code=r.code and o.source='iniflex_api'
      and o.status in ('F','P') and o.actual_end is null and o.step_code is not null
      and (who.sector_id is null or who.sector_id=r.sector_id or who.role in ('admin','ti')) for share of o,r;
   if not found then raise exception 'Operação indisponível para o perfil ou encerrada no Iniflex'; end if;
   prev.resource_id:=op.resource_id; prev.machine:=op.resource_code;
   prev.order_number:=op.order_number; prev.step_code:=op.step_code;
 elsif prev.id is null or not (
    (p_action='pause' and prev.action in ('start','resume')) or
    (p_action='resume' and prev.action='pause') or
    (p_action='finish' and prev.action in ('start','resume','pause'))
 ) then raise exception 'Sequência inválida. Atualize o diário.';
 end if;
 if p_action='pause' and nullif(trim(p_reason),'') is null then raise exception 'Informe o motivo da pausa'; end if;
 if length(p_reason)>240 then raise exception 'Use até 240 caracteres'; end if;
 insert into public.mes_execution_log(actor,operation_id,resource_id,machine,order_number,step_code,action,reason)
 values(u,p_operation,prev.resource_id,prev.machine,prev.order_number,prev.step_code,p_action,
 case when p_action='pause' then trim(p_reason) end) returning id into result;
 return result;
end $$;
revoke all on function public.mes_log_transition(text,text,bigint,text) from public, anon;
grant execute on function public.mes_log_transition(text,text,bigint,text) to authenticated;
create view public.mes_execution_latest with (security_invoker=true) as
 select distinct on (actor,operation_id) * from public.mes_execution_log
 order by actor,operation_id,id desc;
revoke all on public.mes_execution_latest from public, anon, authenticated;
grant select on public.mes_execution_latest to authenticated;
