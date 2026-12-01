-- =============================================================================
-- Fase 3b — Correspondência de produtos Iniflex (código/versão) e ajustes da
-- ingestão após o primeiro contato com a API real (01/12/2026).
--
-- Validações feitas com outubro/2026 (API × planilha RPCP622):
--  * peso líquido = peso − peso_tara (201, 301, 502 batem ao centavo);
--  * produtos dos apontamentos vêm como produto + versão; o catálogo
--    (EXP_PRODUTOS_V1) usa 'produto/versão'. 78 combinações ligadas aos
--    produtos já cadastrados através das OPs de outubro, sem conflitos.
-- ADITIVA: não altera nomes nem códigos de produtos existentes.
-- =============================================================================
begin;

create table if not exists public.product_iniflex_keys (
  iniflex_key text primary key,          -- 'produto/versão', ex.: '100314/1'
  product_id text not null references public.products(id) on delete cascade,
  origin text not null,                  -- como a ligação foi feita
  created_at timestamptz not null default now()
);
create index if not exists idx_pik_product on public.product_iniflex_keys(product_id);
alter table public.product_iniflex_keys enable row level security;
drop policy if exists "irog_read_pik" on public.product_iniflex_keys;
create policy "irog_read_pik" on public.product_iniflex_keys for select using (auth.role() = 'authenticated');
drop policy if exists "irog_admin_pik" on public.product_iniflex_keys;
create policy "irog_admin_pik" on public.product_iniflex_keys for all using (public.is_admin());

-- Produto do IROG para um apontamento: correspondência → OP já ligada → cria.
create or replace function public.iniflex_product_for(p_produto text, p_versao text, p_op text, p_unidade text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_key text := p_produto || '/' || coalesce(nullif(p_versao, ''), '0');
  v_sku text := p_produto || '-' || coalesce(nullif(p_versao, ''), '0');
  v_id text;
begin
  if coalesce(p_produto, '') = '' then return null; end if;

  select product_id into v_id from product_iniflex_keys where iniflex_key = v_key;
  if v_id is not null then return v_id; end if;

  -- aprende pela OP já cadastrada (planilha) com produto definido
  if coalesce(p_op, '') <> '' then
    select o.product_id into v_id from production_orders o
      where o.order_number = p_op and o.product_id is not null
      order by (o.source = 'iniflex_report') desc limit 1;
    if v_id is not null then
      insert into product_iniflex_keys (iniflex_key, product_id, origin)
      values (v_key, v_id, 'OP ' || p_op) on conflict do nothing;
      return v_id;
    end if;
  end if;

  select id into v_id from products where sku = v_sku;
  if v_id is null then
    -- nome provisório = código; EXP_PRODUTOS_V1 substitui pela descrição do Iniflex
    insert into products (id, sku, name, category, unit_of_measure)
    values ('prod-api-' || substr(md5(v_key), 1, 10), v_sku, 'Iniflex ' || v_key,
            'Sem cadastro (Iniflex API)', coalesce(lower(nullif(p_unidade, '')), 'kg'))
    on conflict (sku) do nothing;
    select id into v_id from products where sku = v_sku;
  end if;
  insert into product_iniflex_keys (iniflex_key, product_id, origin)
  values (v_key, v_id, 'criado pela API') on conflict do nothing;
  return v_id;
end $$;
revoke all on function public.iniflex_product_for(text, text, text, text) from public, anon, authenticated;

-- Correspondências aprendidas com as OPs de outubro/2026 (78, sem conflito)
insert into public.product_iniflex_keys (iniflex_key, product_id, origin) values
  ('100109/6', 'prod-frij-01', 'OP outubro/2026'),
  ('100314/6', 'prod-mon-02', 'OP outubro/2026'),
  ('100314/1', 'prod-mon-01', 'OP outubro/2026'),
  ('100063/1', 'prod-prm-01', 'OP outubro/2026'),
  ('100257/4', 'prod-mey-01', 'OP outubro/2026'),
  ('100210/1', 'prod-max-01', 'OP outubro/2026'),
  ('100314/4', 'prod-mon-03', 'OP outubro/2026'),
  ('100336/3', 'prod-arc-04', 'OP outubro/2026'),
  ('100336/2', 'prod-arc-03', 'OP outubro/2026'),
  ('100336/1', 'prod-arc-01', 'OP outubro/2026'),
  ('100336/4', 'prod-arc-02', 'OP outubro/2026'),
  ('100314/5', 'prod-mon-04', 'OP outubro/2026'),
  ('100219/5', 'prod-est-01', 'OP outubro/2026'),
  ('100219/4', 'prod-est-02', 'OP outubro/2026'),
  ('100006/2', 'prod-csf-01', 'OP outubro/2026'),
  ('100375/4', 'prod-gir-01', 'OP outubro/2026'),
  ('100120/14', 'prod-emb-01', 'OP outubro/2026'),
  ('100283/1', 'prod-tct-01', 'OP outubro/2026'),
  ('100202/1', 'prod-etp-01', 'OP outubro/2026'),
  ('100120/6', 'prod-emb-02', 'OP outubro/2026'),
  ('100193/11', 'prod-b2p-01', 'OP outubro/2026'),
  ('100215/1', 'prod-lua-01', 'OP outubro/2026'),
  ('100021/9', 'prod-nev-01', 'OP outubro/2026'),
  ('100225/4', 'prod-ini-36271b84', 'OP outubro/2026'),
  ('100225/3', 'prod-ini-7db5cfbe', 'OP outubro/2026'),
  ('100382/2', 'prod-dma-02', 'OP outubro/2026'),
  ('100353/1', 'prod-hyd-01', 'OP outubro/2026'),
  ('100161/1', 'prod-nor-01', 'OP outubro/2026'),
  ('100315/1', 'prod-bos-01', 'OP outubro/2026'),
  ('100231/2', 'prod-mix-01', 'OP outubro/2026'),
  ('100382/3', 'prod-dma-03', 'OP outubro/2026'),
  ('100382/1', 'prod-dma-01', 'OP outubro/2026'),
  ('100308/6', 'prod-tam-01', 'OP outubro/2026'),
  ('100014/6', 'prod-imp-01', 'OP outubro/2026'),
  ('100025/1', 'prod-ton-02', 'OP outubro/2026'),
  ('100202/7', 'prod-etp-03', 'OP outubro/2026'),
  ('100202/6', 'prod-etp-02', 'OP outubro/2026'),
  ('100025/2', 'prod-ton-01', 'OP outubro/2026'),
  ('100223/5', 'prod-lsg-01', 'OP outubro/2026'),
  ('100269/3', 'prod-rea-02', 'OP outubro/2026'),
  ('100308/11', 'prod-tam-02', 'OP outubro/2026'),
  ('100269/1', 'prod-rea-03', 'OP outubro/2026'),
  ('100008/9', 'prod-per-01', 'OP outubro/2026'),
  ('100269/2', 'prod-rea-01', 'OP outubro/2026'),
  ('100193/13', 'prod-b2p-02', 'OP outubro/2026'),
  ('100231/5', 'prod-mix-02', 'OP outubro/2026'),
  ('100223/2', 'prod-lsg-02', 'OP outubro/2026'),
  ('100161/2', 'prod-nor-02', 'OP outubro/2026'),
  ('100008/16', 'prod-per-03', 'OP outubro/2026'),
  ('100146/11', 'prod-iso-02', 'OP outubro/2026'),
  ('100008/20', 'prod-per-02', 'OP outubro/2026'),
  ('100146/3', 'prod-iso-03', 'OP outubro/2026'),
  ('100146/13', 'prod-iso-01', 'OP outubro/2026'),
  ('100146/10', 'prod-iso-04', 'OP outubro/2026'),
  ('100238/6', 'prod-frl-01', 'OP outubro/2026'),
  ('100344/5', 'prod-sab-01', 'OP outubro/2026'),
  ('100335/1', 'prod-ros-01', 'OP outubro/2026'),
  ('100193/4', 'prod-b2p-03', 'OP outubro/2026'),
  ('100218/1', 'prod-tup-01', 'OP outubro/2026'),
  ('100185/3', 'prod-fla-01', 'OP outubro/2026'),
  ('100276/2', 'prod-nat-01', 'OP outubro/2026'),
  ('100276/1', 'prod-nat-02', 'OP outubro/2026'),
  ('100276/3', 'prod-nat-03', 'OP outubro/2026'),
  ('100276/5', 'prod-nat-04', 'OP outubro/2026'),
  ('100080/2', 'prod-ata-01', 'OP outubro/2026'),
  ('100238/7', 'prod-frl-03', 'OP outubro/2026'),
  ('100238/8', 'prod-frl-02', 'OP outubro/2026'),
  ('100238/9', 'prod-frl-05', 'OP outubro/2026'),
  ('100202/3', 'prod-etp-04', 'OP outubro/2026'),
  ('100238/5', 'prod-frl-04', 'OP outubro/2026'),
  ('100011/1', 'prod-imp-03', 'OP outubro/2026'),
  ('100011/2', 'prod-imp-04', 'OP outubro/2026'),
  ('100062/24', 'prod-prm-02', 'OP outubro/2026'),
  ('100062/18', 'prod-prm-03', 'OP outubro/2026'),
  ('100210/2', 'prod-ini-a627daf5', 'OP outubro/2026'),
  ('100308/10', 'prod-tam-03', 'OP outubro/2026'),
  ('100014/16', 'prod-imp-02', 'OP outubro/2026'),
  ('100215/4', 'prod-ini-ad1e0cfd', 'OP outubro/2026')
on conflict do nothing;

-- Ingestão revisada: produtos via correspondência, peso líquido = peso − tara,
-- comando EXP_PRODUTOS_V1 (catálogo) para dar nome aos produtos novos.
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
          coalesce(iniflex_num(r -> 'quantidade'), 0), coalesce(lower(nullif(r ->> 'unidade', '')), 'un'),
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

commit;
