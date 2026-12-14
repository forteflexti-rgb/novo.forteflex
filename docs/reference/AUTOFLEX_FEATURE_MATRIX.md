# MATRIZ DE COBERTURA — AUTOFLEX MES (`AUTOFLEX_FEATURE_MATRIX.md`)

**Data:** 2026-12-14  
**Regra Metodológica:** Nenhuma equivalência integral é declarada sem evidência documental oficial do Autoflex MES e homologação conjunta com a equipe industrial da ForteFlex.

| Módulo Autoflex (Referência) | Funcionalidade | Situação no ForteFlex | Arquivo(s) Atual(is) | Fonte de Dados | Status de Homologação |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Monitoramento de Máquina | Estado em tempo real, OP atual, ritmo x meta | **IMPLEMENTADA PARCIALMENTE** | `ResourcePanelView.tsx`, `MachineCard.tsx`, `resourcePanel.ts` | `production_events`, `production_order_operations`, `downtime_records` | **Pendente de homologação** (depende de latência de 20 min do agente; sem CLP/Ethernet) |
| Apontamento de Produção | Iniciar, pausar, retomar, encerrar OP/bobina | **IMPLEMENTADA PARCIALMENTE** | `ProductionForm.tsx` | `production_records` | **Pendente de homologação** (sem máquina de estados completa pausar/retomar) |
| Apontamento de Paradas | Abertura/fechamento de paradas, motivo planejado/não planejado | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | `DowntimeModule.tsx`, `supabaseApi.ts` | `downtime_records`, `downtime_reasons` | **Pendente de homologação** |
| Apontamento de Perdas / Refugo | Registro de perda por motivo, peso e operador | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | `LossesModule.tsx`, `supabaseApi.ts` | `loss_events`, `loss_reasons` | **Pendente de homologação** |
| IROG / OEE / Disponibilidade / Performance / Qualidade | Cálculo D×P×Q com memória de cálculo e pendências | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | `engine.ts`, `overview.ts`, `IrogCalculationMemoryModal.tsx` | `production_events`, `work_calendars`, `resource_standards` | **Pendente de homologação** (Extrusora 101 piloto; padrões provisórios P90 em revisão) |
| Eficiência do Operador (IEO) | Desempenho, aproveitamento de turno e qualidade por operador | **IMPLEMENTADA SEM HOMOLOGAÇÃO** | `operators.ts`, `extrusion.ts`, `OperatorEfficiencyView.tsx` | `production_events`, `operator_shift_schedules`, `loss_events` | **Pendente de homologação** (apenas Extrusora 101 possui turnos dedicados) |
| Gestão de Setups (SMED) | Início/fim de setup, produto anterior/seguinte, análise SMED | **NÃO IMPLEMENTADA** | — | Apenas `setup_minutes` em `production_order_operations` e flag `counts_for_operator` | **Pendente de documentação e implementação** |
| Consumo de Materiais / Lotes | Apontamento de matéria-prima, lote, balanço de massa | **NÃO IMPLEMENTADA** | — | Sem tabela/API integrada | **Bloqueada por dados e documentação** |
| Pesagem Integrada | Balança serial/TCP, peso bruto, tara, líquido | **NÃO IMPLEMENTADA** | — | Campo `peso_tara` já tratado na ingestão `EXP_AP_PRODUCAO_V1` | **Bloqueada por infraestrutura** |
| Rastreabilidade & Etiquetas | Genealogia direta/reversa, QR Code/código de barras | **NÃO IMPLEMENTADA** | — | — | **Pendente de definição MES vs ERP** |
| Qualidade Industrial (CEP) | Inspeções, não conformidades, cartas de controle, Cp/Cpk | **NÃO IMPLEMENTADA** | — | — | **Pendente de especificação** |
| Manutenção Industrial | MTBF, MTTR, disponibilidade técnica, preventiva/corretiva | **NÃO IMPLEMENTADA** | — | — | **Pendente de especificação** |
| Energia & IoT | kWh/kg, CLPs (OPC UA / Modbus / MQTT) | **NÃO IMPLEMENTADA** | — | — | **Bloqueada por infraestrutura** (máquinas sem Ethernet confirmada) |
