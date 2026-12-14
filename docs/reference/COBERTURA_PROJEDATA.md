# Projedata e escopo ForteFlex • 14/12/2026

A empresa mantém a programação e os lançamentos oficiais no Iniflex conforme a seção 2 do Script Master. As páginas públicas abaixo identificam áreas de produto. A pesquisa Entender sistema Projedata foi recebida. As páginas 16 e 21 orientam o piloto manual. Faltam manuais internos e validação das regras. A lista não certifica cobertura de todos os produtos da Projedata.

| Fonte pública consultada | Fluxo alvo no ForteFlex | Evidência local e pendências |
|---|---|---|
| [Autoflex](https://www.projedata.com.br/autoflex-sistema-mes) | Máquina, coleta e acompanhamento industrial | ProductionForm, DowntimeModule, LossesModule, IROG e painel de recurso. Sessão local em src/lib/mes/session.ts. Falta integrar persistência, correções aprovadas e coleta real. |
| [APS](https://www.projedata.com.br/iniflex-aps) | Simular e comparar carga e fila | Ver INIFLEX_APS_FEATURE_MATRIX.md. Validar no piloto 101 antes de expandir. |
| [PRO](https://www.projedata.com.br/iniflex-pro) | Usar dados industriais do ERP como referência | Agente e sete comandos no PROJEDATA_API_CATALOG.md. Conferir licença, atualização e campos de cada contrato. |
| [SMART](https://www.projedata.com.br/iniflex-smart) | Mapear comercial, fiscal, financeiro, produção, estoque, compras e cadastros | Referência complementar. Priorizar leitura de itens, notas, saldos, títulos e movimentos. Não emitir documentos fiscais. |
| BI do Script Master | Industrial, executivo, comercial, financeiro, custos, estoque, compras, logística, qualidade e pessoas | INIFLEX_BI_FEATURE_MATRIX.md. Exigir chaves, granularidade, unidades, atualização e controle de acesso por domínio. |

## Ordem de validação
1. Produção 101 e calendário. Homologar duração, peso, perdas e meta com referência da Engenharia. Registrar desvios e tolerância em Conferencia101.html.
2. MES. Sessão por operador, ordem, etapa e recurso. Validar concorrência, transação, trilha de eventos e isolamento de perfis antes de habilitar escrita. Depois lotes, pesagem, consumo, etiquetas e rastreabilidade. Fechar ciclo de inspeção, manutenção e energia com responsáveis.
3. APS. Confirmar sequência, datas, material e setup com o PCP. Comparar simulação com resultado observado, sem gravar no ERP.
4. BI. Contratos por área antes das telas. Conferir duplicidade, cancelamento, moeda, unidade e conciliação. Depois relatórios agendados, TV, IA e alertas com limites por perfil.
5. Publicação depende de revisão de permissões, desempenho, plano de reversão e autorização. Não automatizar comandos industriais.

Para cada novo item da pesquisa, registrar produto, programa, objetivo, fonte, campos, regra, teste reproduzível, responsável e aceite. Manter itens sem evidência como pendentes.
