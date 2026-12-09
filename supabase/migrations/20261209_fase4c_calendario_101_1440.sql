-- Fase 4C (09/12/2026, aprovado pelo administrador): a extrusora 101 roda sem parar.
-- O tempo programado do IROG passa a ser 1.440 min/dia nos dias de calendário (seg–sáb),
-- usando os mesmos turnos do operador: T1 06:00–14:21 (501) · T2 14:21–21:31 (430) · T3 21:31–06:00 (509).
-- Antes: 3 × 420 min = 1.260 min/dia (turno com intervalo), o que inflava a disponibilidade.
begin;

update work_calendars
   set planned_minutes = case shift_id when 'shf-01' then 501 when 'shf-02' then 430 when 'shf-03' then 509 end,
       updated_at = now()
 where resource_id = 'res-101'
   and shift_id in ('shf-01', 'shf-02', 'shf-03');

-- turno extra da 101 (domingo com produção): turno inteiro sem intervalo, 480 min (1.440 ÷ 3)
update calendar_exceptions
   set minutes = 480
 where resource_id = 'res-101' and kind = 'extra_shift' and minutes = 420;

commit;
