-- Read-only. Individual badges are available only to portal administrators.
create function public.pilot_status_101()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare machine text; admin boolean; roster jsonb; sync jsonb;
begin
  select r.id into strict machine from public.resources r where r.active and trim(r.code)='101';
  select p.role='admin' into admin from public.profiles p join public.resources r on r.id=machine
  where p.id=auth.uid() and p.is_active and p.password_required_at is null
    and (public.has_industrial_access() or public.can_read_sector(r.sector_id));
  if admin is null then raise exception 'Acesso restrito' using errcode='42501'; end if;

  if admin then
    with badges as (
      select trim(x.payload->>'operador') as code, max(e.production_date) as last_day,
        count(*) as records, count(distinct trim(x.payload->>'nome_operador')) as names
      from public.production_events e join public.iniflex_raw_records x
        on x.command='EXP_AP_PRODUCAO_V1' and x.empresa=1 and split_part(e.source_ref,'|',2)='1'
        and x.record_key=split_part(e.source_ref,'|',3)
      where e.source='iniflex_api' and e.resource_id=machine
      group by 1
    )
    select coalesce(jsonb_agg(b order by last_day desc,code),'[]') into roster from badges b;
  end if;

  select jsonb_build_object(
    'successes',count(*) filter(where status='success'),
    'empty',count(*) filter(where status='success' and fetched_count=0),
    'failures',count(*) filter(where status='failed'),
    'lastSuccess',max(finished_at) filter(where status='success'),
    'lastAttempt',max(started_at),
    'lastStatus',(array_agg(status order by started_at desc))[1]
  ) into sync from public.sync_runs where command='EXP_AP_PARADA_V1' and started_at>=now()-interval '7 days';

  return jsonb_build_object(
    'roster',roster,
    'sync',sync,
    'lastProduction',(select max(production_date) from public.production_events where resource_id=machine and source='iniflex_api'),
    'lastStop',(select max(production_date) from public.downtime_records where resource_id=machine and source='iniflex_api'),
    'lastManual',(select max(production_date) from public.downtime_records where resource_id=machine and source='manual'),
    'lastRaw',(select max(public.iniflex_ts(payload->>'data_hora_ini')) from public.iniflex_raw_records
      where empresa=1 and command='EXP_AP_PARADA_V1' and payload->>'recurso'='101')
  );
end $$;
revoke all on function public.pilot_status_101() from public,anon;
grant execute on function public.pilot_status_101() to authenticated;
