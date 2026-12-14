# PRÓXIMAS AÇÕES (`NEXT_ACTIONS.md`)

**Atualizado em:** 2026-12-14

1. **Decisão do Administrador (Git):** Revisar as alterações locais pendentes em `supabase/migrations/20261202_fase4a_ieo_extrusora.sql` e `supabase/migrations/20261203_fase4b_uniao_tempo_production_records.sql` antes de criar nova branch de desenvolvimento ou commit.
2. **FASE 03 (Frontend / Performance):** Implementar code-splitting (`React.lazy` + `Suspense`) nas rotas pesadas de `src/App.tsx` e preparar o Design System unificado com suporte a tema claro/escuro sem quebrar a identidade atual da ForteFlex.
3. **FASE 04 (Integração & Qualidade de Dados):**
   - Aplicar em produção (quando autorizado) a melhoria `SET statement_timeout = '60s'` + registro de `REGISTROS_DIARIOS` em `iniflex_refresh_records` / `iniflex_rebuild_records`.
   - Criar tela de **Qualidade dos Dados** (detecção de eventos sobrepostos, padrões ausentes, unidades incompatíveis e quarentena lógica).
4. **FASE 05 (Motor Central & Dicionário de Indicadores):** Centralizar metadados de todas as fórmulas (`IROG`, `IEO`, `OEE`, `TEEP`, `Produtividade`, `Perdas`) e expor a tela `Central de Dados > Dicionário de Indicadores`.
5. **FASE 06 (Homologação Extrusora 101):** Cadastrar metas oficiais em `production_goals` e substituir padrões provisórios `P90` pelos padrões nominais da Engenharia.
