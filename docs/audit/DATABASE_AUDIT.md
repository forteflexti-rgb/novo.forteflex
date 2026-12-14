# AUDITORIA DE BANCO DE DADOS (`DATABASE_AUDIT.md`)

**Data da Auditoria:** 2026-12-14  
**Projeto Supabase:** `hnvstowiivzvbqaekhxo` (`https://hnvstowiivzvbqaekhxo.supabase.co`)

## 1. Inventário de Migrations (`supabase/schema.sql` + 26 migrations)
- **Base (`schema.sql`):** 9 tabelas iniciais (`sectors`, `profiles`, `production_lines`, `products`, `shifts`, `production_records`, `downtime_records`, `production_goals`, `import_batches`, além de `service_orders`).
- **Fase 2 (`20261126_*`):** Estrutura IROG (`plants`, `process_steps`, `resources`, `resource_lines`, `work_calendars`, `calendar_exceptions`, `resource_standards`, `downtime_reasons`, `loss_reasons`, `production_orders`, `production_events`, `loss_events`, `irog_results`, `alert_rules`, `alert_events`, `sync_runs`, `audit_log`), precisão decimal (`numeric(15,3)`), calendário aprovado, padrões provisórios P90.
- **Fase 3 (`20261201_*`):** Agente Iniflex (`integration_agents`, `iniflex_raw_records`), `product_iniflex_keys`, reconstrução diária (`iniflex_rebuild_records`), operadores em `loss_events` (`machine_operator_name`).
- **Fase 4 (`20261202_*` a `20261209b_*`):**
  - `20261202_fase4a_ieo_extrusora.sql`: `operator_shift_schedules`, `production_order_operations`, `loss_reasons.counts_for_operator`.
  - `20261203_fase4b_uniao_tempo_production_records.sql`: `iniflex_union_minutes` + atualização de `iniflex_rebuild_records`.
  - `20261203_outubro_planilha_substituida.sql`: transição de Outubro da planilha (`iniflex_report_substituido`) para API.
  - `20261203_fabrica_parada_dias_sem_apontamento.sql`: registro de feriados/dias parados em `calendar_exceptions`.
  - `20261204_*` a `20261204f_*`: Módulo IA (`ai_reports`, `formula_goals`, views `ia_maquina_dia`, `ia_calendario_dia`, RPC `ia_consulta`).
  - `20261209_fase4c_calendario_101_1440.sql`: calendário da Extrusora 101 ajustado para `1.440 min/dia` (`501/430/509`).
  - `20261209b_fase4d_cliente_da_op.sql`: `iniflex_order_customers` + `customer_code`/`customer_name` em `production_orders`.

## 2. Views Existentes
- `public.ia_maquina_dia` (`security_invoker = true`) — agregação diária por máquina para consultas IA.
- `public.ia_calendario_dia` (`security_invoker = true`) — calendário diário passado e futuro (+60 dias).

## 3. Funções RPC Principais
- Segurança/RBAC: `is_admin()`, `current_app_role()`, `current_sector_id()`, `has_industrial_access()`, `can_read_sector()`, `can_use_ai_reports()`.
- Ingestão Iniflex: `iniflex_agent_auth()`, `iniflex_ingest()`, `iniflex_ingest_orders()`, `iniflex_log_run()`, `iniflex_refresh_records()`, `iniflex_rebuild_records()`, `iniflex_union_minutes()`, `iniflex_refresh_order_customers()`.
- IA: `ia_consulta(sql)` (`STABLE`, `SECURITY INVOKER`, timeout 8s, limite 300 linhas).
- Auditoria: `audit_row_change()` com triggers `trg_audit_*`.

## 4. Lacunas para Data Hub (Bronze / Silver / Gold)
- **Bronze:** Existe `iniflex_raw_records` para apontamentos/OPs, mas faltam tabelas/fontes para estoque, compras, faturamento, financeiro, custos e consumo de materiais.
- **Silver:** Existe normalização industrial (`production_events`, `loss_events`, `downtime_records`, `production_orders`), mas sem quarentena lógica formal e sem dimensões financeiras/comerciais.
- **Gold:** `irog_results` existe no schema, mas o cálculo atual roda em memória no frontend; `ia_maquina_dia` cobre apenas resumo diário de máquina.
