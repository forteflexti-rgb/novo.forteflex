-- Return only evidence flags keyed by portal IDs. Raw ERP payloads remain private.
create function public.evidence_101(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare machine text;
begin
  if auth.uid() is null or p_start is null or p_end is null or p_end<p_start or p_end-p_start>366 then
    raise exception 'Período ou sessão inválidos' using errcode='22023';
  end if;
  select r.id into strict machine from public.resources r
    where r.active and trim(r.code)='101';
  if not exists (select from public.profiles p join public.resources r on r.id=machine
    where p.id=auth.uid() and p.is_active and p.password_required_at is null
    and (public.has_industrial_access() or public.can_read_sector(r.sector_id))) then
    raise exception 'Acesso restrito' using errcode='42501';
  end if;
  return (
    with events as materialized (
      select e.id,e.order_id,e.production_date,e.started_at,e.ended_at,
        nullif(trim(e.operator_name),'') person,
        case when trim(x.payload->>'nome_operador')=trim(e.operator_name)
          and nullif(trim(x.payload->>'operador'),'')<>'0'
          then x.empresa::text||'/'||trim(x.payload->>'operador') end badge
      from public.production_events e
      left join public.iniflex_raw_records x on x.command='EXP_AP_PRODUCAO_V1'
        and x.empresa::text=split_part(e.source_ref,'|',2) and x.record_key=split_part(e.source_ref,'|',3)
      where e.resource_id=machine and e.source='iniflex_api' and e.production_date between p_start and p_end
    ), people as (
      select person, count(distinct badge)=1 and count(badge)=count(*) ok from events group by person
    ), losses as (
      select l.id,l.order_id,l.production_date,l.weight_kg,nullif(trim(l.machine_operator_name),'') person,
        public.iniflex_ts(x.payload->>'data_hora') stamp
      from public.loss_events l
      left join public.iniflex_raw_records x on x.command='EXP_AP_PERDA_V1'
        and x.empresa::text=split_part(l.source_ref,'|',2) and x.record_key=split_part(l.source_ref,'|',3)
      where l.resource_id=machine and l.source='iniflex_api' and l.production_date between p_start and p_end
    ), checks as (
      select l.id,case
        when l.weight_kg is null or l.weight_kg<0 then 'weight'
        when l.person is null then 'missing'
        when l.order_id is null then 'order'
        when l.stamp is null then 'time'
        when count(e.id)=1 and bool_and(e.person is not distinct from l.person) then 'matched'
        when count(e.id)>1 then 'multiple'
        when count(e.id)=1 then 'person'
        else 'interval' end state
      from losses l left join events e on e.order_id=l.order_id and e.production_date=l.production_date
        and l.stamp>=e.started_at and l.stamp<e.ended_at and e.ended_at-e.started_at<=interval '24 hours'
      group by l.id,l.weight_kg,l.person,l.order_id,l.stamp
    )
    select jsonb_build_object(
      'events',coalesce((select jsonb_object_agg(e.id,coalesce(p.ok,false)) from events e left join people p using(person)),'{}'),
      'losses',coalesce((select jsonb_object_agg(id,state) from checks),'{}')
    )
  );
end $$;
revoke all on function public.evidence_101(date,date) from public,anon;
grant execute on function public.evidence_101(date,date) to authenticated;
