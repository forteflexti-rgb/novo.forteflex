-- Somente leitura. Comparar o horário bruto com a produção, sem inferir responsabilidade.
with perdas as (
  select l.id,l.resource_id,l.order_id,l.production_date,l.weight_kg,
    r.record_key, public.iniflex_ts(r.payload->>'data_hora') as instante
  from public.loss_events l
  join public.resources m on m.id=l.resource_id and m.active and trim(m.code)='101'
  left join public.iniflex_raw_records r on r.command='EXP_AP_PERDA_V1'
    and r.empresa::text=split_part(l.source_ref,'|',2)
    and r.record_key=split_part(l.source_ref,'|',3)
  where l.source='iniflex_api' and nullif(trim(l.machine_operator_name),'') is null
    and l.production_date between date '2026-12-01' and date '2026-12-14'
), diagnostico as (
  select p.id,p.weight_kg,case
    when p.record_key is null then 'sem registro bruto'
    when p.instante is null then 'sem horário'
    when count(distinct trim(e.operator_name))=0 then 'fora de apontamento'
    when count(distinct trim(e.operator_name))>1 then 'mais de um operador no horário'
    when bool_or(e.order_id=p.order_id) then 'horário e OP coincidem, conferir sincronização'
    else 'horário sem confirmação de OP' end as motivo
  from perdas p
  left join public.production_events e on e.resource_id=p.resource_id and e.source='iniflex_api'
    and e.started_at<=p.instante and e.ended_at>p.instante and nullif(trim(e.operator_name),'') is not null
  group by p.id,p.weight_kg,p.record_key,p.instante
)
select motivo,count(*) as registros,sum(weight_kg) as kg from diagnostico group by motivo;
