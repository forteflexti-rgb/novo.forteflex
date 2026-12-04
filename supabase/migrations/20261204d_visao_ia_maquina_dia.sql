-- Visão pronta para a IA (relatórios e fórmulas): uma linha por máquina × dia, com produção,
-- perdas e paradas somadas SEPARADAMENTE antes de juntar. Assim um JOIN entre apontamentos e
-- perdas não multiplica linhas (erro visto no teste de 04/12: perda de 116 t em vez de ~1 t).
-- security_invoker: vale o RLS de quem consulta.

create or replace view public.ia_maquina_dia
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
  select resource_id, production_date,
         sum(coalesce(weight_kg, 0)) as kg_perda,
         count(*) as lancamentos_perda
    from public.loss_events
   group by 1, 2
), parada as (
  select resource_id, production_date,
         sum(coalesce(duration_minutes, 0)) as minutos_parada,
         count(*) as paradas
    from public.downtime_records
   where resource_id is not null and production_date is not null
   group by 1, 2
), chaves as (
  select resource_id, production_date from prod
  union select resource_id, production_date from perda
  union select resource_id, production_date from parada
)
select k.resource_id,
       r.code as maquina_codigo,
       r.name as maquina,
       k.production_date as dia,
       coalesce(p.kg_produzido, 0)::numeric(14, 3) as kg_produzido,
       coalesce(l.kg_perda, 0)::numeric(14, 3) as kg_perda,
       coalesce(p.apontamentos, 0) as apontamentos,
       coalesce(p.minutos_apontados, 0)::numeric(14, 1) as minutos_apontados,
       coalesce(d.minutos_parada, 0) as minutos_parada,
       coalesce(d.paradas, 0) as paradas,
       coalesce(l.lancamentos_perda, 0) as lancamentos_perda,
       coalesce(p.ops, 0) as ops,
       coalesce(p.operadores, 0) as operadores
  from chaves k
  join public.resources r on r.id = k.resource_id
  left join prod p on p.resource_id = k.resource_id and p.production_date = k.production_date
  left join perda l on l.resource_id = k.resource_id and l.production_date = k.production_date
  left join parada d on d.resource_id = k.resource_id and d.production_date = k.production_date;

grant select on public.ia_maquina_dia to authenticated;
