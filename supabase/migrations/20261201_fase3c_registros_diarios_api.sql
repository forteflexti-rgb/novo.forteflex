-- =============================================================================
-- Fase 3c — Registros diários (production_records) a partir da API do Iniflex
--
-- O painel IROG lê os apontamentos (production_events), mas a TV, os relatórios
-- PDF/Excel e a lista de registros leem production_records. Para outubro esses
-- registros vieram da planilha; aqui eles passam a ser montados a partir dos
-- dados da API, no mesmo formato:
--   chave = dia × recurso × turno × produto × OP
--   produzido/planejado/aprovado = peso líquido (kg) · perda = perdas apontadas (kg)
--   minutos de operação = soma dos apontamentos · paradas vinculadas ao registro
-- Turno: a API não informa; é classificado pelo horário de início conforme o
-- cadastro de turnos (T1 06–14, T2 14–22, T3 22–06), como na carga da planilha.
-- Responsável pela carga (operator_id/created_by): perfil dono do agente.
-- Só mexe em registros source = 'iniflex_api'.
-- =============================================================================
begin;

alter table public.integration_agents add column if not exists owner_profile_id uuid references public.profiles(id);
update public.integration_agents set owner_profile_id = 'bb2eaea7-6a86-41c2-a30f-215ee4079398'
  where id = 'fabrica-01' and owner_profile_id is null;

create or replace function public.iniflex_shift_for(p timestamptz)
returns text language sql stable set search_path = public as $$
  select s.id from shifts s
  where s.active and p is not null and (
    (s.start_time < s.end_time and (p at time zone 'America/Sao_Paulo')::time >= s.start_time
                               and (p at time zone 'America/Sao_Paulo')::time <  s.end_time)
    or (s.start_time > s.end_time and ((p at time zone 'America/Sao_Paulo')::time >= s.start_time
                                    or (p at time zone 'America/Sao_Paulo')::time <  s.end_time)))
  order by s.start_time limit 1
$$;

create or replace function public.iniflex_rebuild_records(p_from date, p_to date, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ins int; v_del int; v_link int;
begin
  -- 1. desvincula as paradas (o vínculo tem ON DELETE CASCADE)
  update downtime_records d set production_record_id = null
  from production_records pr
  where d.production_record_id = pr.id and pr.source = 'iniflex_api'
    and pr.production_date between p_from and p_to;

  delete from production_records where source = 'iniflex_api' and production_date between p_from and p_to;
  get diagnostics v_del = row_count;

  -- 2. monta os registros diários
  with ev as (
    select e.production_date d, e.resource_id r, e.product_id p, coalesce(o.order_number, '') op,
           iniflex_shift_for(e.started_at) s, coalesce(e.net_weight_kg, 0) kg, coalesce(e.worked_minutes, 0) wm,
           coalesce(ps.code || ' - ' || ps.name, '') etapa
    from production_events e
    left join production_orders o on o.id = e.order_id
    left join process_steps ps on ps.id = e.step_id
    where e.source = 'iniflex_api' and e.production_date between p_from and p_to and e.product_id is not null
  ), ls as (
    select l.production_date d, l.resource_id r, l.product_id p, coalesce(o.order_number, '') op,
           iniflex_shift_for(iniflex_ts(raw.payload ->> 'data_hora')) s, coalesce(l.weight_kg, 0) kg
    from loss_events l
    left join production_orders o on o.id = l.order_id
    left join iniflex_raw_records raw on raw.command = 'EXP_AP_PERDA_V1'
      and raw.empresa = split_part(l.source_ref, '|', 2)::int and raw.record_key = split_part(l.source_ref, '|', 3)
    where l.source = 'iniflex_api' and l.production_date between p_from and p_to and l.product_id is not null
  ), g as (
    select d, r, p, op, s,
           sum(kg) filter (where src = 'ev') produced, count(*) filter (where src = 'ev') n,
           sum(wm) filter (where src = 'ev') minutes, sum(kg) filter (where src = 'ls') loss,
           string_agg(distinct nullif(etapa, ''), ', ') etapas
    from (select d, r, p, op, s, kg, wm, etapa, 'ev' src from ev
          union all select d, r, p, op, s, kg, 0, '', 'ls' from ls) u
    where s is not null
    group by d, r, p, op, s
  )
  insert into production_records (id, production_date, shift_id, operator_id, sector_id, line_id, product_id,
    planned_quantity, produced_quantity, approved_quantity, loss_quantity, unit_of_measure, has_downtime,
    total_downtime_minutes, notes, is_demo, created_by, resource_id, source, source_ref, operating_minutes, order_number)
  select 'api-' || substr(md5(g.d || '|' || g.r || '|' || g.s || '|' || g.p || '|' || g.op), 1, 16),
         g.d, g.s, p_owner, res.sector_id, res.line_id, g.p,
         coalesce(g.produced, 0), coalesce(g.produced, 0), coalesce(g.produced, 0), coalesce(g.loss, 0), 'kg',
         false, 0,
         'Iniflex API: ' || coalesce(g.n, 0) || ' apontamento(s), ' || round(coalesce(g.minutes, 0)) || ' min trabalhados.'
           || coalesce(' Etapa: ' || g.etapas || '.', '') || case when g.op <> '' then ' OP: ' || g.op || '.' else '' end
           || case when coalesce(g.n, 0) = 0 then ' Somente perda apontada neste turno.' else '' end,
         false, p_owner, g.r, 'iniflex_api',
         g.d || '|' || g.r || '|' || g.s || '|' || g.p || '|' || g.op,
         nullif(g.minutes, 0), nullif(g.op, '')
  from g join resources res on res.id = g.r
  where res.sector_id is not null and res.line_id is not null;
  get diagnostics v_ins = row_count;

  -- 3. vincula as paradas da API ao registro do mesmo dia/recurso/turno/OP (maior produção)
  update downtime_records d set production_record_id = (
    select pr.id from production_records pr
    where pr.source = 'iniflex_api' and pr.production_date = d.production_date and pr.resource_id = d.resource_id
      and pr.shift_id = iniflex_shift_for(d.started_at)
      and coalesce(pr.order_number, '') = coalesce((select o.order_number from production_orders o where o.id = d.order_id), '')
    order by pr.produced_quantity desc limit 1)
  where d.source = 'iniflex_api' and d.production_date between p_from and p_to;
  get diagnostics v_link = row_count;

  update production_records pr set
    total_downtime_minutes = t.minutes, has_downtime = t.minutes > 0
  from (select production_record_id id, sum(duration_minutes) minutes from downtime_records
        where production_record_id is not null group by 1) t
  where pr.id = t.id and pr.source = 'iniflex_api' and pr.production_date between p_from and p_to;

  return jsonb_build_object('removidos', v_del, 'criados', v_ins, 'paradas_vinculadas',
    (select count(*) from downtime_records where source = 'iniflex_api' and production_record_id is not null
       and production_date between p_from and p_to));
end $$;
revoke all on function public.iniflex_rebuild_records(date, date, uuid) from public, anon, authenticated;

-- chamada pelo agente após cada bloco sincronizado
create or replace function public.iniflex_refresh_records(p_agent_id text, p_secret text, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Período inválido para reconstruir registros (máx. 62 dias)';
  end if;
  select owner_profile_id into v_owner from integration_agents where id = p_agent_id;
  if v_owner is null then raise exception 'Agente sem perfil responsável (owner_profile_id)'; end if;
  return iniflex_rebuild_records(p_from, p_to, v_owner);
end $$;
revoke all on function public.iniflex_refresh_records(text, text, date, date) from public;
grant execute on function public.iniflex_refresh_records(text, text, date, date) to anon, authenticated;

commit;
