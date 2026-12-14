# AUDITORIA DE INTEGRAÇÕES (`INTEGRATION_AUDIT.md`)

**Data da Auditoria:** 2026-12-14

## 1. Mapa de Integrações Identificadas

| Integração | Origem / Destino | Mecanismo | Estado Atual | Observações |
| :--- | :--- | :--- | :--- | :--- |
| **Supabase REST / Auth / RPC** | Frontend -> `hnvstowiivzvbqaekhxo.supabase.co` | `@supabase/supabase-js` | **FUNCIONANDO** | Auth JWT + consultas RLS + RPCs. |
| **Agente Iniflex (`fabrica-01`)** | Rede da fábrica (`integracao/iniflex/json`) -> Supabase RPC | Push via `anon` key + segredo SHA-256 | **FUNCIONANDO (externo ao repo)** | Código do agente não está neste repositório. |
| **Importador Planilhas Iniflex** | `RPCP622` e `RPCP019` (`server/iniflex.ts`) | Upload local / Express | **IMPLEMENTADA (legado)** | Outubro/2026 foi migrado para `iniflex_report_substituido` após entrada da API. |
| **Edge Function `relatorio-ia`** | Frontend -> `supabase/functions/relatorio-ia/index.ts` -> Gemini API | Deno + `@google/genai@2` (`gemini-3.5-flash`) | **IMPLEMENTADA** | Usa `ia_consulta` (somente leitura) + pacote de indicadores das telas. |
| **Express Local (`server.ts`)** | Frontend -> `/api/*` -> SQLite `data/forteflex.db` | Express REST + JWT local | **LEGADO / DESATUALIZADO** | Inativo na Vercel; schema SQLite não tem tabelas IROG/IA. |

## 2. Comandos Projedata/Iniflex Confirmados nas Migrations
- `EXP_AP_PRODUCAO_V1` (apontamentos de produção)
- `EXP_AP_PARADA_V1` (apontamentos de paradas)
- `EXP_AP_PERDA_V1` (apontamentos de perdas)
- `EXP_MOTIVO_PARADA_V1` (catálogo de motivos de parada)
- `EXP_PRODUTOS_V1` (catálogo de produtos/itens)
- `EXP_ORDEM_PRODUCAO_V1` (ordens de produção e operações por etapa × recurso)
- `EXP_PEDIDO_V1` (cliente da OP — gravando apenas número do pedido, código e nome do cliente)

## 3. Pontos de Atenção na Integração
1. **Rate limit da API Projedata (HTTP 429):** Comandos de catálogo (`EXP_MOTIVO_PARADA_V1`, `EXP_PRODUTOS_V1`) não devem rodar em frequência alta; precisam de controle de frequência no agente.
2. **Statement timeout (`57014`) em RPCs via `anon`:** Funções pesadas como `iniflex_refresh_records` precisam de `SET statement_timeout = '60s'` explícito para não herdarem o timeout curto da role `anon`.
3. **Sem integração de leitura para módulos não-MES:** Compras, estoque, faturamento, contas a pagar/receber, custos e consumo de matéria-prima ainda não possuem endpoints mapeados ou ingeridos.
