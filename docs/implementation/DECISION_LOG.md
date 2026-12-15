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

## Revisão local • 14/12/2026
Correção de origem e período na qualidade dos dados, sem alterar fórmulas ou banco. 97 testes passaram. Piloto 101 pendente. A revisão em ../audit/REVISAO_LOCAL.md e NEXT_ACTIONS.md prevalece sobre prioridades anteriores.

## Revisão de PCP e MES • base a65db25
Ver docs/reference/COBERTURA_PROJEDATA.md e INIFLEX_APS_FEATURE_MATRIX.md. Nova fila, Gantt e simulação locais em ApsPlanningView, aps.ts e readPlanningData. Substituído o uso do primeiro padrão por minutos de cada etapa. A sessão MES em src/lib/mes é uma regra isolada. Reenvio idêntico não duplica o evento na mesma sessão. Pausa exige motivo. Encerrar em pausa é permitido localmente. Validar essas decisões antes de integrar ao formulário. Sem persistência ou proteção entre dispositivos.

104 testes passaram, TypeScript e build concluídos. Chromium isolado com dados sintéticos em 390 e 1280 px, prioridade, restauração e pesquisa. Sem Supabase real, migrations, push ou deploy. Para validar em homologação, abrir PCP, comparar F/P com o ERP, simular capacidade de 50%, priorizar OP e restaurar. Verificar prazo, recurso, feriado e saldo. Para reverter, usar a versão anterior desses módulos em cópia separada, preservando alterações locais de qualidade. Próximo marco depende de dados aprovados da 101 e pesquisa complementar.

## MES manual • piloto
Consultar IMPLEMENTATION_STATE.md. A tela local de treinamento já utiliza a sessão MES. Próxima etapa é validar o vínculo OP, recurso e etapa com dados autorizados antes de habilitar registros compartilhados.

## Consulta MES ao Iniflex
Reutilizado o agente via Supabase, sem segunda ingestão. Ver IMPLEMENTATION_STATE.md. Pendente comparar um dia fechado da 101 e confirmar acesso por setor antes de publicar.

## Central de máquinas
Cartões integrados em Apontamentos Iniflex. Conferir o dia fechado da 101 conforme IMPLEMENTATION_STATE.md. Acompanhar paradas que atravessam datas separadamente da seleção diária.

## Publicação
Consulta de turnos independente dos totais diários. Histórico de decisões e limitações em IMPLEMENTATION_STATE.md.

## Operadores
Acompanhar o mesmo operador na mesma máquina por períodos consecutivos. Validar homônimos e conferência dos apontamentos da 101 com a liderança. Ver IMPLEMENTATION_STATE.md.

## Histórico da 101
Piloto restrito à extrusora 101. Validar dias fechados, OPs simultâneas e turnos compartilhados com a Engenharia. Consultar IMPLEMENTATION_STATE.md.

## 2026-12-14 — Diferença de tempo na 101
Comparamos minutos atribuídos com peso líquido × 60 ÷ meta em kg/h. Destacamos o maior excesso a partir de um minuto. Exigimos tempo válido, peso total positivo e meta única. O desvio orienta a investigação e não determina responsabilidade. A tabela ignora metas ambíguas também no rateio local.

## 2026-12-14 — Recorrência
Exigir dois períodos completos com ocorrência até o período selecionado, sem contar períodos sem ficha. Agrupar por produto no ritmo e por motivo nas perdas e paradas. Tempos podem se sobrepor e não determinam responsabilidade.

## 2026-12-15 — Conferência do IEO na 101
Quando a OP possui várias operações na 101, a ficha e o cálculo individual deixam a meta indefinida. A prioridade é revisar dados incompletos, depois ritmo por produto, perdas e paradas no turno. O plano é uma sugestão para a liderança. O rateio exibe a parcela usada pelo cálculo sem expor colegas.

## Comparação por OP na 101
Preservar os minutos alocados, omitindo o ritmo e a diferença da ordem quando houver rateio igual estimado ou peso total zerado. Registros sem número ficam em um único grupo pendente. O filtro é local e não altera o IEO.

## Explicação por página
Mapa obrigatório por AppRoute, janela nativa com fechamento por Escape e botão. Os valores das fichas usam o resumo existente, sem nova leitura do banco e sem recalcular índices a partir de números arredondados. Telas administrativas explicam a origem dos dados.

## Perdas sem vínculo na 101
A qualidade e o IEO individual ficam indisponíveis se o operador trabalhou na 101 em dia com perda da API sem peso ou com peso positivo sem operador confirmado nos apontamentos daquele dia. Preservar os dias conferidos, peso e minutos. A autoria do lançamento não comprova operação da máquina.

## Conferência antes de atribuir
Contar nomes distintos na mesma OP e dia industrial da 101 serve para triagem. A rotina 3g prevê escolha por maior peso sem coincidência temporal. Verificar a versão instalada e o horário bruto antes de reprocessar. Nenhuma gravação pela tela.

## Sincronização e perdas
Manter falha do catálogo em aviso separado após 24 horas somente se produção, perda e parada tiveram sucesso posterior. Na 101 preencher apenas vínculo vazio com coincidência de máquina, OP, dia industrial, horário bruto e operador único. Considerar conflitos na troca de turno. Não usar volume produzido para inferir operador.

## Comparativo de operadores
Iniciar no intervalo mais recente com produção, manter nomes sem apontamento explícitos e ordenar alfabeticamente. A variação em pontos percentuais exige períodos completos consecutivos e comparáveis. Omitir índice pendente e separar nomes com mais de um cadastro.

## Gestão 101
Janela móvel comparada com janela anterior de igual duração. IEO pendente para apontamentos fora da vigência de turnos específicos. Pendências de perda por dia trabalhado. Grupos por ID do produto com metas ponderadas. Déficit bruto por ordem sem compensação. Parcelas de custos separadas e locais. Histórico restrito a admin ativo. Aprovação explícita, transacional e registrada, sem substituir vínculo existente. Para desativar escrita revogar EXECUTE de authenticated na função manage_101 e reverter interface, preservando o histórico.

## Escopo operacional
A diretoria acompanha atingimento e cobertura da meta, perda por tonelada e variação de paradas na extrusora 101. Comparar apenas períodos completos com produção anterior. O piloto não representa a fábrica inteira. Removida simulação financeira da 101.
