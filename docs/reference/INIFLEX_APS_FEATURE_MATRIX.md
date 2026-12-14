# MATRIZ DE COBERTURA — INIFLEX APS / PCP (`INIFLEX_APS_FEATURE_MATRIX.md`)

**Data:** 2026-12-14

| Capacidade PCP / APS | Situação no ForteFlex | Evidência no Repositório | Lacuna / Bloqueio |
| :--- | :--- | :--- | :--- |
| Lista e status de OPs | **IMPLEMENTADA PARCIALMENTE** | `OrdersAnalyticsView.tsx`, `production_orders`, `production_order_operations` | Sincronizada por `EXP_ORDEM_PRODUCAO_V1`; falta visão de fila interativa por máquina |
| Aderência ao programado | **IMPLEMENTADA PARCIALMENTE** | `board.ts` (`planned_end` vs realizado) | Falta comparação completa por etapa e recurso |
| Gantt por recurso | **NÃO IMPLEMENTADA** | — | Necessita componente visual de linha do tempo com `scheduled_start`/`scheduled_end` |
| Carga máquina & Capacidade disponível | **NÃO IMPLEMENTADA** | `ia_calendario_dia` já calcula minutos futuros (+60 dias) | Falta cruzar carga de `production_order_operations` contra `ia_calendario_dia` |
| Gargalos & Sequenciamento analítico | **NÃO IMPLEMENTADA** | — | Falta motor de análise de capacidade finita/infinita |
| Simulação de cenários (sem alterar Iniflex) | **NÃO IMPLEMENTADA** | — | Exige camada isolada de simulação |
