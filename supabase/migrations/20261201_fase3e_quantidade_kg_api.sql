-- =============================================================================
-- Fase 3e — Quantidade em KG = peso líquido também nos dados da API
--
-- Regra já aprovada em 26/11/2026 (docs/irog-metodologia.md): "Em KG com quantidade 0,
-- quantidade = peso líquido"; nas demais máquinas em KG a quantidade do RPCP622 era o peso.
-- A API devolve quantidade 0 na 201 e quantidade ARREDONDADA nas demais (294 × 294,2 kg).
-- 1. ingestão: em KG, quantidade = peso − tara;
-- 2. corrige os apontamentos já gravados;
-- 3. refaz os padrões provisórios Out–Nov/2026 da fase 3d com as quantidades corretas
--    (os da 201 tinham caído no P90 da etapa por falta de quantidade).
-- =============================================================================
begin;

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

  if p_command not in ('EXP_AP_PRODUCAO_V1', 'EXP_AP_PARADA_V1', 'EXP_AP_PERDA_V1', 'EXP_MOTIVO_PARADA_V1', 'EXP_PRODUTOS_V1') then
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
    when 'EXP_PRODUTOS_V1' then 'PR'
    else 'MP' end;

  for r in select value from jsonb_array_elements(p_records) loop
    v_fetched := v_fetched + 1;
    v_inserted := null;
    begin
      v_key := coalesce(r ->> case p_command when 'EXP_MOTIVO_PARADA_V1' then 'motivo' when 'EXP_PRODUTOS_V1' then 'produto' else 'sequencial' end, '');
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

      -- catálogo de produtos → só dá nome aos produtos criados pela API (os já cadastrados não são renomeados)
      if p_command = 'EXP_PRODUTOS_V1' then
        update products p set
          name = coalesce(nullif(btrim(r ->> 'desc_completa_item'), ''), p.name),
          category = coalesce(nullif(btrim(r ->> 'desc_grupo'), ''), nullif(btrim(r ->> 'desc_tipo_item'), ''), p.category),
          unit_of_measure = coalesce(lower(nullif(btrim(r ->> 'codigo_unidade'), '')), p.unit_of_measure)
        from product_iniflex_keys k
        where k.iniflex_key = v_key and k.product_id = p.id and p.id like 'prod-api-%'
          and (p.name, p.category, p.unit_of_measure) is distinct from
              (coalesce(nullif(btrim(r ->> 'desc_completa_item'), ''), p.name),
               coalesce(nullif(btrim(r ->> 'desc_grupo'), ''), nullif(btrim(r ->> 'desc_tipo_item'), ''), p.category),
               coalesce(lower(nullif(btrim(r ->> 'codigo_unidade'), '')), p.unit_of_measure));
        if found then v_upd := v_upd + 1; else v_dup := v_dup + 1; end if;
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

      v_prod := iniflex_product_for(r ->> 'produto', r ->> 'versao', r ->> 'op', r ->> 'unidade');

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
          -- em KG a quantidade é o peso líquido (regra aprovada; a 201 aponta quantidade 0)
          case when lower(coalesce(r ->> 'unidade', '')) = 'kg'
                    and coalesce(iniflex_num(r -> 'peso'), 0) - coalesce(iniflex_num(r -> 'peso_tara'), 0) > 0
               then iniflex_num(r -> 'peso') - coalesce(iniflex_num(r -> 'peso_tara'), 0)
               else coalesce(iniflex_num(r -> 'quantidade'), 0) end,
          coalesce(lower(nullif(r ->> 'unidade', '')), 'un'),
          iniflex_num(r -> 'peso') - coalesce(iniflex_num(r -> 'peso_tara'), 0), 'iniflex_api', v_ref)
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

update public.production_events set quantity = net_weight_kg
where source = 'iniflex_api' and unit = 'kg' and net_weight_kg > 0 and quantity is distinct from net_weight_kg;

delete from public.resource_standards where source like '%Iniflex Out–Nov/2026';
insert into public.resource_standards (resource_id, product_id, step_id, standard_type, value, unit, valid_from, source, notes) values
  ('res-502', 'prod-frl-02', 'stp-50', 'rate_per_hour', 1.3709, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-prm-03', 'stp-50', 'rate_per_hour', 1.2632, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-hyd-01', 'stp-10', 'rate_per_hour', 1066, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-b638fa118c', 'stp-10', 'rate_per_hour', 1012.8, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-a8775157c8', 'stp-10', 'rate_per_hour', 1121.8378, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-imp-02', 'stp-50', 'rate_per_hour', 7.215, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-ini-a627daf5', 'stp-20', 'rate_per_hour', 86.2854, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-tam-03', 'stp-50', 'rate_per_hour', 3.7795, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-etp-04', 'stp-20', 'rate_per_hour', 114.2127, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-prm-02', 'stp-50', 'rate_per_hour', 6.5314, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-b638fa118c', 'stp-20', 'rate_per_hour', 152.9032, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-ini-ad1e0cfd', 'stp-50', 'rate_per_hour', 6.101, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-ini-a627daf5', 'stp-50', 'rate_per_hour', 7.6114, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-api-b638fa118c', 'stp-30', 'rate_per_hour', 48.7579, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-etp-04', 'stp-50', 'rate_per_hour', 7.834, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 4 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-fcf6f239ce', 'stp-10', 'rate_per_hour', 2416, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-d6f48b8311', 'stp-10', 'rate_per_hour', 1706, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-162af2af1f', 'stp-10', 'rate_per_hour', 2638.689, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 8 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-fcf6f239ce', 'stp-50', 'rate_per_hour', 38.1071, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-imp-04', 'stp-20', 'rate_per_hour', 115.9172, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-70aa467386', 'stp-10', 'rate_per_hour', 2036.05, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-5b8752b5e1', 'stp-10', 'rate_per_hour', 2548.4211, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-imp-04', 'stp-30', 'rate_per_hour', 99.6615, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-a8775157c8', 'stp-20', 'rate_per_hour', 161.5091, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-d6f48b8311', 'stp-50', 'rate_per_hour', 2.8696, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-tam-01', 'stp-10', 'rate_per_hour', 3043.4118, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-1c286cb3b5', 'stp-10', 'rate_per_hour', 1763.3684, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-a8775157c8', 'stp-50', 'rate_per_hour', 2.5234, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-8c0dd2482a', 'stp-20', 'rate_per_hour', 54.6614, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-7f11254336', 'stp-10', 'rate_per_hour', 1653.668, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 6 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-70aa467386', 'stp-50', 'rate_per_hour', 3.9616, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-1d2f4e1f79', 'stp-10', 'rate_per_hour', 601.8221, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-api-8c0dd2482a', 'stp-30', 'rate_per_hour', 42.0364, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-c8072edf79', 'stp-10', 'rate_per_hour', 2094.8889, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-tup-01', 'stp-20', 'rate_per_hour', 88.4073, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-8c0dd2482a', 'stp-50', 'rate_per_hour', 7.1433, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 6 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-54eec309d5', 'stp-10', 'rate_per_hour', 2815, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-1d2f4e1f79', 'stp-50', 'rate_per_hour', 0.9938, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-api-6ac11e13f5', 'stp-30', 'rate_per_hour', 155.2154, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-1c286cb3b5', 'stp-50', 'rate_per_hour', 2.5714, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-tup-01', 'stp-30', 'rate_per_hour', 69.8211, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-54eec309d5', 'stp-20', 'rate_per_hour', 208.528, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-ba9bcfc6d8', 'stp-10', 'rate_per_hour', 5033.5955, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-2bf03f72a4', 'stp-10', 'rate_per_hour', 2854, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-7cdbc805b6', 'stp-10', 'rate_per_hour', 3128.5, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-7f38eb3fc8', 'stp-10', 'rate_per_hour', 4390.2, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-54eec309d5', 'stp-50', 'rate_per_hour', 1.8045, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-fa0353b3af', 'stp-10', 'rate_per_hour', 4454, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-bd65489d02', 'stp-10', 'rate_per_hour', 2400.4615, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-4a8b8b2fd4', 'stp-10', 'rate_per_hour', 4149.2727, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-9468d989ad', 'stp-10', 'rate_per_hour', 4793.3333, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-tup-01', 'stp-50', 'rate_per_hour', 4.7775, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-ba9bcfc6d8', 'stp-50', 'rate_per_hour', 21.9559, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-f0127970c9', 'stp-10', 'rate_per_hour', 4020.1875, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-7f38eb3fc8', 'stp-50', 'rate_per_hour', 3, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-7cdbc805b6', 'stp-50', 'rate_per_hour', 2.2222, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-fa0353b3af', 'stp-50', 'rate_per_hour', 2.3864, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-5d6457c0e9', 'stp-10', 'rate_per_hour', 1297.3558, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-9468d989ad', 'stp-50', 'rate_per_hour', 51.8438, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-a7132a4d22', 'stp-50', 'rate_per_hour', 43.1602, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-4a8b8b2fd4', 'stp-50', 'rate_per_hour', 4, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-2bf03f72a4', 'stp-50', 'rate_per_hour', 50.035, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-239ab0b42e', 'stp-10', 'rate_per_hour', 744, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-b0e3d62b99', 'stp-10', 'rate_per_hour', 3635.3333, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-5b8752b5e1', 'stp-20', 'rate_per_hour', 115.2734, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-f0127970c9', 'stp-50', 'rate_per_hour', 3.5272, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-5b8752b5e1', 'stp-50', 'rate_per_hour', 3.3031, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-632c04e2dc', 'stp-10', 'rate_per_hour', 2695.0725, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-840c355627', 'stp-10', 'rate_per_hour', 1980, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-cc0590b8d9', 'stp-10', 'rate_per_hour', 1698.8, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-07b5b17e45', 'stp-10', 'rate_per_hour', 2223.3944, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 4 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-c8072edf79', 'stp-20', 'rate_per_hour', 83.3538, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-c8072edf79', 'stp-50', 'rate_per_hour', 4.1846, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-306c25f173', 'stp-10', 'rate_per_hour', 1754.5852, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 6 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-4dde86eb70', 'stp-20', 'rate_per_hour', 79.2695, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-api-4dde86eb70', 'stp-30', 'rate_per_hour', 144.5333, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-4dde86eb70', 'stp-50', 'rate_per_hour', 3.7779, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-8d12b78b38', 'stp-10', 'rate_per_hour', 1794, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-b0e3d62b99', 'stp-20', 'rate_per_hour', 64.1065, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-b0e3d62b99', 'stp-50', 'rate_per_hour', 4.3186, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-162af2af1f', 'stp-20', 'rate_per_hour', 120.1677, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 13 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-239ab0b42e', 'stp-50', 'rate_per_hour', 115.08, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-840c355627', 'stp-50', 'rate_per_hour', 1.7325, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-37713ab337', 'stp-10', 'rate_per_hour', 871.1579, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-07b5b17e45', 'stp-50', 'rate_per_hour', 2.3443, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 4 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-301', 'prod-api-162af2af1f', 'stp-30', 'rate_per_hour', 153.3437, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-90ae4bfeb3', 'stp-10', 'rate_per_hour', 2369.5714, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-9da7594f7c', 'stp-10', 'rate_per_hour', 3259.5, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-cc0590b8d9', 'stp-50', 'rate_per_hour', 0.8741, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', 'prod-api-d0d1c57ad6', 'stp-50', 'rate_per_hour', 36.3301, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 4 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-929f94c16d', 'stp-10', 'rate_per_hour', 1528.32, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-632c04e2dc', 'stp-20', 'rate_per_hour', 79.7245, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-7f11254336', 'stp-50', 'rate_per_hour', 1.0248, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-929f94c16d', 'stp-50', 'rate_per_hour', 1.25, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-201', 'prod-api-7dd91e56c9', 'stp-20', 'rate_per_hour', 57.1518, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 2 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-0803b324b5', 'stp-10', 'rate_per_hour', 1785.6, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-306c25f173', 'stp-50', 'rate_per_hour', 2.9865, 'mil', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 3 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-f01850ef26', 'stp-10', 'rate_per_hour', 1280, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-6ac11e13f5', 'stp-10', 'rate_per_hour', 1168.4082, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-a7132a4d22', 'stp-10', 'rate_per_hour', 4264.0816, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-502', 'prod-api-bd65489d02', 'stp-50', 'rate_per_hour', 67.218, 'kg', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-4dde86eb70', 'stp-10', 'rate_per_hour', 1571.1702, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-d0d1c57ad6', 'stp-10', 'rate_per_hour', 2717.5556, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-101', 'prod-api-e561fa2af8', 'stp-10', 'rate_per_hour', 3502.7368, 'mt', '2026-10-01', 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026', 'Base: P90 de 1 apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos). Substituir pelo padrão oficial da engenharia.'),
  ('res-501', null, 'stp-50', 'rate_per_hour', 10.0801, 'mil', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 110 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.'),
  ('res-502', null, 'stp-50', 'rate_per_hour', 10.32, 'mil', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 177 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.'),
  ('res-301', null, 'stp-30', 'rate_per_hour', 150.9293, 'kg', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 32 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.'),
  ('res-201', null, 'stp-20', 'rate_per_hour', 265.6176, 'kg', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 242 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.'),
  ('res-101', null, 'stp-10', 'rate_per_hour', 4386.1954, 'mt', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 273 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.'),
  ('res-501', null, 'stp-50', 'rate_per_hour', 39.0289, 'kg', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 14 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.'),
  ('res-502', null, 'stp-50', 'rate_per_hour', 161.207, 'kg', '2026-10-01', 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026', 'Base: P90 de 16 apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio. Substituir pelo padrão oficial da engenharia.');

commit;
