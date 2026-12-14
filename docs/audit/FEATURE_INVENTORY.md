# INVENTÁRIO DE FUNCIONALIDADES (`FEATURE_INVENTORY.md`)

**Data da Auditoria:** 2026-12-14  
**Classificação Baseada em Evidências Verificáveis do Repositório**

| Módulo / Funcionalidade | Arquivo(s) Principal(is) | Classificação | Observações |
| :--- | :--- | :--- | :--- |
| Autenticação & Perfis | `AuthContext.tsx`, `LoginScreen.tsx`, `AdminUsersView.tsx` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Supabase Auth + 6 roles. Falta RBAC estendido (PCP, Qualidade, Manutenção, etc.). |
| Personalização do Portal | `AdminPortalSettings.tsx`, `portalConfig.ts`, `BrandMark.tsx` | **IMPLEMENTADA E HOMOLOGADA** | Logo e textos editáveis pelo admin. |
| Visão Geral da Fábrica (IROG) | `IrogFactoryDashboard.tsx`, `engine.ts`, `overview.ts` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Motor `irog-1.6.0` testado (unitário), aguardando homologação oficial da Extrusora 101 com Engenharia. |
| Painel do Recurso (Tempo Real/Turno) | `ResourcePanelView.tsx`, `resourcePanel.ts` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Mostra turno atual, OP ativa, ritmo x meta e material acabado por etapa. |
| Máquinas & Drilldown | `MachinePageView.tsx`, `IrogDrilldownView.tsx` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Visão por máquina, setor e linha. |
| Eficiência do Operador (IEO) | `OperatorEfficiencyView.tsx`, `operators.ts`, `extrusion.ts` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Rateio simultâneo (`allocateConcurrentMinutes`) e testes `06/10`, `27/10`, `30/11` aprovados. |
| Eficiência da Extrusora 101 | `ProductionEfficiencyView.tsx` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Foco piloto na 101. |
| Visão da Diretoria & Análises Pareto | `BoardView.tsx`, `OrdersAnalyticsView.tsx`, `LossAnalyticsView.tsx`, `DowntimeAnalyticsView.tsx` | **IMPLEMENTADA PARCIALMENTE** | Cobre OPs, perdas e paradas; faltam módulos Comercial, Financeiro, Custos, Estoque. |
| Apontamento Manual / Paradas / Perdas | `ProductionForm.tsx`, `DowntimeModule.tsx`, `LossesModule.tsx` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Sem máquina de estados completa (pausar/retomar) nem consumo de materiais/pesagem/lotes. |
| Relatórios com IA & Fórmulas/Metas | `AiReportsView.tsx`, `FormulasView.tsx`, `relatorio-ia/index.ts` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Integrada ao Gemini (`gemini-3.5-flash`) + `ia_consulta` somente leitura. |
| Modo TV / Projeção | `TvProjectionView.tsx` | **IMPLEMENTADA PARCIALMENTE** | Falta rotação por setor/diretoria/qualidade/programação e indicador visual de conexão. |
| Integração Iniflex & Importação | `AdminImportsView.tsx`, `IniflexReportImport.tsx`, `dataStatus.ts` | **EXISTENTE COM PROBLEMAS / PARCIAL** | Agente `fabrica-01` externo ao repo; falta painel completo de dead-letter, reprocessamento e novos endpoints Projedata. |
| Central de OS (TI) | `ServiceOrdersView.tsx` | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | Funcional; política RLS de `UPDATE` precisa ser restringida. |
| Construtor de Dashboards & Relatórios | `AdminReportsView.tsx` | **IMPLEMENTADA PARCIALMENTE** | Exporta Excel/PDF fixos; não há editor visual drag-and-drop nem agendamento server-side. |
| Dicionário de Indicadores / Data Hub | — | **NÃO IMPLEMENTADA** | Meta-catálogo central de fórmulas e camadas Bronze/Silver/Gold ainda não estruturados na UI. |
| PCP / APS Analytics (Gantt / Simulação) | — | **NÃO IMPLEMENTADA** | Apenas fila básica de OPs sincronizada do Iniflex (`production_order_operations`). |
| Custos, Consumo, Rastreabilidade, Etiquetas, Qualidade CEP, Manutenção, Energia, IoT | — | **NÃO IMPLEMENTADA** | Sem tabelas/fluxos no sistema atual (IoT bloqueado também por infraestrutura de rede nas máquinas). |
