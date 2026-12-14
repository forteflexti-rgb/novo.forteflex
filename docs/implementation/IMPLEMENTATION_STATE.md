# ESTADO ATUAL DA IMPLEMENTAÇÃO (`IMPLEMENTATION_STATE.md`)

**Última atualização:** 2026-12-14  
**Branch:** `fase-4b-ieo` (11 commits à frente de `origin/fase-4b-ieo`)  
**Alterações locais pré-existentes preservadas:**
- `M supabase/migrations/20261202_fase4a_ieo_extrusora.sql`
- `A supabase/migrations/20261203_fase4b_uniao_tempo_production_records.sql`

## Fases Concluídas Localmente
- **FASE 00 — Auditoria Integral:** Documentos em `docs/audit/`.
- **FASE 01 — Matrizes de Cobertura:** Documentos em `docs/reference/`.
- **FASE 02 — Governança & Plano Mestre:** `CLAUDE.md` + `docs/implementation/*`.
- **FASE 03 — Design System & Tema Claro/Escuro:** `ThemeContext.tsx`, `EnterprisePrimitives.tsx`, suporte `html.dark` em `src/index.css`, botão de tema em `LayoutShell.tsx` e code-splitting por rota em `src/App.tsx`.
- **FASE 04 — Qualidade dos Dados (Quarentena Lógica):** `src/lib/analytics/dataQuality.ts`, `dataQuality.test.ts` e `DataQualityView.tsx`.
- **FASE 05 — Catálogo Central de Indicadores:** `src/lib/calculations/indicatorCatalog.ts`, `indicatorCatalog.test.ts` e `IndicatorDictionaryView.tsx`.
- **FASE 12/13 — Construtor de Dashboards (Seguro/Declarativo):** `DashboardBuilderView.tsx` (sem SQL/JS arbitrário).
- **FASE 14 — PCP & APS Analytics:** `src/lib/analytics/aps.ts`, `aps.test.ts` e `ApsPlanningView.tsx` (carga máquina, gargalos e simulação isolada).
- **FASE 15 — Inteligência Econômica:** `src/lib/analytics/economicImpact.ts`, `economicImpact.test.ts` e `EconomicIntelligenceView.tsx` (estimativas gerenciais explícitas).
- **FASE 07/17/19 — Hub MES, IoT & Segurança:** `PlatformHubView.tsx` (prontidão modular, adaptadores IoT somente leitura e controles de segurança).

## Fases Bloqueadas / Dependentes de Ação Externa
- **FASE 06 / 09 (Homologação Extrusora 101 e expansão `201/301/501/502`):** Depende de cadastro de metas em `production_goals` e homologação dos padrões nominais com a Engenharia.
- **FASE 11 (BI Comercial/Financeiro/Estoque/Compras/Logística):** Bloqueada até liberação/mapeamento dos respectivos endpoints na API Projedata/Iniflex.
- **FASE 17 (Coleta IoT real em campo):** Bloqueada por infraestrutura física (Ethernet/CLPs não inventariados nas máquinas).
- **FASE 21 (Publicação em Produção):** Aguarda revisão e autorização expressa para commit, push e migrations.
