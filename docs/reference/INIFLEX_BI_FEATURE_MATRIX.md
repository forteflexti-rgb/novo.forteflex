# MATRIZ DE COBERTURA — INIFLEX BI (`INIFLEX_BI_FEATURE_MATRIX.md`)

**Data:** 2026-12-14  
**Regra Metodológica:** Documentação pública da Projedata não garante equivalência integral. Módulos corporativos sem fonte integrada do ERP estão marcados como bloqueados por dados.

| Área de BI | Indicadores / Análises Esperadas | Situação no ForteFlex | Fonte Atual | Status |
| :--- | :--- | :--- | :--- | :--- |
| **BI Industrial** | Produção diária/mensal, IROG, IEO, paradas, perdas, Pareto, OP, material acabado | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | `production_events`, `loss_events`, `downtime_records`, `finishedGoods.ts` | Piloto em validação na Extrusora 101 |
| **BI Executivo (Diretoria)** | Produção consolidada, aderência de OPs, perdas, metas (`BoardView.tsx`), relatórios IA | **IMPLEMENTADA PARCIALMENTE** | `board.ts`, `orders.ts`, `relatorio-ia` | Faltam faturamento, margem, custos, estoque e inadimplência |
| **BI Comercial** | Vendas, pedidos, carteira, clientes, vendedores, curva ABC, ticket médio | **NÃO IMPLEMENTADA** | Apenas `customer_code` e `customer_name` via `EXP_PEDIDO_V1` | **Bloqueada por dados** (sem ingestão de pedidos/itens/preços/NF) |
| **BI Financeiro** | Contas a receber/pagar, fluxo de caixa, aging, inadimplência | **NÃO IMPLEMENTADA** | — | **Bloqueada por dados** |
| **BI de Custos** | Custo por kg, MP, MOD, energia, máquina, custo de refugo/parada, margem | **NÃO IMPLEMENTADA** | — | **Bloqueada por dados e definição contábil** |
| **BI de Estoque** | Saldo, giro, cobertura, ruptura, estoque mínimo/máximo, lotes | **NÃO IMPLEMENTADA** | — | **Bloqueada por dados** |
| **BI de Compras** | Compras por fornecedor, evolução de preços, lead time | **NÃO IMPLEMENTADA** | — | **Bloqueada por dados** |
| **BI de Logística** | Expedições, entregas, OTIF, fretes, devoluções | **NÃO IMPLEMENTADA** | — | **Bloqueada por dados** |
| **BI de Qualidade** | Índice de perdas, Pareto, não conformidades, custo da não qualidade | **IMPLEMENTADA PARCIALMENTE** | `LossAnalyticsView.tsx` | Cobre perdas/Pareto; falta não conformidade, devolução e custo |
| **BI de Pessoas** | Horas-homem, eficiência operacional, desempenho por turno/equipe | **IMPLEMENTADA PARCIALMENTE** | `OperatorEfficiencyView.tsx` | Faltam metas e turnos configurados para máquinas além da 101 |
| **Construtor de Dashboards** | Editor drag-and-drop, datasets, medidas, drill-through | **NÃO IMPLEMENTADA** | — | Planejado para Fase 12 |
| **Construtor de Relatórios** | Relatórios salvos, Excel/PDF/CSV, agendamento server-side | **IMPLEMENTADA PARCIALMENTE** | `AdminReportsView.tsx`, `export.ts`, `AiReportsView.tsx` | Falta construtor dinâmico e agendamento sem navegador |
