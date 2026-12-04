-- Cálculos de eficiência pela IA + perguntas de esclarecimento (pedido do André, 04/12/2026)
--
-- 1. ia_maquina_dia ganha minutos_programados (calendário aprovado, mesma regra do motor IROG em
--    src/lib/irog/overview.ts): soma dos turnos do dia da semana na vigência; feriado/parada
--    programada sem minutos tira o turno indicado ou o dia todo; turno extra soma os minutos.
--    Recurso sob demanda (sem grade, ex. 301) = minutos apontados. Dias programados SEM
--    produção também aparecem (contam contra a eficiência).
-- 2. ai_reports aceita a situação "pergunta": a IA ficou em dúvida e perguntou ao dono antes
--    de calcular; a resposta gera um novo pedido ligado ao anterior (parent_id).

alter table public.ai_reports drop constraint if exists ai_reports_status_check;
alter table public.ai_reports add constraint ai_reports_status_check check (status in ('gerando', 'pronto', 'erro', 'pergunta'));
alter table public.ai_reports add column if not exists parent_id text references public.ai_reports(id);

create or replace view public.ia_calendario_dia
with (security_invoker = true) as
with dias as (
  select r.id as resource_id, d::date as dia
    from public.resources r
   cross join generate_series(date '2025-12-28', current_date + 60, interval '1 day') d
   where exists (select 1 from public.work_calendars c where c.resource_id = r.id)
), grade as (
  select d.resource_id, d.dia, coalesce(sum(c.planned_minutes), 0) as minutos_grade
    from dias d
    left join public.work_calendars c
      on c.resource_id = d.resource_id
     and c.weekday = extract(dow from d.dia)
     and d.dia >= c.valid_from and (c.valid_to is null or d.dia <= c.valid_to)
   group by 1, 2
), excecoes as (
  select g.resource_id, g.dia,
         g.minutos_grade,
         coalesce(sum(
           case when x.kind in ('holiday', 'planned_stop') then
             coalesce(x.minutes,
                      case when x.shift_id is null then g.minutos_grade
                           else (select coalesce(sum(c.planned_minutes), 0) from public.work_calendars c
                                  where c.resource_id = g.resource_id and c.shift_id = x.shift_id
                                    and c.weekday = extract(dow from g.dia)
                                    and g.dia >= c.valid_from and (c.valid_to is null or g.dia <= c.valid_to)) end)
           else 0 end), 0) as minutos_retirados,
         coalesce(sum(case when x.kind = 'extra_shift' then coalesce(x.minutes, 0) else 0 end), 0) as minutos_extra
    from grade g
    left join public.calendar_exceptions x
      on x.exception_date = g.dia and (x.resource_id is null or x.resource_id = g.resource_id)
   group by 1, 2, 3
)
select resource_id, dia,
       greatest(0, minutos_grade - minutos_retirados) + minutos_extra as minutos_programados,
       minutos_grade, minutos_retirados, minutos_extra
  from excecoes;

grant select on public.ia_calendario_dia to authenticated;

drop view if exists public.ia_maquina_dia;
create view public.ia_maquina_dia
with (security_invoker = true) as
with prod as (
  select resource_id, production_date,
         sum(coalesce(net_weight_kg, 0)) as kg_produzido,
         count(*) as apontamentos,
         sum(coalesce(worked_minutes, 0)) as minutos_apontados,
         count(distinct order_id) as ops,
         count(distinct operator_name) as operadores
    from public.production_events
   group by 1, 2
), perda as (
  select resource_id, production_date, sum(coalesce(weight_kg, 0)) as kg_perda, count(*) as lancamentos_perda
    from public.loss_events
   group by 1, 2
), parada as (
  select resource_id, production_date, sum(coalesce(duration_minutes, 0)) as minutos_parada, count(*) as paradas
    from public.downtime_records
   where resource_id is not null and production_date is not null
   group by 1, 2
), cal as (
  select resource_id, dia, minutos_programados from public.ia_calendario_dia where dia <= current_date
), chaves as (
  select resource_id, production_date as dia from prod
  union select resource_id, production_date from perda
  union select resource_id, production_date from parada
  union select resource_id, dia from cal where minutos_programados > 0
)
select k.resource_id,
       r.code as maquina_codigo,
       r.name as maquina,
       k.dia,
       coalesce(p.kg_produzido, 0)::numeric(14, 3) as kg_produzido,
       coalesce(l.kg_perda, 0)::numeric(14, 3) as kg_perda,
       coalesce(p.apontamentos, 0) as apontamentos,
       coalesce(p.minutos_apontados, 0)::numeric(14, 1) as minutos_apontados,
       (case when r.schedule_mode = 'on_demand' and c.resource_id is null then coalesce(p.minutos_apontados, 0)
             else coalesce(c.minutos_programados, 0) end)::numeric(14, 1) as minutos_programados,
       coalesce(d.minutos_parada, 0) as minutos_parada,
       coalesce(d.paradas, 0) as paradas,
       coalesce(l.lancamentos_perda, 0) as lancamentos_perda,
       coalesce(p.ops, 0) as ops,
       coalesce(p.operadores, 0) as operadores
  from chaves k
  join public.resources r on r.id = k.resource_id
  left join prod p on p.resource_id = k.resource_id and p.production_date = k.dia
  left join perda l on l.resource_id = k.resource_id and l.production_date = k.dia
  left join parada d on d.resource_id = k.resource_id and d.production_date = k.dia
  left join cal c on c.resource_id = k.resource_id and c.dia = k.dia;

grant select on public.ia_maquina_dia to authenticated;
