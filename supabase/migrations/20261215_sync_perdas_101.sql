-- Correção para a versão instalada que registra REGISTROS_DIARIOS.
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='public.iniflex_refresh_records(text,text,date,date)'::regprocedure)
    is distinct from 'f98ce5823e2f40180ab500667a2cb75d' then
   raise exception 'Versão de sincronização diferente. Revisar antes de aplicar.';
 end if;
end $guard$;

create or replace function public.iniflex_match_losses_101(p_from date,p_to date)
returns integer language plpgsql security invoker set search_path=public as $body$
declare n integer;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>62 then
   raise exception 'Período inválido';
 end if;
 with candidates as (
 select l.id, min(trim(e.operator_name)) as op
 from public.loss_events l
 join public.resources m on m.id=l.resource_id and m.active and trim(m.code)='101'
 join public.iniflex_raw_records r on r.command='EXP_AP_PERDA_V1'
  and r.empresa::text=split_part(l.source_ref,'|',2) and r.record_key=split_part(l.source_ref,'|',3)
 join public.production_events e on e.resource_id=l.resource_id and e.source='iniflex_api'
  and public.iniflex_ts(r.payload->>'data_hora') between e.started_at and e.ended_at
 where l.source='iniflex_api' and nullif(trim(l.machine_operator_name),'') is null
  and l.production_date between p_from and p_to and l.order_id is not null
 group by l.id
 having count(distinct trim(e.operator_name))=1
  and bool_and(nullif(trim(e.operator_name),'') is not null)
  and bool_or(e.order_id=l.order_id and e.production_date=l.production_date
   and public.iniflex_ts(r.payload->>'data_hora')<e.ended_at
   and e.ended_at-e.started_at<=interval '24 hours')
)
 update public.loss_events l set machine_operator_name=c.op
 from candidates c where l.id=c.id and nullif(trim(l.machine_operator_name),'') is null;
 get diagnostics n=row_count;
 return n;
end $body$;
revoke all on function public.iniflex_match_losses_101(date,date) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.iniflex_refresh_records(p_agent_id text, p_secret text, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '60s'
AS $function$
declare
  v_owner uuid;
  v_res jsonb;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Período inválido para reconstruir registros (máx. 62 dias)';
  end if;
  select owner_profile_id into v_owner from integration_agents where id = p_agent_id;
  if v_owner is null then raise exception 'Agente sem perfil responsável (owner_profile_id)'; end if;

  v_res := iniflex_rebuild_records(p_from, p_to, v_owner);

  insert into sync_runs (
    source, endpoint, command, agent_id, period_start, period_end,
    status, inserted_count, removed_count, error_count, finished_at
  )
  values (
    'iniflex_api', 'integracao/iniflex/json', 'REGISTROS_DIARIOS', p_agent_id, p_from, p_to,
    'success',
    coalesce((v_res ->> 'criados')::int, 0),
    coalesce((v_res ->> 'removidos')::int, 0),
    0,
    now()
  );

  return v_res || jsonb_build_object('perdas_confirmadas_101',public.iniflex_match_losses_101(p_from,p_to));
end $function$;
