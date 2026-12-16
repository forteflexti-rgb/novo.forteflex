-- Relatórios reais de outubro. Para reverter antes de reimportar a API,
-- devolver apenas os registros iniflex_report deste intervalo a iniflex_report_substituido.
do $restore$
declare t text; n integer; expected integer;
begin
  lock table public.production_events,public.loss_events,public.production_records,public.downtime_records in share row exclusive mode nowait;
  for t,expected in select * from (values ('production_events',434),('loss_events',78),('production_records',298),('downtime_records',2)) v(tab,num) loop
    execute format('select count(*) from public.%I where production_date between %L and %L and source is distinct from %L',t,'2026-10-03','2026-10-31','iniflex_report_substituido') into n;
    if n > 0 then raise exception 'Origem ativa em %',t; end if;
    execute format('update public.%I set source=%L where production_date between %L and %L and source=%L',t,'iniflex_report','2026-10-03','2026-10-31','iniflex_report_substituido');
    get diagnostics n = row_count;
    if n <> expected then raise exception 'Quantidade divergente em %',t; end if;
  end loop;
end $restore$;
