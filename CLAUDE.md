# CLAUDE.md — Regras Permanentes do Projeto ForteFlex Intelligence Platform (`novo.forteflex`)

## 1. Missão e Limites do Sistema
- **Objetivo oficial:** Transformar `novo.forteflex` na **ForteFlex Intelligence Platform** (MES + BI + APS Analytics + Data Hub + IA Industrial).
- **Proibição de substituir o ERP:** O sistema **NÃO** substitui o ERP Iniflex/Projedata, **NÃO** escreve no Oracle do ERP e **NÃO** altera ordens ou programação oficial do Iniflex.
- **Referências mínimas:** Cobertura funcional independente do **Autoflex MES**, **Iniflex BI** e **Iniflex APS**, sem cópia de código proprietário.

## 2. Arquitetura e Stack
- **Frontend:** React 19 + Vite 8 + TypeScript 7 + Tailwind CSS v4 (SPA na Vercel). Preservar rotas e contratos existentes durante a modularização.
- **Banco e Backend:** Supabase / PostgreSQL (RLS obrigatório em todas as tabelas) + Edge Functions (`supabase/functions/`). Nunca usar `service_role` no frontend.
- **Agente de Integração:** `fabrica-01` (externo ao repositório) envia dados via RPCs `iniflex_ingest`, `iniflex_ingest_orders`, `iniflex_log_run`, `iniflex_refresh_records`.

## 3. Regras de Dados, Cálculos e Segurança
- **Zero dados fictícios em produção:** Nunca usar dados simulados para preencher dashboards reais. Fixtures sintéticas ficam restritas a `*.test.ts`.
- **Dado ausente nunca vira zero:** Indicadores sem calendário, padrão ou base retornam `pending` / indisponível com motivo explícito.
- **Preservação de grandezas:** Nunca alterar pesos (`net_weight_kg`), quantidades produzidas, aprovadas ou perdas originais. Nunca misturar `mt`, `mil` e `kg` sem conversão tecnicamente válida.
- **Separação IROG vs IEO vs OEE:** Consolidação é feita somando tempos/quantidades (nunca média aritmética de percentuais).
- **Timezone:** `America/Sao_Paulo` para turnos, dias produtivos e relatórios.
- **Segurança:** Nunca desabilitar RLS para contornar erros; nunca expor tokens, chaves ou senhas; toda consulta dinâmica da IA deve ser somente leitura (`ia_consulta`).
- **Banco e Produção:** Preferir migrations aditivas com plano de rollback. **Nunca** executar `DROP TABLE`, `TRUNCATE`, migrations em produção, `git reset --hard`, `git push` ou deploy sem autorização expressa.

## 4. Qualidade, Testes e Documentação
- Sempre rodar `npm test`, `npm run lint` (`tsc --noEmit`) e `npm run build` após alterações e reportar apenas resultados reais observados.
- Atualizar `docs/implementation/IMPLEMENTATION_STATE.md` e `docs/implementation/DECISION_LOG.md` ao concluir cada etapa.
