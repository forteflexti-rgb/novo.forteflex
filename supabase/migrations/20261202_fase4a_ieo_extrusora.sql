-- =============================================================================
-- Fase 4a — Índice de Eficiência do Operador (IEO) da EXTRUSORA 101
--
-- Decisões do administrador (02/12/2026). Valem SOMENTE para o IEO (operador):
-- o IROG da máquina, a tabela de turnos (shifts), o calendário (work_calendars)
-- e os padrões (resource_standards) NÃO mudam.
--
--  1. Turnos do operador por recurso (cadastro próprio, só do IEO). Extrusora 101:
--     T1 06:00–14:20 · T2 14:21–21:30 · T3 21:31–05:59 (fim exclusivo 14:21 / 21:31 /
--     06:00), sem intervalo: a máquina produz sem parar. Turno dividido entre dois
--     operadores é repartido pelo tempo que cada um apontou (cálculo no sistema).
--  2. Meta do operador = meta da OP do Iniflex para aquela máquina:
--     kg planejado ÷ tempo previsto (EXP_ORDEM_PRODUCAO_V1, etapa × recurso).
--     O agente passa a sincronizar as OPs (função iniflex_ingest_orders).
--  3. Qualidade do operador: só contam perdas de processo e manutenção. Perdas de
--     setup (inicial, transição, partida) são perda normal da troca de OP: aparecem-----------------------------------------------
--     à parte (loss_reasons.counts_for_operator = false).
-- ADITIVA e idempotente: nada existente é apagado.
-- =============================================================================
begin;

-- 1. Turnos do operador por recurso ---------------------------------------------
create table if not exists public.operator_shift_schedules (
  id text primary key default gen_random_uuid()::text,
  resource_id text not null references public.resources(id) on delete cascade,
  code text not null,                       -- T1, T2, T3
  start_time time not null,
  end_time time not null,                   -- exclusivo; end_time <= start_time = passa da meia-noite
  break_minutes integer not null default 0 check (break_minutes >= 0),
  valid_from date not null,
  valid_to date,
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from),
  unique (resource_id, code, valid_from)
);
create index if not exists idx_operator_shift_schedules_resource on public.operator_shift_schedules(resource_id);

alter table public.operator_shift_schedules enable row level security;
drop policy if exists "irog_read_operator_shift_schedules" on public.operator_shift_schedules;
create policy "irog_read_operator_shift_schedules" on public.operator_shift_schedules for select using (
  public.has_industrial_access()
  or exists (select 1 from public.resources r where r.id = operator_shift_schedules.resource_id and public.can_read_sector(r.sector_id)));
drop policy if exists "irog_admin_operator_shift_schedules" on public.operator_shift_schedules;
create policy "irog_admin_operator_shift_schedules" on public.operator_shift_schedules for all
  using (public.is_admin()) with check (public.is_admin());
drop trigger if exists trg_audit_operator_shift_schedules on public.operator_shift_schedules;
create trigger trg_audit_operator_shift_schedules after insert or update or delete on public.operator_shift_schedules
  for each row execute function public.audit_row_change();

insert into public.operator_shift_schedules (resource_id, code, start_time, end_time, break_minutes, valid_from, notes, created_by)
select 'res-101', v.code, v.s::time, v.e::time, 0, date '2026-10-01',
       'Turnos da extrusora informados pelo administrador em 02/12/2026 (máquina produz sem parar). Usados só no IEO.',
       'bb2eaea7-6a86-41c2-a30f-215ee4079398'::uuid
from (values ('T1', '06:00', '14:21'), ('T2', '14:21', '21:31'), ('T3', '21:31', '06:00')) as v(code, s, e)
where exists (select 1 from public.resources where id = 'res-101')
on conflict (resource_id, code, valid_from) do nothing;

-- 2. Motivos de perda que contam para o operador ----------------------------------
alter table public.loss_reasons add column if not exists counts_for_operator boolean not null default true;
update public.loss_reasons set counts_for_operator = false
where counts_for_operator and (name ilike 'SET UP%' or name ilike 'SETUP%');

-- motivo novo de setup vindo do Iniflex já nasce fora do IEO (o admin pode mudar depois)
create or replace function public.loss_reason_setup_default()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.name ilike 'SET UP%' or new.name ilike 'SETUP%' then new.counts_for_operator := false; end if;
  return new;
end $$;
drop trigger if exists trg_loss_reason_setup_default on public.loss_reasons;
create trigger trg_loss_reason_setup_default before insert on public.loss_reasons
  for each row execute function public.loss_reason_setup_default();

-- 3. OPs do Iniflex: dados gerais e operações (etapa × recurso) --------------------
alter table public.production_orders add column if not exists iniflex_status text;        -- N A C P E
alter table public.production_orders add column if not exists planned_weight_kg numeric(14, 3);
alter table public.production_orders add column if not exists due_date date;
alter table public.production_orders add column if not exists iniflex_synced_at timestamptz;

-- Chave pelo NÚMERO da OP: a mesma OP pode existir com origem planilha e API.
create table if not exists public.production_order_operations (
  id text primary key default gen_random_uuid()::text,
  order_number text not null,
  step_code text not null,
  step_id text references public.process_steps(id) on delete set null,
  step_seq integer,
  resource_code text not null,
  resource_id text references public.resources(id) on delete set null,
  planned_quantity numeric(16, 3),          -- na unidade da máquina (101: metros)
  planned_weight_kg numeric(14, 3),
  planned_minutes numeric(10, 2),           -- tempo previsto do Iniflex
  setup_minutes numeric(10, 2),             -- tempo de acerto do Iniflex
  productivity_factor numeric(10, 4),
  status text,                              -- F = em fila · E = encerrada ...
  status_label text,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  actual_start timestamptz,
  actual_end timestamptz,
  source text not null default 'iniflex_api',
  updated_at timestamptz not null default now(),
  unique (order_number, step_code, resource_code)
);
create index if not exists idx_order_operations_resource on public.production_order_operations(resource_id, status);

alter table public.production_order_operations enable row level security;
drop policy if exists "irog_read_production_order_operations" on public.production_order_operations;
create policy "irog_read_production_order_operations" on public.production_order_operations for select
  using (auth.role() = 'authenticated');
drop policy if exists "irog_admin_production_order_operations" on public.production_order_operations;
create policy "irog_admin_production_order_operations" on public.production_order_operations for all
  using (public.is_admin()) with check (public.is_admin());

-- 4. Ingestão das OPs (chamada pelo agente com o segredo dele) ----------------------
create or replace function public.iniflex_ingest_orders(
  p_agent_id text,
  p_secret text,
  p_empresa integer,
  p_records jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_run text;
  o jsonb;
  et jsonb;
  rc jsonb;
  v_op text;
  v_prod text;
  v_res text;
  v_step text;
  v_fetched int := 0;
  v_ops int := 0;
  v_new int := 0;
  v_err int := 0;
  v_warn jsonb := '[]'::jsonb;
  v_status text;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  if jsonb_typeof(p_records) <> 'array' then
    raise exception 'p_records deve ser um array JSON';
  end if;

  insert into sync_runs (source, endpoint, command, agent_id, status)
  values ('iniflex_api', 'integracao/iniflex/json', 'EXP_ORDEM_PRODUCAO_V1', p_agent_id, 'running')
  returning id into v_run;

  for o in select value from jsonb_array_elements(p_records) loop
    v_fetched := v_fetched + 1;
    begin
      v_op := nullif(btrim(o ->> 'ordem_producao'), '');
      if v_op is null then
        v_err := v_err + 1;
        v_warn := v_warn || jsonb_build_object('motivo', 'OP sem número');
        continue;
      end if;

      insert into iniflex_raw_records (command, empresa, record_key, payload, payload_hash, last_sync_run_id, target_status)
      values ('EXP_ORDEM_PRODUCAO_V1', p_empresa, v_op, o, md5(o::text), v_run, 'importado')
      on conflict (command, empresa, record_key) do update
        set payload = excluded.payload, payload_hash = excluded.payload_hash, last_seen_at = now(),
            last_sync_run_id = excluded.last_sync_run_id, target_status = 'importado';

      -- OP: cria pela API se ainda não existe; atualiza situação e planejado em todas as linhas do número
      if not exists (select 1 from production_orders where order_number = v_op) then
        v_prod := iniflex_product_for(o ->> 'produto', o ->> 'versao', v_op, null);
        insert into production_orders (order_number, product_id, source)
        values (v_op, v_prod, 'iniflex_api')
        on conflict (source, order_number) do nothing;
        v_new := v_new + 1;
      end if;
      update production_orders set
        iniflex_status = nullif(o ->> 'situacao', ''),
        planned_quantity = coalesce(iniflex_num(o -> 'quantidade'), planned_quantity),
        planned_weight_kg = iniflex_num(o -> 'peso'),
        due_date = iniflex_local_date(iniflex_ts(o ->> 'data_entrega')),
        iniflex_synced_at = now(),
        updated_at = now()
      where order_number = v_op;

      for et in select value from jsonb_array_elements(coalesce(o -> 'etapas', '[]'::jsonb)) loop
        select id into v_step from process_steps where code = (et ->> 'etapa') limit 1;
        for rc in select value from jsonb_array_elements(coalesce(et -> 'recursos', '[]'::jsonb)) loop
          select id into v_res from resources where iniflex_code = (rc ->> 'recurso') limit 1;
          insert into production_order_operations (order_number, step_code, step_id, step_seq, resource_code, resource_id,
            planned_quantity, planned_weight_kg, planned_minutes, setup_minutes, productivity_factor, status, status_label,
            scheduled_start, scheduled_end, actual_start, actual_end, updated_at)
          values (v_op, et ->> 'etapa', v_step, nullif(et ->> 'seq_etapa', '')::int, rc ->> 'recurso', v_res,
            iniflex_num(rc -> 'quantidade'), iniflex_num(rc -> 'peso'), iniflex_num(rc -> 'tempo_previsto'),
            iniflex_num(rc -> 'tempo_acerto'), iniflex_num(rc -> 'fator_produtividade'),
            nullif(rc ->> 'situacao', ''), nullif(rc ->> 'descricao_situacao', ''),
            iniflex_ts(rc ->> 'data_prog_ini'), iniflex_ts(rc ->> 'data_prog_fim'),
            iniflex_ts(rc ->> 'data_hora_ini'), iniflex_ts(rc ->> 'data_hora_fim'), now())
          on conflict (order_number, step_code, resource_code) do update set
            step_id = excluded.step_id, step_seq = excluded.step_seq, resource_id = excluded.resource_id,
            planned_quantity = excluded.planned_quantity, planned_weight_kg = excluded.planned_weight_kg,
            planned_minutes = excluded.planned_minutes, setup_minutes = excluded.setup_minutes,
            productivity_factor = excluded.productivity_factor, status = excluded.status, status_label = excluded.status_label,
            scheduled_start = excluded.scheduled_start, scheduled_end = excluded.scheduled_end,
            actual_start = excluded.actual_start, actual_end = excluded.actual_end, updated_at = now();
          v_ops := v_ops + 1;
        end loop;
      end loop;
    exception when others then
      v_err := v_err + 1;
      v_warn := v_warn || jsonb_build_object('motivo', SQLERRM, 'op', v_op);
    end;
  end loop;

  v_status := case when v_err = 0 then 'success' when v_err < v_fetched then 'partial' else 'failed' end;
  update sync_runs set status = v_status, fetched_count = v_fetched, inserted_count = v_new, updated_count = v_ops,
    error_count = v_err, error_detail = case when jsonb_array_length(v_warn) > 0 then jsonb_build_object('avisos', v_warn) end,
    finished_at = now()
  where id = v_run;
  update integration_agents set last_seen_at = now(), last_status = v_status where id = p_agent_id;

  return jsonb_build_object('status', v_status, 'recebidos', v_fetched, 'ops_novas', v_new,
    'operacoes', v_ops, 'erros', v_err, 'avisos', v_warn);
end $$;
revoke all on function public.iniflex_ingest_orders(text, text, integer, jsonb) from public;
grant execute on function public.iniflex_ingest_orders(text, text, integer, jsonb) to anon, authenticated;

commit;

-- =============================================================================
-- REVERSÃO (só se aprovada):
--   drop function if exists public.iniflex_ingest_orders(text, text, integer, jsonb);
--   drop table if exists public.production_order_operations, public.operator_shift_schedules;
--   drop trigger if exists trg_loss_reason_setup_default on public.loss_reasons;
--   drop function if exists public.loss_reason_setup_default();
--   (colunas novas de production_orders e loss_reasons podem ficar: são opcionais)
-- =============================================================================
