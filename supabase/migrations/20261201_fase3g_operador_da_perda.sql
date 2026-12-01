-- =============================================================================
-- Fase 3g — Perda atribuída ao OPERADOR DA MÁQUINA (não a quem lançou)
--
-- No Iniflex, o nome_operador da perda é quem LANÇOU a perda (em Nov/2026, 84 das
-- 105 perdas foram lançadas por duas pessoas que não operam máquina, em todas as
-- máquinas). Para a qualidade por operador, a perda vai para quem estava na máquina:
--   1. apontamento da mesma máquina cujo intervalo contém o horário da perda
--      (preferência para a mesma OP);
--   2. senão, operador com mais kg na mesma máquina + OP + dia;
--   3. senão, fica sem operador (não se inventa).
-- loss_events.operator_name continua guardando quem lançou.
-- =============================================================================
begin;

alter table public.loss_events add column if not exists machine_operator_name text;

create or replace function public.iniflex_fill_loss_operators(p_from date, p_to date)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  with l as (
    select le.id, le.resource_id, le.order_id, le.production_date, iniflex_ts(r.payload ->> 'data_hora') t
    from loss_events le
    join iniflex_raw_records r on r.command = 'EXP_AP_PERDA_V1'
      and r.empresa = split_part(le.source_ref, '|', 2)::int and r.record_key = split_part(le.source_ref, '|', 3)
    where le.source = 'iniflex_api' and le.production_date between p_from and p_to
  ), m as (
    select l.id, coalesce(
      (select e.operator_name from production_events e
        where e.resource_id = l.resource_id and e.started_at <= l.t and e.ended_at >= l.t
          and nullif(btrim(e.operator_name), '') is not null
        order by (e.order_id is not distinct from l.order_id) desc, e.started_at desc limit 1),
      (select e.operator_name from production_events e
        where e.resource_id = l.resource_id and e.order_id = l.order_id and e.production_date = l.production_date
          and nullif(btrim(e.operator_name), '') is not null
        group by e.operator_name order by sum(e.net_weight_kg) desc limit 1)) nome
    from l
  )
  update loss_events le set machine_operator_name = m.nome
  from m where le.id = m.id and le.machine_operator_name is distinct from m.nome;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.iniflex_fill_loss_operators(date, date) from public, anon, authenticated;

create or replace function public.iniflex_refresh_records(p_agent_id text, p_secret text, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_extra integer; v_res jsonb;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Período inválido para reconstruir registros (máx. 62 dias)';
  end if;
  select owner_profile_id into v_owner from integration_agents where id = p_agent_id;
  if v_owner is null then raise exception 'Agente sem perfil responsável (owner_profile_id)'; end if;
  v_extra := iniflex_register_extra_shifts(p_from, p_to, v_owner);
  v_res := iniflex_rebuild_records(p_from, p_to, v_owner);
  return v_res || jsonb_build_object('turnos_extras', v_extra,
    'operadores', iniflex_fill_record_operators(p_from, p_to),
    'perdas_com_operador', iniflex_fill_loss_operators(p_from, p_to));
end $$;
revoke all on function public.iniflex_refresh_records(text, text, date, date) from public;
grant execute on function public.iniflex_refresh_records(text, text, date, date) to anon, authenticated;

select public.iniflex_fill_loss_operators('2026-10-01', '2026-12-31');

commit;
