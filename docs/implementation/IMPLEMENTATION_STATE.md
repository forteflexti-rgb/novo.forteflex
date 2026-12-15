# ESTADO ATUAL DA IMPLEMENTAÇÃO (`IMPLEMENTATION_STATE.md`)

**Última atualização:** 2026-12-14  
**Branch:** `fase-4b-ieo` (11 commits à frente de `origin/fase-4b-ieo`)  
**Alterações locais pré-existentes preservadas:**
- `M supabase/migrations/20261202_fase4a_ieo_extrusora.sql`
- `A supabase/migrations/20261203_fase4b_uniao_tempo_production_records.sql`

## Fases Concluídas Localmente
- **FASE 00 — Auditoria Integral:** Documentos em `docs/audit/`.
- **FASE 01 — Matrizes de Cobertura:** Documentos em `docs/reference/`.
- **FASE 02 — Governança & Plano Mestre:** `CLAUDE.md` + `docs/implementation/*`.
- **FASE 03 — Design System & Tema Claro/Escuro:** `ThemeContext.tsx`, `EnterprisePrimitives.tsx`, suporte `html.dark` em `src/index.css`, botão de tema em `LayoutShell.tsx` e code-splitting por rota em `src/App.tsx`.
- **FASE 04 — Qualidade dos Dados (Quarentena Lógica):** `src/lib/analytics/dataQuality.ts`, `dataQuality.test.ts` e `DataQualityView.tsx`.
- **FASE 05 — Catálogo Central de Indicadores:** `src/lib/calculations/indicatorCatalog.ts`, `indicatorCatalog.test.ts` e `IndicatorDictionaryView.tsx`.
- **FASE 12/13 — Construtor de Dashboards (Seguro/Declarativo):** `DashboardBuilderView.tsx` (sem SQL/JS arbitrário).
- **FASE 14 — PCP & APS Analytics:** `src/lib/analytics/aps.ts`, `aps.test.ts` e `ApsPlanningView.tsx` (carga máquina, gargalos e simulação isolada).
- **FASE 15 — Inteligência Econômica:** `src/lib/analytics/economicImpact.ts`, `economicImpact.test.ts` e `EconomicIntelligenceView.tsx` (estimativas gerenciais explícitas).
- **FASE 07/17/19 — Hub MES, IoT & Segurança:** `PlatformHubView.tsx` (prontidão modular, adaptadores IoT somente leitura e controles de segurança).

## Fases Bloqueadas / Dependentes de Ação Externa
- **FASE 06 / 09 (Homologação Extrusora 101 e expansão `201/301/501/502`):** Depende de cadastro de metas em `production_goals` e homologação dos padrões nominais com a Engenharia.
- **FASE 11 (BI Comercial/Financeiro/Estoque/Compras/Logística):** Bloqueada até liberação/mapeamento dos respectivos endpoints na API Projedata/Iniflex.
- **FASE 17 (Coleta IoT real em campo):** Bloqueada por infraestrutura física (Ethernet/CLPs não inventariados nas máquinas).
- **FASE 21 (Publicação em Produção):** Aguarda revisão e autorização expressa para commit, push e migrations.

## Revisão local • 14/12/2026
Correção de origem e período na qualidade dos dados, sem alterar fórmulas ou banco. 97 testes passaram. Piloto 101 pendente. A revisão em ../audit/REVISAO_LOCAL.md e NEXT_ACTIONS.md prevalece sobre prioridades anteriores.

## Revisão de PCP e MES • base a65db25
Ver docs/reference/COBERTURA_PROJEDATA.md e INIFLEX_APS_FEATURE_MATRIX.md. Nova fila, Gantt e simulação locais em ApsPlanningView, aps.ts e readPlanningData. Substituído o uso do primeiro padrão por minutos de cada etapa. A sessão MES em src/lib/mes é uma regra isolada. Reenvio idêntico não duplica o evento na mesma sessão. Pausa exige motivo. Encerrar em pausa é permitido localmente. Validar essas decisões antes de integrar ao formulário. Sem persistência ou proteção entre dispositivos.

104 testes passaram, TypeScript e build concluídos. Chromium isolado com dados sintéticos em 390 e 1280 px, prioridade, restauração e pesquisa. Sem Supabase real, migrations, push ou deploy. Para validar em homologação, abrir PCP, comparar F/P com o ERP, simular capacidade de 50%, priorizar OP e restaurar. Verificar prazo, recurso, feriado e saldo. Para reverter, usar a versão anterior desses módulos em cópia separada, preservando alterações locais de qualidade. Próximo marco depende de dados aprovados da 101 e pesquisa complementar.

## MES por OP • piloto local • 14/12/2026

Base a65db25. Pesquisa Entender sistema Projedata, páginas 16 e 21. A modalidade manual começa em Apontamento MES · Piloto, ao lado do formulário existente. A página 16 contém números ilustrativos, excluídos da aplicação. O usuário autenticado vê o catálogo carregado, com máquinas ativas do setor cadastrado quando informado. A etapa é filtrada pelo setor. OP livre para treinamento. Não há vínculo validado entre OP, etapa e máquina. Não usar este histórico para indicadores oficiais.

Arquivos novos em src/components/MesPanel.tsx e src/lib/mes. Rotas em App e LayoutShell. Banco IndexedDB forteflex-mes-piloto local ao perfil do navegador. Histórico por identificador de usuário, sem sincronização. Sessão única por usuário nesse navegador. Transações detectam revisão desatualizada. Não há bloqueio entre dispositivos ou operadores distintos. Exportação JSON inclui identificadores de operador e dados de teste. Apenas treinamento em perfil individual, sem dados pessoais reais de produção. Limpar dados do navegador pode apagar o histórico.

Teste manual com dados de treinamento. Iniciar, tentar pausa sem motivo, pausar com motivo, recarregar, retomar, cancelar encerramento, confirmar encerramento e conferir quatro eventos no JSON. Repetir com duas abas. Validar que uma alteração concorrente exige atualização. Para reverter a interface retirar a rota e o menu mes-session sem apagar histórico. Nenhuma migration ou alteração no lançamento oficial.

Para produção faltam persistência central transacional com RLS, política de retenção, permissão de escrita por função e setor, relógio do servidor, validação do roteiro, simultaneidade entre terminais e conciliação de pausas com Iniflex. A aprovação industrial continua pendente.

## Apontamentos Iniflex • leitura do agente existente

Visão Geral → Apontamentos Iniflex. A rota irog-iniflex usa canViewIrog e a sessão Supabase existente. Em MesIniflex.tsx, readMesDay e src/lib/mes/iniflex.ts, o dia usa production_date. A consulta traz apenas iniflex_api de production_events, loss_events e downtime_records. Resolve as OPs por production_orders.id e lê o último estado global por comando em sync_runs. A coleta mais recente não garante que todos os dados do dia foram importados. A tela exclui planilhas, lançamentos manuais e IndexedDB. Não somar a production_records.

A tela mostra eventos do dia de origem. Uma parada aberta ontem não integra a contagem de hoje. O peso de produção considera somente eventos encerrados. Conferir a 101 por OP com o Iniflex, incluindo ciclo parcial, pesos ausentes, unidades, permissões de setor e paginação acima de mil registros. Confirmar RLS em homologação. Sem migração, deploy, gravações, credenciais novas ou chamada direta ao ERP. Reversão pela retirada da rota, item do menu e leitor. Testes de interface isolados com respostas simuladas.

## Central de máquinas • 14/12/2026

Base local revisao/qualidade-101. A referência visual é a página 16 da pesquisa. Em Visão Geral → Apontamentos Iniflex, MachineMonitor usa a mesma consulta da lista. A função monitorMachines em src/lib/mes/monitor.ts usa apenas eventos da API do dia de produção selecionado. Os cartões mostram a situação dos registros dentro do filtro. Não inferem o estado físico da máquina. Paradas iniciadas em dias anteriores não entram nessa seleção. OP em destaque prioriza parada em aberto, depois produção em aberto e por último o evento com horário mais recente. Perdas sem horário não determinam a OP em destaque.

O ritmo é a soma dos pesos líquidos encerrados em kg dividida pelas horas de união dos intervalos de produção encerrados por recurso. Intervalo sem início, duração não positiva, acima de 24 h ou peso incompleto impedem o cálculo. A consulta de IROG é opcional, após 06h do dia seguinte em São Paulo, com o motor da visão geral e as fontes válidas dessa visão. A busca por OP oculta o IROG para evitar associar um indicador diário à seleção parcial.

Validação com dados simulados no Chromium em 390 e 1280 px. Seleção de máquina, foco na lista, retorno ao conjunto, busca de OP, abertura da memória do IROG, falha de atualização e mudança de data. 114 testes passaram. TypeScript e build concluídos. Nenhuma alteração de banco ou publicação. Para retirar a central basta remover a chamada e importação de MachineMonitor em MesIniflex mantendo a lista.

Homologação pendente. Escolher dia fechado da 101, confirmar última coleta e localizar uma OP com intervalos sobrepostos. Conferir os IDs contra a origem, somar os pesos encerrados e medir a união de horários. Remover filtro de OP, comparar o IROG com a visão geral e abrir a memória. Testar restrições por setor com perfis próprios de homologação. Investigar separadamente paradas de outros dias ainda abertas.

## Candidato à publicação • turnos

Ao selecionar uma máquina sem filtro de OP em Apontamentos Iniflex, escolher o turno e consultar. ShiftStops.tsx e shiftStops.ts consultam paradas Iniflex sobrepostas à janela, independentemente da data de início. Usam fuso de São Paulo, recorte até o instante da consulta e união de intervalos por máquina. O turno é o horário do cadastro atual escolhido pelo usuário, sem desconto de pausas nem inferência de escala histórica. A consulta separada não altera cartões ou IROG. Atualizar o dia reinicia a conferência.

116 testes locais, tsc e Vite passaram. Chromium com respostas simuladas em 390 e 1280 px. Parada das 20h às 05h recortada ao turno 21h31–06h resultou em 449 minutos. Validar RLS, turnos e reconciliação da 101 no ambiente autorizado. Sem alteração de esquema ou agente. Reversão do aplicativo pela versão anterior a65db25. O piloto continua local ao navegador.

## Evolução do operador por máquina • 14/12/2026

Na ficha de Operadores (IEO), OperatorProgress compara intervalos consecutivos com a mesma quantidade de dias, usando o motor IEO existente. Selecionar uma máquina se a produção abranger mais de uma. A comparação segue o nome exato da API e o ID da máquina. IDs de operador incompatíveis, períodos sem turno específico ou pendências de cobertura impedem o cálculo da variação. Conferir homônimos, dias ainda em aberto e composição dos produtos. IEO em pontos percentuais, ritmo em kg/h. O relatório imprime somente a seção individual.

A diferença por produto usa minutos apontados vezes a fração abaixo da meta. Exclui tempo estimado por rateio igual. As paradas encerradas são recortadas pelas janelas dos turnos, inclusive compartilhados, e unidas por motivo. Não somar motivos como se fossem mutuamente exclusivos. A carga do painel traz paradas desde 15 dias antes do período até a data final, podendo omitir paradas mais antigas ou da madrugada seguinte. Os motivos contextualizam a conversa e não comprovam responsabilidade.

119 testes, TypeScript e compilação aprovados. Chromium com dados de teste em 360 e 1280 px e impressão A4 sem ranking. Conferir com a Engenharia dois períodos fechados da 101, pesos, metas e perdas vinculadas ao operador da máquina. Sem mudanças no banco ou permissões. Versão anterior 02e9c79.

## Histórico individual da Extrusora 101 • 14/12/2026

Operadores → Evolução na Extrusora 101. Restrito ao acesso IROG e ao código ativo único 101. Selecionar operador e data de corte já fechada às 06h de São Paulo. Histórico de 14 dias, 8 semanas civis ou 6 meses civis. Seleção automática da última linha com registros. A ficha recalcula o IEO com a API por período e compara com o intervalo civil imediatamente anterior disponível na janela. O asterisco sinaliza período incompleto. Os apontamentos seguem production_date. As horas e o mix de produtos podem variar. Sem identificação única, verificar homônimos.

ExtruderHistory e extruderHistory.ts usam a leitura Supabase da sessão, sem migração. IROG usa fontes válidas da máquina, em separado do IEO. A impressão inclui o histórico individual. Na tela, conferir OPs, tempo rateado, metas, frequência de paradas por motivo nos turnos compartilhados e participação das perdas em kg. As paradas representam contexto da máquina. Não indicam culpa individual. Comparar um período fechado com a Engenharia e validar se as OPs têm uma única meta por recurso.

122 testes passaram, verificação de tipos e build aprovados. Chromium com duas máquinas simuladas em 360 e 1280 px e três impressões A4 de teste. Homologação industrial pendente. Versão anterior 7c04f74.

## 2026-12-14 — Conferência de OP na 101
Sobre 29a2a53, a tabela de ritmo abre os apontamentos por operador e período, com horários de Brasília, produto, quantidade, peso e duração antes e depois do rateio. Sem alterações no banco. Passaram 123 testes, TypeScript, build e navegação em Chromium com dados simulados nas três escalas. Falta validar com apontamentos reais.

## 2026-12-14 — Gargalos recorrentes da 101
Sobre 9c37dda, a evolução agora apresenta frequência e total de perdas, paradas no turno e desvios por produto. Testes automatizados, TypeScript, build e Chromium com dados simulados. A conferência com a fábrica permanece pendente.

## 2026-12-15 — Acompanhamento e rateio da 101
Sobre b467390, ficha imprimível com prioridade de acompanhamento e recorrências. Detalhe do rateio por dia e turno. Passaram 125 testes, TypeScript, build e Chromium simulado nas três escalas em 360 e 1280 px. Sem sessão autenticada de leitura para validar os apontamentos da fábrica.

## Conferência das ordens da 101
Sobre 2b6468d, a ficha impressa mostra cobertura das comparações por grupo de OP. A tabela permite filtrar pendências e abrir as causas. Passaram 126 testes, TypeScript, build e Chromium com dados simulados nas três escalas e em duas larguras. Conferência real pendente.

## Ajuda dos cálculos
Botão Como é calculado? nas 35 rotas internas, incluindo TV. A ficha de operador e a evolução da 101 exibem números do resumo selecionado. As demais explicações trazem regras e exemplos. Testes do componente em Chromium para 35 rotas, três escalas da 101 com dados simulados, 126 testes automatizados, TypeScript e build.

## Conferência da 101 com dados da API
Consulta somente leitura de 01 a 14/12/2026. Produção e soma dos minutos individuais sem sobreposição conferidas com SQL independente e reprodução anonimizada. Qualidade individual não validável nos dias com perda sem vínculo. Testes automatizados (127), TypeScript, build e simulação Chromium com perda sem operador.

## Triagem de perdas sem vínculo
Histórico da 101 mostra cada pendência por data, OP e peso. Testes automatizados (128), TypeScript, build e Chromium simulado. Consulta de horário em diagnostico_perdas_101.sql ainda sem confirmação no banco.

## Sincronização da 101
Alerta antigo do catálogo opcional separado do estado dos apontamentos. Rotina instalada de REGISTROS_DIARIOS preservada com chamada restrita à 101. Reversão da rotina em rollback_sync_101.sql. Testes locais (129), TypeScript e build.

## Comparativo da 101
A opção Todos mostra os operadores no mesmo intervalo e abre a ficha individual pelo nome. Passaram 130 testes, TypeScript, build e simulação em Chromium nas três escalas em 360 e 1280 px.

## Painel executivo e gestão da 101
Operador Todos abre resultado executivo, curvas de ritmo, IEO e kg/t, produto, diagnóstico, custos simulados, download de PDF e conferência. Administrador registra planos, avaliações, classificação e aprovação individual. Migração gestao_101 aplicada. Conferência de privilégios em produção sem lançamentos. Testados 132 casos, TypeScript, build, Chromium com API simulada e PDF, transação PostgreSQL isolada de aprovação, plano, restrição e rollback.

## Acompanhamento operacional da 101
Resumo individual com evolução e próxima ação. Painel Todos e PDF usam indicadores operacionais automáticos, sem entrada de custos. Testes 132, TypeScript, build e Chromium com dados simulados, PDF e larguras 360 e 1280.
