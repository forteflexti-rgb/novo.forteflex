-- =============================================================================
-- PROPOSTA (NÃO É MIGRATION, NÃO FOI EXECUTADA) — Fase 4B
-- production_records.operating_minutes: tempo físico por registro, recortado no turno
--
-- Problemas encontrados na auditoria (na versão de
-- supabase/migrations/20261203_fase4b_uniao_tempo_production_records.sql):
--   1. operating_minutes REPETIDO entre OPs: shift_phys é calculado por (dia, recurso, turno) e o
--      mesmo valor vai para cada registro (produto × OP) desse turno. Somar os registros do turno
--      multiplica o tempo pelo número de OPs.
--   2. Intervalo FORA DA JANELA do turno: o apontamento vai inteiro para o turno em que começou
--      (iniflex_shift_for(started_at)); um apontamento 13:00–16:00 lança 180 min no T1 que acaba
--      às 14:00/14:21.
--
-- Correção proposta:
--   a) Cada apontamento é cortado nas janelas dos turnos do cadastro (`shifts`, o mesmo de
--      iniflex_shift_for): cada pedaço vai para o (data, turno) em que ocorreu, com a mesma
--      convenção atual (data e turno do INÍCIO do pedaço).
--   b) Dentro do recurso, o tempo de trechos com OPs simultâneas é repartido entre elas
--      (proporcional ao kg/min de cada apontamento; sem peso em todas → partes iguais), como o
--      allocateConcurrentMinutes do app. Assim Σ operating_minutes do (data, recurso, turno) =
--      união física dos horários dentro da janela — nunca repetido, nunca fora do turno.
--   c) kg, quantidades e perdas NÃO mudam: continuam agrupados exatamente como hoje (data de
--      produção + turno do início). Se um pedaço de tempo cair num turno onde aquele produto/OP não
--      tem kg, é criado um registro só de tempo (produced = 0), dito nas notas.
--
-- Diferenças conhecidas em relação ao app: o rateio aqui usa peso (não a meta da OP); tempo fora
-- de qualquer turno ativo continua sem registro (como hoje). Fórmula do IROG, padrões e
-- calendários não são tocados.
--
-- Antes de aplicar: rodar as CONSULTAS DE DIAGNÓSTICO (fim do arquivo) e guardar o resultado.
-- =============================================================================
begin;

-- Pedaços de um intervalo dentro das janelas dos turnos ativos (cadastro geral).
create or replace function public.iniflex_shift_pieces(p_start timestamptz, p_end timestamptz)
returns table (piece_date date, shift_id text, piece tstzrange)
language sql stable set search_path = public as $$
  with d as (
    select generate_series(
             (p_start at time zone 'America/Sao_Paulo')::date - 1,
             (p_end at time zone 'America/Sao_Paulo')::date,
             interval '1 day')::date as day
  ),
  w as (
    select s.id,
           tstzrange(
             (d.day + s.start_time) at time zone 'America/Sao_Paulo',
             (d.day + s.end_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end)
               at time zone 'America/Sao_Paulo',
             '[)') as win
    from d cross join shifts s
    where s.active
  )
  select (lower(w.win * tstzrange(p_start, p_end, '[)')) at time zone 'America/Sao_Paulo')::date,
         w.id,
         w.win * tstzrange(p_start, p_end, '[)')
  from w
  where p_end > p_start and w.win && tstzrange(p_start, p_end, '[)')
$$;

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
    select e.id, e.production_date d, e.resource_id r, e.product_id p, coalesce(o.order_number, '') op,
           iniflex_shift_for(e.started_at) s, coalesce(e.net_weight_kg, 0) kg,
           e.started_at, e.ended_at, coalesce(e.worked_minutes, 0) wm,
           coalesce(ps.code || ' - ' || ps.name, '') etapa
    from production_events e
    left join production_orders o on o.id = e.order_id
    left join process_steps ps on ps.id = e.step_id
    where e.source = 'iniflex_api' and e.production_date between p_from and p_to and e.product_id is not null
  ),
  -- (a) pedaços de cada apontamento dentro dos turnos (duração válida: > 0 e ≤ 24 h, como o app)
  pc as (
    select ev.id, ev.r, ev.p, ev.op, ev.kg,
           extract(epoch from (ev.ended_at - ev.started_at)) dur_s,
           x.piece_date d, x.shift_id s, x.piece
    from ev
    cross join lateral iniflex_shift_pieces(ev.started_at, ev.ended_at) x
    where ev.started_at is not null and ev.ended_at is not null
      and ev.ended_at > ev.started_at and ev.ended_at - ev.started_at <= interval '24 hours'
  ),
  -- (b) trechos elementares por recurso e rateio entre os apontamentos ativos em cada trecho
  bnd as (select r, lower(piece) t from pc union select r, upper(piece) from pc),
  seg as (select r, t a, lead(t) over (partition by r order by t) b from bnd),
  act as (
    select seg.r, seg.a, seg.b, pc.d, pc.s, pc.p, pc.op,
           pc.kg / pc.dur_s as rate,
           count(*) over w as n,
           bool_and(pc.kg > 0) over w as all_kg,
           sum(pc.kg / pc.dur_s) over w as rate_sum
    from seg
    join pc on pc.r = seg.r and pc.piece @> tstzrange(seg.a, seg.b, '[)')
    where seg.b is not null and seg.b > seg.a
    window w as (partition by seg.r, seg.a)
  ),
  alloc as (
    select d, r, s, p, op,
           sum(extract(epoch from (b - a)) / 60.0 *
               case when n = 1 then 1
                    when all_kg and rate_sum > 0 then rate / rate_sum
                    else 1.0 / n end) as minutes,
           max(n) as max_conc,
           bool_or(n > 1 and not (all_kg and rate_sum > 0)) as estimated
    from act
    group by d, r, s, p, op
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
  -- (c) kg e perdas: agrupamento IDÊNTICO ao atual
  g as (
    select u.d, u.r, u.p, u.op, u.s,
           sum(u.kg) filter (where u.src = 'ev') produced,
           count(*) filter (where u.src = 'ev') n,
           sum(u.kg) filter (where u.src = 'ls') loss,
           string_agg(distinct nullif(u.etapa, ''), ', ') etapas
    from (select d, r, p, op, s, kg, etapa, 'ev' src from ev
          union all select d, r, p, op, s, kg, '', 'ls' from ls) u
    where u.s is not null
    group by u.d, u.r, u.p, u.op, u.s
  ),
  k as (
    select coalesce(g.d, a.d) d, coalesce(g.r, a.r) r, coalesce(g.p, a.p) p, coalesce(g.op, a.op) op, coalesce(g.s, a.s) s,
           g.produced, g.n, g.loss, g.etapas, a.minutes, a.max_conc, a.estimated
    from g
    full join alloc a on a.d = g.d and a.r = g.r and a.s = g.s and a.p = g.p and a.op = g.op
    where coalesce(g.d, a.d) between p_from and p_to
  )
  insert into production_records (id, production_date, shift_id, operator_id, sector_id, line_id, product_id,
    planned_quantity, produced_quantity, approved_quantity, loss_quantity, unit_of_measure, has_downtime,
    total_downtime_minutes, notes, is_demo, created_by, resource_id, source, source_ref, operating_minutes, order_number)
  select 'api-' || substr(md5(k.d || '|' || k.r || '|' || k.s || '|' || k.p || '|' || k.op), 1, 16),
         k.d, k.s, p_owner, res.sector_id, res.line_id, k.p,
         coalesce(k.produced, 0), coalesce(k.produced, 0), coalesce(k.produced, 0), coalesce(k.loss, 0), 'kg',
         false, 0,
         'Iniflex API: ' || coalesce(k.n, 0) || ' apontamento(s), '
           || round(coalesce(k.minutes, 0)) || ' min no turno'
           || case when coalesce(k.max_conc, 1) > 1
                   then ' (rateados entre ' || k.max_conc || ' OPs simultâneas'
                        || case when k.estimated then ', parte ESTIMADA em partes iguais' else ', por peso' end || ')'
                   else '' end
           || '.' || coalesce(' Etapa: ' || k.etapas || '.', '') || case when k.op <> '' then ' OP: ' || k.op || '.' else '' end
           || case when k.produced is null and k.minutes is not null then ' Somente tempo neste turno (apontamento iniciado em outro turno).'
                   when coalesce(k.n, 0) = 0 then ' Somente perda apontada neste turno.' else '' end,
         false, p_owner, k.r, 'iniflex_api',
         k.d || '|' || k.r || '|' || k.s || '|' || k.p || '|' || k.op,
         nullif(round(coalesce(k.minutes, 0)::numeric, 2), 0), nullif(k.op, '')
  from k
  join resources res on res.id = k.r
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

-- =============================================================================
-- CONSULTAS DE DIAGNÓSTICO (somente leitura) — rodar ANTES e DEPOIS
-- =============================================================================

-- D1. Tempo repetido entre OPs: turnos em que a soma dos registros passa do maior registro.
--     Depois da correção, a soma é o tempo físico (deve ficar ≤ duração da janela, ver D2).
-- select production_date, resource_id, shift_id, count(*) registros,
--        sum(operating_minutes) soma_min, max(operating_minutes) maior_min
-- from production_records
-- where source = 'iniflex_api'
-- group by 1, 2, 3
-- having count(*) > 1 and sum(operating_minutes) > max(operating_minutes) + 0.01
-- order by 1, 2, 3;

-- D2. Tempo além da janela do turno (soma do turno > duração bruta do turno). Deve dar ZERO linhas depois.
-- select pr.production_date, pr.resource_id, s.code, sum(pr.operating_minutes) soma_min,
--        extract(epoch from (s.end_time - s.start_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end)) / 60 janela_min
-- from production_records pr join shifts s on s.id = pr.shift_id
-- where pr.source = 'iniflex_api'
-- group by 1, 2, 3, s.start_time, s.end_time
-- having sum(pr.operating_minutes) > extract(epoch from (s.end_time - s.start_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end)) / 60 + 0.01;

-- D3. Pesos preservados: os totais por dia × recurso devem ser IGUAIS antes e depois.
-- select production_date, resource_id, sum(produced_quantity) produzido_kg, sum(loss_quantity) perda_kg, count(*) registros
-- from production_records where source = 'iniflex_api' group by 1, 2 order by 1, 2;

-- D4. Tempo físico esperado (união dos horários, sem recorte) por dia × recurso, para conferir D1/D2.
-- select e.production_date, e.resource_id,
--        iniflex_union_minutes(array_agg(tstzrange(e.started_at, e.ended_at, '[)'))
--          filter (where e.started_at is not null and e.ended_at > e.started_at)) uniao_min
-- from production_events e where e.source = 'iniflex_api' group by 1, 2 order by 1, 2;
