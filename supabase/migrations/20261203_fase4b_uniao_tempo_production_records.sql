-- =============================================================================
-- Fase 4b — Tempo físico (união de intervalos) em production_records.operating_minutes
-- NÃO altera production_events, quantidades ou IROG.
-- =============================================================================
begin;

create or replace function public.iniflex_union_minutes(p_intervals tstzrange[])
returns numeric language plpgsql immutable as $$
declare
  r tstzrange;
  sorted tstzrange[];
  cur_s timestamptz;
  cur_e timestamptz;
  total_sec numeric := 0;
begin
  if p_intervals is null or array_length(p_intervals, 1) is null then
    return 0;
  end if;

  select array_agg(x order by lower(x), upper(x))
  into sorted
  from unnest(p_intervals) x
  where not isempty(x) and upper(x) > lower(x)
    and extract(epoch from (upper(x) - lower(x))) <= 86400;

  if sorted is null then return 0; end if;

  foreach r in array sorted loop
    if cur_s is null then
      cur_s := lower(r);
      cur_e := upper(r);
    elsif lower(r) <= cur_e then
      if upper(r) > cur_e then cur_e := upper(r); end if;
    else
      total_sec := total_sec + extract(epoch from (cur_e - cur_s));
      cur_s := lower(r);
      cur_e := upper(r);
    end if;
  end loop;

  if cur_s is not null then
    total_sec := total_sec + extract(epoch from (cur_e - cur_s));
  end if;

  return round(total_sec / 60.0, 2);
end $$;

create or replace function public.iniflex_rebuild_records(p_from date, p_to date, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ins int; v_del int;
begin
  update downtime_records d set production_record_id = null
  from production_records pr
  where d.production_record_id = pr.id and pr.source = 'iniflex_api'
    and pr.production_date between p_from and p_to;

  delete from production_records where source = 'iniflex_api' and production_date between p_from and p_to;
  get diagnostics v_del = row_count;

  with ev as (
    select e.production_date d, e.resource_id r, e.product_id p, coalesce(o.order_number, '') op,
           iniflex_shift_for(e.started_at) s, coalesce(e.net_weight_kg, 0) kg,
           e.started_at, e.ended_at, coalesce(e.worked_minutes, 0) wm,
           coalesce(ps.code || ' - ' || ps.name, '') etapa
    from production_events e
    left join production_orders o on o.id = e.order_id
    left join process_steps ps on ps.id = e.step_id
    where e.source = 'iniflex_api' and e.production_date between p_from and p_to and e.product_id is not null
  ),
  shift_phys as (
    select d, r, s,
           iniflex_union_minutes(array_agg(tstzrange(started_at, ended_at, '[)'))
             filter (where started_at is not null and ended_at is not null and ended_at >= started_at)) as phys_min
    from ev
    where s is not null
    group by d, r, s
  ),
  ls as (
    select l.production_date d, l.resource_id r, l.product_id p, coalesce(o.order_number, '') op,
           iniflex_shift_for(iniflex_ts(raw.payload ->> 'data_hora')) s, coalesce(l.weight_kg, 0) kg
    from loss_events l
    left join production_orders o on o.id = l.order_id
    left join iniflex_raw_records raw on raw.command = 'EXP_AP_PERDA_V1'
      and raw.empresa = split_part(l.source_ref, '|', 2)::int and raw.record_key = split_part(l.source_ref, '|', 3)
    where l.source = 'iniflex_api' and l.production_date between p_from and p_to and l.product_id is not null
  ),
  g as (
    select u.d, u.r, u.p, u.op, u.s,
           sum(u.kg) filter (where u.src = 'ev') produced,
           count(*) filter (where u.src = 'ev') n,
           sum(u.wm) filter (where u.src = 'ev') raw_minutes,
           sum(u.kg) filter (where u.src = 'ls') loss,
           string_agg(distinct nullif(u.etapa, ''), ', ') etapas
    from (select d, r, p, op, s, kg, wm, etapa, 'ev' src from ev
          union all select d, r, p, op, s, kg, 0, '', 'ls' from ls) u
    where u.s is not null
    group by u.d, u.r, u.p, u.op, u.s
  )
  insert into production_records (id, production_date, shift_id, operator_id, sector_id, line_id, product_id,
    planned_quantity, produced_quantity, approved_quantity, loss_quantity, unit_of_measure, has_downtime,
    total_downtime_minutes, notes, is_demo, created_by, resource_id, source, source_ref, operating_minutes, order_number)
  select 'api-' || substr(md5(g.d || '|' || g.r || '|' || g.s || '|' || g.p || '|' || g.op), 1, 16),
         g.d, g.s, p_owner, res.sector_id, res.line_id, g.p,
         coalesce(g.produced, 0), coalesce(g.produced, 0), coalesce(g.produced, 0), coalesce(g.loss, 0), 'kg',
         false, 0,
         'Iniflex API: ' || coalesce(g.n, 0) || ' apontamento(s), '
           || round(coalesce(sp.phys_min, g.raw_minutes, 0)) || ' min físicos no turno'
           || case when g.raw_minutes > coalesce(sp.phys_min, 0) then ' (soma bruta: ' || round(g.raw_minutes) || ' min)' else '' end
           || '.' || coalesce(' Etapa: ' || g.etapas || '.', '') || case when g.op <> '' then ' OP: ' || g.op || '.' else '' end
           || case when coalesce(g.n, 0) = 0 then ' Somente perda apontada neste turno.' else '' end,
         false, p_owner, g.r, 'iniflex_api',
         g.d || '|' || g.r || '|' || g.s || '|' || g.p || '|' || g.op,
         nullif(coalesce(sp.phys_min, g.raw_minutes), 0), nullif(g.op, '')
  from g
  join resources res on res.id = g.r
  left join shift_phys sp on sp.d = g.d and sp.r = g.r and sp.s = g.s
  where res.sector_id is not null and res.line_id is not null;
  get diagnostics v_ins = row_count;

  update downtime_records d set production_record_id = (
    select pr.id from production_records pr
    where pr.source = 'iniflex_api' and pr.production_date = d.production_date and pr.resource_id = d.resource_id
      and pr.shift_id = iniflex_shift_for(d.started_at)
      and coalesce(pr.order_number, '') = coalesce((select o.order_number from production_orders o where o.id = d.order_id), '')
    order by pr.produced_quantity desc limit 1)
  where d.source = 'iniflex_api' and d.production_date between p_from and p_to;

  update production_records pr set
    total_downtime_minutes = t.minutes, has_downtime = t.minutes > 0
  from (select production_record_id id, sum(duration_minutes) minutes from downtime_records
        where production_record_id is not null group by 1) t
  where pr.id = t.id and pr.source = 'iniflex_api' and pr.production_date between p_from and p_to;

  return jsonb_build_object('removidos', v_del, 'criados', v_ins);
end $$;
revoke all on function public.iniflex_rebuild_records(date, date, uuid) from public, anon, authenticated;

commit;
