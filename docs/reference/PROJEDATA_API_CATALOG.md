# CATÁLOGO DE COMANDOS E API PROJEDATA / INIFLEX (`PROJEDATA_API_CATALOG.md`)

**Data:** 2026-12-14  
**Regra:** Somente endpoints/comandos **comprovadamente observados** nas migrations deste repositório estão listados como confirmados. Demais domínios estão marcados como pendentes de documentação oficial da Projedata (`https://projedata-api.apidog.io/`).

## 1. Comandos Confirmados no Banco (`integracao/iniflex/json` via agente `fabrica-01`)

| Comando Iniflex | Função RPC Destino | Tabela(s) Alvo | Status | Observações |
| :--- | :--- | :--- | :--- | :--- |
| `EXP_AP_PRODUCAO_V1` | `public.iniflex_ingest` | `iniflex_raw_records`, `production_events` | **Disponível e funcionando** | Apontamentos encerrados; peso líquido = `peso - peso_tara`. |
| `EXP_AP_PARADA_V1` | `public.iniflex_ingest` | `iniflex_raw_records`, `downtime_records` | **Disponível e funcionando** | Cria motivo `INI-<cod>` se ainda não existir. |
| `EXP_AP_PERDA_V1` | `public.iniflex_ingest` | `iniflex_raw_records`, `loss_events` | **Disponível e funcionando** | Operador da máquina atribuído por cruzamento temporal (`iniflex_fill_loss_operators`). |
| `EXP_MOTIVO_PARADA_V1` | `public.iniflex_ingest` | `iniflex_raw_records`, `downtime_reasons` | **Disponível (atenção HTTP 429)** | Sujeito a rate limit horário da Projedata; rodar em baixa frequência (1x/dia). |
| `EXP_PRODUTOS_V1` | `public.iniflex_ingest` | `iniflex_raw_records`, `products` | **Disponível e funcionando** | Atualiza nomes/categorias de `prod-api-*` via `product_iniflex_keys`. |
| `EXP_ORDEM_PRODUCAO_V1` | `public.iniflex_ingest_orders` | `production_orders`, `production_order_operations` | **Disponível e funcionando** | Traz roteiro (`etapas[].recursos[]`), `peso`, `tempo_previsto`, `tempo_acerto`. |
| `EXP_PEDIDO_V1` | RPC de pedidos (Fase 4D) | `iniflex_order_customers`, `production_orders` | **Disponível e funcionando** | Grava somente `pedido`, `customer_code`, `customer_name`. |

## 2. Domínios Pendentes de Documentação e Autorização na API Projedata
Os seguintes domínios ainda **não possuem comando mapeado nem autorizado** neste repositório:
- Consumo de materiais / requisições de MP e lotes (`ESTOQUE` / `CONSUMO`).
- Fichas técnicas / engenharia de produto (peso específico, espessura, densidade, fator `mt <-> kg`).
- Cadastros de clientes completos, fornecedores, vendedores, propostas e pedidos detalhados (itens/preços).
- Notas fiscais, faturamento, títulos financeiros (contas a pagar/receber) e centros de custo.
- Compras e expedição/logística.
