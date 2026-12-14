# REGISTRO DE DECISÕES ARQUITETURAIS E INDUSTRIAIS (`DECISION_LOG.md`)

| Data | Decisão | Contexto / Evidência |
| :--- | :--- | :--- |
| **2026-11-26** | IROG calculado por `recurso × dia` (consolidação por soma de tempos/pesos, nunca média de percentuais); qualidade baseada em peso líquido (`kg`) e pendência explícita quando falta dado (`status = 'pending'`). | `docs/irog-metodologia.md`, `src/lib/irog/engine.ts` |
| **2026-12-01** | Integração ERP Iniflex via agente local (`fabrica-01`) usando `anon` key + segredo SHA-256 em RPCs `SECURITY DEFINER` (`iniflex_ingest`). Sem `service_role` no cliente. | `supabase/migrations/20261201_fase3a_agente_iniflex.sql` |
| **2026-12-02** | IEO da Extrusora 101 com turnos dedicados (`T1 06:00–14:21`, `T2 14:21–21:31`, `T3 21:31–06:00`), rateio entre operadores no turno e meta dinâmica pela OP (`20..300 kg/h`). | `supabase/migrations/20261202_fase4a_ieo_extrusora.sql`, `src/lib/irog/extrusion.ts` |
| **2026-12-03** | Outubro/2026 da planilha marcado como `iniflex_report_substituido` para dar lugar à carga oficial via API Iniflex sem apagar histórico. | `supabase/migrations/20261203_outubro_planilha_substituida.sql` |
| **2026-12-03** | Separação entre tempo físico de máquina (`unionMinutes`), tempo atribuído a OPs simultâneas (`allocateConcurrentMinutes`) e tempo de mão de obra (`operators.ts`), com `roundToTarget` na apresentação. | `src/lib/irog/engine.ts`, `src/lib/irog/operators.ts` |
| **2026-12-04** | Relatórios com IA via Edge Function `relatorio-ia` (Gemini) restrita à RPC `ia_consulta` (`STABLE`, `SECURITY INVOKER`, timeout 8s, 300 linhas). | `supabase/migrations/20261204_relatorios_ia.sql`, `supabase/functions/relatorio-ia/index.ts` |
| **2026-12-09** | Extrusora 101 com calendário de `1.440 min/dia` (`501 + 430 + 509`) em `work_calendars`; cliente da OP sincronizado via `EXP_PEDIDO_V1` descartando dados financeiros/preços. | `20261209_fase4c_calendario_101_1440.sql`, `20261209b_fase4d_cliente_da_op.sql` |
| **2026-12-14** | Adoção de evolução em monólito modular sobre o projeto React/Vite + Supabase existente (não recriar em Next.js), preservando 100% do código e testes validados. | `docs/audit/PROJECT_AUDIT.md`, `docs/implementation/MASTER_PLAN.md` |
