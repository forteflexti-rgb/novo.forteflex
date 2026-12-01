-- =============================================================================
-- Fase 3a — Agente de sincronização local Iniflex → Supabase
--
-- O agente roda dentro da rede da fábrica, consulta a API do Iniflex e envia os
-- registros CRUS para public.iniflex_ingest(). Toda a conversão para as tabelas
-- do IROG acontece aqui no banco, para que regras possam mudar sem reinstalar o
-- agente.
--
-- Segurança: o agente usa apenas a chave anon + um segredo próprio (só o hash
-- SHA-256 fica no banco). A função é SECURITY DEFINER e só grava dados com
-- source = 'iniflex_api'. Não é necessária a service_role na máquina da fábrica.
--
-- Regras (aprovadas: nunca inventar valores; faltou dado → pendente/aviso):
--  * Recurso não cadastrado (resources.iniflex_code) → registro ignorado + aviso.
--  * Datas já carregadas pela planilha (source = 'iniflex_report') são puladas,
--    para não contar em dobro. O dado cru fica guardado para comparação.
--  * Turno não vem na API → shift_id fica nulo (como no 201/301 da planilha).
--  * Remoção de apontamentos apagados no Iniflex só com p_remove_missing = true.
-- ADITIVA: nada existente é alterado ou apagado.
-- =============================================================================
begin;

-- 1. Agentes autorizados -------------------------------------------------------
create table if not exists public.integration_agents (
  id text primary key,
  name text not null,
  secret_hash text not null,            -- sha256 hex do segredo
  active boolean not null default true,
  last_seen_at timestamptz,
  last_status text,
  created_at timestamptz not null default now()
);
alter table public.integration_agents enable row level security;
drop policy if exists "irog_admin_integration_agents" on public.integration_agents;
create policy "irog_admin_integration_agents" on public.integration_agents for all using (public.is_admin());

-- 2. Dados crus recebidos da API (auditoria e reprocessamento) -----------------
create table if not exists public.iniflex_raw_records (
  id bigint generated always as identity primary key,
  command text not null,
  empresa integer not null,
  record_key text not null,
  payload jsonb not null,
  payload_hash text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_sync_run_id text,
  target_status text,                   -- importado | ignorado: <motivo>
  unique (command, empresa, record_key)
);
alter table public.iniflex_raw_records enable row level security;
drop policy if exists "irog_admin_iniflex_raw" on public.iniflex_raw_records;
create policy "irog_admin_iniflex_raw" on public.iniflex_raw_records for all using (public.is_admin());

alter table public.sync_runs add column if not exists agent_id text;
alter table public.sync_runs add column if not exists command text;
alter table public.sync_runs add column if not exists skipped_count integer not null default 0;
alter table public.sync_runs add column if not exists removed_count integer not null default 0;

-- 3. Conversores ---------------------------------------------------------------
-- Data/hora do Iniflex: aceita 'DD/MM/YYYY[ HH24:MI[:SS]]', ISO com ou sem fuso.
-- Sem fuso = horário de Brasília.
create or replace function public.iniflex_ts(p text)
returns timestamptz language plpgsql stable set "TimeZone" to 'UTC' as $$
declare s text := btrim(coalesce(p, ''));
begin
  if s = '' then return null; end if;
  if s ~ '^\d{2}/\d{2}/\d{4}' then
    return (to_timestamp(s, case
              when length(s) >= 19 then 'DD/MM/YYYY HH24:MI:SS'
              when length(s) >= 16 then 'DD/MM/YYYY HH24:MI'
              else 'DD/MM/YYYY' end)::timestamp) at time zone 'America/Sao_Paulo';
  end if;
  if s ~ '(Z|[+-]\d{2}:?\d{2})$' then return s::timestamptz; end if;
  return (s::timestamp) at time zone 'America/Sao_Paulo';
end $$;

-- Número: JSON number, '1234.5' ou '1.234,5'.
create or replace function public.iniflex_num(p jsonb)
returns numeric language sql immutable as $$
  select case
    when p is null or jsonb_typeof(p) = 'null' then null
    when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric
    when btrim(p #>> '{}') = '' then null
    when (p #>> '{}') like '%,%' then replace(replace(btrim(p #>> '{}'), '.', ''), ',', '.')::numeric
    else btrim(p #>> '{}')::numeric end
$$;

create or replace function public.iniflex_local_date(p timestamptz)
returns date language sql stable as $$ select (p at time zone 'America/Sao_Paulo')::date $$;

-- 4. Registro de execução (também usado para falhas do lado do agente) ---------
create or replace function public.iniflex_agent_auth(p_agent_id text, p_secret text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from integration_agents
    where id = p_agent_id and active
      and secret_hash = encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex')
  ) then
    raise exception 'Agente não autorizado' using errcode = '28000';
  end if;
end $$;

create or replace function public.iniflex_log_run(
  p_agent_id text, p_secret text, p_command text, p_status text,
  p_period_start date, p_period_end date, p_detail jsonb
) returns text language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  insert into sync_runs (source, endpoint, command, agent_id, period_start, period_end, status,
                         error_count, error_detail, finished_at)
  values ('iniflex_api', 'integracao/iniflex/json', p_command, p_agent_id, p_period_start, p_period_end,
          case when p_status in ('running','success','partial','failed') then p_status else 'failed' end,
          case when p_status = 'failed' then 1 else 0 end, p_detail, now())
  returning id into v_id;
  update integration_agents set last_seen_at = now(), last_status = p_status where id = p_agent_id;
  return v_id;
end $$;

-- 5. Ingestão ------------------------------------------------------------------
create or replace function public.iniflex_ingest(
  p_agent_id text,
  p_secret text,
  p_command text,
  p_empresa integer,
  p_period_start date,
  p_period_end date,
  p_records jsonb,
  p_remove_missing boolean default false
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_run text;
  r jsonb;
  v_key text;
  v_ref text;
  v_hash text;
  v_res text;
  v_step text;
  v_prod text;
  v_order text;
  v_ini timestamptz;
  v_fim timestamptz;
  v_date date;
  v_reason text;
  v_inserted boolean;
  v_fetched int := 0;
  v_ins int := 0;
  v_upd int := 0;
  v_dup int := 0;
  v_skip int := 0;
  v_err int := 0;
  v_removed int := 0;
  v_status text;
  v_warn jsonb := '[]'::jsonb;
  v_refs text[] := '{}';
  v_prefix text;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);

  if p_command not in ('EXP_AP_PRODUCAO_V1', 'EXP_AP_PARADA_V1', 'EXP_AP_PERDA_V1', 'EXP_MOTIVO_PARADA_V1') then
    raise exception 'Comando não suportado: %', p_command;
  end if;
  if jsonb_typeof(p_records) <> 'array' then
    raise exception 'p_records deve ser um array JSON';
  end if;

  insert into sync_runs (source, endpoint, command, agent_id, period_start, period_end, status)
  values ('iniflex_api', 'integracao/iniflex/json', p_command, p_agent_id, p_period_start, p_period_end, 'running')
  returning id into v_run;

  v_prefix := case p_command
    when 'EXP_AP_PRODUCAO_V1' then 'AP'
    when 'EXP_AP_PARADA_V1' then 'PA'
    when 'EXP_AP_PERDA_V1' then 'PE'
    else 'MP' end;

  for r in select value from jsonb_array_elements(p_records) loop
    v_fetched := v_fetched + 1;
    v_inserted := null;
    begin
      v_key := coalesce(r ->> case when p_command = 'EXP_MOTIVO_PARADA_V1' then 'motivo' else 'sequencial' end, '');
      if v_key = '' then
        v_err := v_err + 1;
        v_warn := v_warn || jsonb_build_object('motivo', 'registro sem chave', 'registro', r);
        continue;
      end if;
      v_ref := v_prefix || '|' || p_empresa || '|' || v_key;
      v_refs := v_refs || v_ref;
      v_hash := md5(r::text);

      -- dado cru
      insert into iniflex_raw_records (command, empresa, record_key, payload, payload_hash, last_sync_run_id)
      values (p_command, p_empresa, v_key, r, v_hash, v_run)
      on conflict (command, empresa, record_key) do update
        set payload = excluded.payload, payload_hash = excluded.payload_hash,
            last_seen_at = now(), last_sync_run_id = excluded.last_sync_run_id;

      -- motivos de parada → downtime_reasons
      if p_command = 'EXP_MOTIVO_PARADA_V1' then
        insert into downtime_reasons (id, code, name, category, is_planned, active)
        values ('dr-ini-' || v_key, 'INI-' || v_key,
                coalesce(nullif(btrim(r ->> 'desc_motivo'), ''), 'Motivo ' || v_key || ' (Iniflex)'),
                nullif(btrim(r ->> 'desc_grupo'), ''),
                upper(coalesce(r ->> 'programada', 'N')) = 'S', true)
        on conflict (id) do update
          set name = excluded.name, category = excluded.category, is_planned = excluded.is_planned,
              updated_at = now()
        returning (xmax = 0) into v_inserted;
        if v_inserted then v_ins := v_ins + 1; else v_upd := v_upd + 1; end if;
        update iniflex_raw_records set target_status = 'importado'
          where command = p_command and empresa = p_empresa and record_key = v_key;
        continue;
      end if;

      -- campos comuns dos apontamentos
      select id into v_res from resources where iniflex_code = (r ->> 'recurso') limit 1;
      if v_res is null then
        v_skip := v_skip + 1;
        v_warn := v_warn || jsonb_build_object('motivo', 'recurso não cadastrado', 'recurso', r ->> 'recurso', 'chave', v_key);
        update iniflex_raw_records set target_status = 'ignorado: recurso ' || coalesce(r ->> 'recurso', '?') || ' não cadastrado'
          where command = p_command and empresa = p_empresa and record_key = v_key;
        continue;
      end if;

      v_ini := iniflex_ts(r ->> case when p_command = 'EXP_AP_PERDA_V1' then 'data_hora' else 'data_hora_ini' end);
      v_fim := case when p_command = 'EXP_AP_PERDA_V1' then null else iniflex_ts(r ->> 'data_hora_fim') end;
      if v_ini is null then
        v_err := v_err + 1;
        v_warn := v_warn || jsonb_build_object('motivo', 'sem data/hora', 'chave', v_key);
        continue;
      end if;
      v_date := iniflex_local_date(v_ini);

      -- datas já carregadas pela planilha (RPCP622/RPCP019): não duplicar
      if exists (select 1 from production_events where source = 'iniflex_report' and production_date = v_date) then
        v_skip := v_skip + 1;
        update iniflex_raw_records set target_status = 'ignorado: data coberta pela planilha'
          where command = p_command and empresa = p_empresa and record_key = v_key;
        continue;
      end if;

      select id into v_step from process_steps where code = (r ->> 'etapa') limit 1;

      v_prod := null;
      if coalesce(r ->> 'produto', '') <> '' then
        select id into v_prod from products
          where sku = (r ->> 'produto') || coalesce('-' || nullif(r ->> 'versao', ''), '') limit 1;
        if v_prod is null then
          -- produto ainda não cadastrado: cria com o próprio código (sem inventar descrição)
          insert into products (id, sku, name, category, unit_of_measure)
          values ('prod-api-' || substr(md5((r ->> 'produto') || coalesce('-' || nullif(r ->> 'versao', ''), '')), 1, 10),
                  (r ->> 'produto') || coalesce('-' || nullif(r ->> 'versao', ''), ''),
                  'Iniflex ' || (r ->> 'produto') || coalesce('-' || nullif(r ->> 'versao', ''), ''),
                  'Sem cadastro (Iniflex API)', coalesce(lower(nullif(r ->> 'unidade', '')), 'kg'))
          on conflict (sku) do nothing;
          select id into v_prod from products
            where sku = (r ->> 'produto') || coalesce('-' || nullif(r ->> 'versao', ''), '') limit 1;
          v_warn := v_warn || jsonb_build_object('motivo', 'produto criado sem descrição', 'sku', (r ->> 'produto') || coalesce('-' || nullif(r ->> 'versao', ''), ''));
        end if;
      end if;

      v_order := null;
      if coalesce(r ->> 'op', '') not in ('', '0') then
        select id into v_order from production_orders where order_number = (r ->> 'op')
          order by (source = 'iniflex_api') desc limit 1;
        if v_order is null then
          insert into production_orders (order_number, product_id, source, resource_id)
          values (r ->> 'op', v_prod, 'iniflex_api', v_res)
          on conflict (source, order_number) do nothing
          returning id into v_order;
          if v_order is null then
            select id into v_order from production_orders where source = 'iniflex_api' and order_number = (r ->> 'op');
          end if;
        end if;
      end if;

      if p_command = 'EXP_AP_PRODUCAO_V1' then
        insert into production_events (id, resource_id, step_id, product_id, order_id, shift_id, operator_name,
          production_date, started_at, ended_at, worked_minutes, quantity, unit, net_weight_kg, source, source_ref)
        values ('pev-api-' || substr(md5(v_ref), 1, 16), v_res, v_step, v_prod, v_order, null,
          nullif(btrim(r ->> 'nome_operador'), ''), v_date, v_ini, v_fim,
          case when v_fim is not null and v_fim >= v_ini then round(extract(epoch from (v_fim - v_ini)) / 60.0, 2) end,
          coalesce(iniflex_num(r -> 'quantidade'), 0), coalesce(lower(nullif(r ->> 'unidade', '')), 'un'),
          iniflex_num(r -> 'peso'), 'iniflex_api', v_ref)
        on conflict (source, source_ref) do update set
          resource_id = excluded.resource_id, step_id = excluded.step_id, product_id = excluded.product_id,
          order_id = excluded.order_id, operator_name = excluded.operator_name,
          production_date = excluded.production_date, started_at = excluded.started_at, ended_at = excluded.ended_at,
          worked_minutes = excluded.worked_minutes, quantity = excluded.quantity, unit = excluded.unit,
          net_weight_kg = excluded.net_weight_kg
        where (production_events.started_at, production_events.ended_at, production_events.quantity,
               production_events.net_weight_kg, production_events.resource_id, production_events.step_id,
               production_events.product_id, production_events.order_id, production_events.operator_name)
          is distinct from
              (excluded.started_at, excluded.ended_at, excluded.quantity, excluded.net_weight_kg,
               excluded.resource_id, excluded.step_id, excluded.product_id, excluded.order_id, excluded.operator_name)
        returning (xmax = 0) into v_inserted;

      elsif p_command = 'EXP_AP_PARADA_V1' then
        v_reason := null;
        if coalesce(r ->> 'motivo_parada', '') <> '' then
          select id into v_reason from downtime_reasons where code = 'INI-' || (r ->> 'motivo_parada');
          if v_reason is null then
            -- motivo ainda não sincronizado: regra aprovada → parada não explicada = não planejada
            insert into downtime_reasons (id, code, name, category, is_planned, active)
            values ('dr-ini-' || (r ->> 'motivo_parada'), 'INI-' || (r ->> 'motivo_parada'),
                    coalesce(nullif(btrim(r ->> 'desc_motivo_parada'), ''), 'Motivo ' || (r ->> 'motivo_parada') || ' (Iniflex)'),
                    null, false, true)
            on conflict (id) do nothing;
            v_reason := 'dr-ini-' || (r ->> 'motivo_parada');
          end if;
        end if;
        insert into downtime_records (id, resource_id, reason, reason_id, duration_minutes, description,
          production_date, started_at, ended_at, order_id, source, source_ref, status, recorded_by)
        values ('dt-api-' || substr(md5(v_ref), 1, 16), v_res,
          coalesce(nullif(btrim(r ->> 'desc_motivo_parada'), ''), 'Parada apontada no Iniflex'),
          coalesce(v_reason, 'dr-ini-sem-motivo'),
          case when v_fim is not null and v_fim >= v_ini then round(extract(epoch from (v_fim - v_ini)) / 60.0)::int else 0 end,
          nullif(btrim(r ->> 'justificativa'), ''),
          v_date, v_ini, v_fim, v_order, 'iniflex_api', v_ref,
          case when v_fim is null then 'open' else 'closed' end, null)
        on conflict (source, source_ref) where source_ref is not null do update set
          resource_id = excluded.resource_id, reason = excluded.reason, reason_id = excluded.reason_id,
          duration_minutes = excluded.duration_minutes, description = excluded.description,
          production_date = excluded.production_date, started_at = excluded.started_at,
          ended_at = excluded.ended_at, order_id = excluded.order_id, status = excluded.status
        where (downtime_records.started_at, downtime_records.ended_at, downtime_records.reason_id,
               downtime_records.description, downtime_records.resource_id)
          is distinct from
              (excluded.started_at, excluded.ended_at, excluded.reason_id, excluded.description, excluded.resource_id)
        returning (xmax = 0) into v_inserted;

      else -- EXP_AP_PERDA_V1
        v_reason := null;
        if coalesce(r ->> 'motivo_perda', '') <> '' then
          insert into loss_reasons (id, code, name, category, active)
          values ('lr-ini-' || (r ->> 'motivo_perda'), 'INI-' || (r ->> 'motivo_perda'),
                  coalesce(nullif(btrim(r ->> 'desc_motivo_perda'), ''), 'Motivo ' || (r ->> 'motivo_perda') || ' (Iniflex)'),
                  nullif(btrim(r ->> 'desc_tipo_perda'), ''), true)
          on conflict (id) do update set name = excluded.name, category = excluded.category, updated_at = now();
          v_reason := 'lr-ini-' || (r ->> 'motivo_perda');
        end if;
        insert into loss_events (id, resource_id, order_id, product_id, reason_id, production_date,
          quantity, unit, weight_kg, source, source_ref, reason_text, notes, recorded_by)
        values ('lev-api-' || substr(md5(v_ref), 1, 16), v_res, v_order, v_prod, v_reason, v_date,
          iniflex_num(r -> 'quantidade'), lower(nullif(r ->> 'unidade', '')), iniflex_num(r -> 'peso'),
          'iniflex_api', v_ref,
          nullif(btrim(r ->> 'desc_motivo_perda'), ''),
          nullif(concat_ws(' · ', nullif(btrim(r ->> 'desc_tipo_perda'), ''),
                 case when coalesce(r ->> 'recurso_causa', '') not in ('', '0') and (r ->> 'recurso_causa') <> (r ->> 'recurso')
                      then 'causada pelo recurso ' || (r ->> 'recurso_causa') end), ''),
          null)
        on conflict (source, source_ref) do update set
          resource_id = excluded.resource_id, order_id = excluded.order_id, product_id = excluded.product_id,
          reason_id = excluded.reason_id, production_date = excluded.production_date,
          quantity = excluded.quantity, unit = excluded.unit, weight_kg = excluded.weight_kg,
          reason_text = excluded.reason_text, notes = excluded.notes
        where (loss_events.quantity, loss_events.weight_kg, loss_events.reason_id, loss_events.resource_id,
               loss_events.production_date, loss_events.product_id, loss_events.order_id)
          is distinct from
              (excluded.quantity, excluded.weight_kg, excluded.reason_id, excluded.resource_id,
               excluded.production_date, excluded.product_id, excluded.order_id)
        returning (xmax = 0) into v_inserted;
      end if;

      if v_inserted is null then v_dup := v_dup + 1;        -- já existia, sem mudança
      elsif v_inserted then v_ins := v_ins + 1;
      else v_upd := v_upd + 1; end if;

      update iniflex_raw_records set target_status = 'importado'
        where command = p_command and empresa = p_empresa and record_key = v_key;

    exception when others then
      v_err := v_err + 1;
      v_warn := v_warn || jsonb_build_object('motivo', SQLERRM, 'chave', v_key);
    end;
  end loop;

  -- apontamentos apagados no Iniflex (só quando a consulta do período foi completa)
  if p_remove_missing and p_period_start is not null and p_period_end is not null and v_err = 0
     and p_command <> 'EXP_MOTIVO_PARADA_V1' then
    if p_command = 'EXP_AP_PRODUCAO_V1' then
      delete from production_events where source = 'iniflex_api' and source_ref like 'AP|' || p_empresa || '|%'
        and production_date between p_period_start and p_period_end and not (source_ref = any (v_refs));
    elsif p_command = 'EXP_AP_PARADA_V1' then
      delete from downtime_records where source = 'iniflex_api' and source_ref like 'PA|' || p_empresa || '|%'
        and production_date between p_period_start and p_period_end and not (source_ref = any (v_refs));
    elsif p_command = 'EXP_AP_PERDA_V1' then
      delete from loss_events where source = 'iniflex_api' and source_ref like 'PE|' || p_empresa || '|%'
        and production_date between p_period_start and p_period_end and not (source_ref = any (v_refs));
    end if;
    get diagnostics v_removed = row_count;
  end if;

  v_status := case when v_err = 0 then 'success' when v_err < v_fetched then 'partial' else 'failed' end;
  update sync_runs set status = v_status, fetched_count = v_fetched, inserted_count = v_ins,
    updated_count = v_upd, duplicate_count = v_dup, skipped_count = v_skip, error_count = v_err,
    removed_count = v_removed,
    error_detail = case when jsonb_array_length(v_warn) > 0 then jsonb_build_object('avisos', v_warn) end,
    finished_at = now()
  where id = v_run;
  update integration_agents set last_seen_at = now(), last_status = v_status where id = p_agent_id;

  return jsonb_build_object('sync_run_id', v_run, 'status', v_status, 'recebidos', v_fetched,
    'inseridos', v_ins, 'atualizados', v_upd, 'sem_mudanca', v_dup, 'ignorados', v_skip,
    'erros', v_err, 'removidos', v_removed, 'avisos', v_warn);
end $$;

-- Motivo padrão para parada sem motivo vinda da API
insert into public.downtime_reasons (id, code, name, category, is_planned, active)
values ('dr-ini-sem-motivo', 'INI-SEM-MOTIVO', 'Parada sem motivo informado (Iniflex API)', 'Não informado', false, true)
on conflict do nothing;

-- Só o agente (via segredo) chama estas funções; helpers não ficam expostos.
revoke all on function public.iniflex_ingest(text, text, text, integer, date, date, jsonb, boolean) from public;
revoke all on function public.iniflex_log_run(text, text, text, text, date, date, jsonb) from public;
revoke all on function public.iniflex_agent_auth(text, text) from public, anon, authenticated;
grant execute on function public.iniflex_ingest(text, text, text, integer, date, date, jsonb, boolean) to anon, authenticated;
grant execute on function public.iniflex_log_run(text, text, text, text, date, date, jsonb) to anon, authenticated;

commit;
