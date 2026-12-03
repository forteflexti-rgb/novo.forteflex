-- Regra do administrador (03/12/2026): "a fábrica parou nos dias que não teve nada trabalhado".
-- Dia programado no calendário em que NENHUMA máquina tem apontamento de produção = fábrica parada
-- (feriado/paralisação): sai do tempo programado de todas as máquinas (calendar_exceptions,
-- kind 'holiday', resource_id nulo = fábrica inteira). Máquina parada enquanto outras trabalham
-- continua contando como perda de disponibilidade daquela máquina.
-- Outubro/2026 fica de fora até a carga pela API (sem dados agora não quer dizer fábrica parada).
-- Na primeira execução (03/12/2026): 16 dias — 01/01 02/01 03/01 16/02 17/02 03/04 04/04 02/05 06/06
-- 22/06 23/06 24/06 26/08 27/08 07/09 21/11. Desfazer: delete ... where reason like 'Fábrica parada — nenhum apontamento%'.
insert into calendar_exceptions (resource_id, exception_date, shift_id, kind, minutes, reason, created_by)
select null, p.dia, null, 'holiday', null,
       'Fábrica parada — nenhum apontamento no dia (regra do administrador, 03/12/2026)',
       'bb2eaea7-6a86-41c2-a30f-215ee4079398'
from (
  select d::date dia
  from generate_series('2026-01-01'::date, '2026-11-30'::date, '1 day') d
  where d::date not between '2026-10-01' and '2026-10-31'
    and exists (select 1 from work_calendars c
                where c.weekday = extract(dow from d)::int and d::date >= c.valid_from and (c.valid_to is null or d::date <= c.valid_to))
) p
where not exists (select 1 from production_events e where e.production_date = p.dia and e.source not like '%substituido')
  and not exists (select 1 from calendar_exceptions x where x.exception_date = p.dia and x.kind = 'holiday' and x.resource_id is null)
returning exception_date;
