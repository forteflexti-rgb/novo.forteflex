-- Outubro/2026: troca da planilha (RPCP622/RPCP019) pelos dados da API do Iniflex.
-- 1) As 4 tabelas de apontamento passam a aceitar a origem 'iniflex_report_substituido'.
-- 2) Os registros de outubro vindos da planilha recebem essa origem. NADA é apagado:
--    o sistema (commit 5cf6fae) ignora essa origem nas telas, e a integração deixa de pular
--    outubro (ela só pula dias com origem 'iniflex_report').
-- Desfazer: UPDATE trocando as origens de lugar (as regras novas podem ficar).
begin;

alter table production_events  drop constraint production_events_source_check;
alter table production_events  add  constraint production_events_source_check
  check (source = any (array['demo', 'manual', 'iniflex_report', 'iniflex_api', 'iniflex_report_substituido']));
alter table loss_events        drop constraint loss_events_source_check;
alter table loss_events        add  constraint loss_events_source_check
  check (source = any (array['demo', 'manual', 'iniflex_report', 'iniflex_api', 'iniflex_report_substituido']));
alter table downtime_records   drop constraint downtime_records_source_check;
alter table downtime_records   add  constraint downtime_records_source_check
  check (source = any (array['demo', 'manual', 'iniflex_report', 'iniflex_api', 'iniflex_report_substituido']));
alter table production_records drop constraint production_records_source_check;
alter table production_records add  constraint production_records_source_check
  check (source = any (array['demo', 'manual', 'iniflex_report', 'iniflex_api', 'iniflex_report_substituido']));

update production_events  set source = 'iniflex_report_substituido' where source = 'iniflex_report' and production_date between '2026-10-01' and '2026-10-31';
update loss_events        set source = 'iniflex_report_substituido' where source = 'iniflex_report' and production_date between '2026-10-01' and '2026-10-31';
update downtime_records   set source = 'iniflex_report_substituido' where source = 'iniflex_report' and production_date between '2026-10-01' and '2026-10-31';
update production_records set source = 'iniflex_report_substituido' where source = 'iniflex_report' and production_date between '2026-10-01' and '2026-10-31';

commit;
