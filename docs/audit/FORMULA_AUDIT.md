# AUDITORIA DE FÓRMULAS E CÁLCULOS (`FORMULA_AUDIT.md`)

**Data da Auditoria:** 2026-12-14  
**Versão do Motor IROG:** `irog-1.6.0` ([src/lib/irog/engine.ts](file:///c:/Desenvolvimento/novo.forteflex/src/lib/irog/engine.ts))

## 1. Motores Existentes e Validados (90/90 testes passando)
1. **IROG da Máquina (`engine.ts`, `overview.ts`):**
   - `Tempo programado = Calendário − Paradas programadas`
   - `Tempo de operação = Tempo programado − Paradas não programadas` (limitado à união dos intervalos apontados quando há janela; o restante vira `PARADA_NAO_APONTADA`).
   - `Disponibilidade = Tempo de operação ÷ Tempo programado`
   - `Performance = Tempo padrão produzido ÷ Tempo de operação` (sem teto artificial de 100%; acima de 100% gera alerta `PERFORMANCE_ACIMA_100`).
   - `Qualidade = (kg produzido − kg perdido) ÷ kg produzido` (`qualityBasis: 'weight'`).
   - `IROG = D × P × Q = Tempo padrão aprovado ÷ Tempo programado`.
   - **Consolidação:** Soma tempos/quantidades entre grãos, **nunca** média simples de percentuais.
   - **Pendências:** Dado ausente nunca vira zero; marca `status = 'pending'` com motivo explícito.
2. **IEO — Índice de Eficiência do Operador (`operators.ts`, `extrusion.ts`):**
   - `IEO = Desempenho × Aproveitamento do turno × Qualidade`
   - `allocateConcurrentMinutes`: rateia OPs simultâneas no mesmo recurso (`std_proportional` → `weight_proportional` → `equal_split`), mantendo soma física exata e sinalizando estimativas (`equal_split`).
   - Extrusora 101 usa turnos dedicados (`T1 06:00–14:21`, `T2 14:21–21:31`, `T3 21:31–06:00`) com meta dinâmica pela OP (`planned_weight_kg ÷ planned_minutes`, faixa `20..300 kg/h`).
3. **Painel do Recurso e Material Acabado (`resourcePanel.ts`, `finishedGoods.ts`, `opMeta.ts`):**
   - Turno atual, OP em andamento ("Ativo hh:mm:ss"), ritmo x meta, material acabado na última etapa do roteiro (`RPCP147`).

## 2. Problemas e Lacunas nos Cálculos
1. **Ausência de catálogo centralizado de indicadores (`Dicionário de Indicadores`):** As fórmulas de BI (Pareto, diretoria, IROG, IEO, OEE) estão distribuídas entre `src/lib/irog/*`, `src/lib/analytics/*` e `src/lib/quantities.ts` sem um registro único de metadados (código, versão, numerador, denominador, status de homologação).
2. **TEEP, MTBF, MTTR, Cp/Cpk, Custos e OEE convencional separado do IROG:** Ainda **NÃO IMPLEMENTADOS**.
3. **Reconciliação de `production_records.operating_minutes` no SQL:** A função `iniflex_rebuild_records` no banco ainda precisa ser sincronizada com a melhoria de `statement_timeout = '60s'` e recorte por janela de turno (já documentado em `docs/propostas/fase4b_production_records_tempo_por_turno.sql`).
4. **Padrões de capacidade provisórios (`P90`):** Parte dos padrões em `resource_standards` ainda são estatísticos (`PROVISÓRIO`), não homologados pela Engenharia.
