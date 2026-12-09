# Metodologia do IROG FORTEFLEX

Versão do cálculo: `irog-1.6.0` (código: `src/lib/irog/engine.ts`, testes: `src/lib/irog/engine.test.ts`).

## Grão do cálculo

O IROG é calculado por **recurso × dia × turno**. Todo indicador de linha, setor, fábrica ou período
é uma consolidação desses grãos.

## Fórmulas

| Grandeza | Definição | Fonte |
| --- | --- | --- |
| Tempo de calendário | Minutos do turno no calendário do recurso, já descontadas as exceções (feriados) | `work_calendars`, `calendar_exceptions` |
| Paradas programadas | Paradas cujo motivo tem `is_planned = true` | `downtime_records` + `downtime_reasons` |
| Tempo programado | Calendário − paradas programadas | calculado |
| Paradas não programadas | Paradas cujo motivo tem `is_planned = false` | `downtime_records` + `downtime_reasons` |
| Tempo de operação | Tempo programado − paradas não programadas | calculado |
| Tempo padrão produzido | Σ quantidade ÷ taxa padrão (em minutos) | `production_events` + `resource_standards` |
| Tempo padrão aprovado | Tempo padrão produzido − tempo padrão das perdas | `loss_events` |

- **Disponibilidade** = tempo de operação ÷ tempo programado
- **Performance** = tempo padrão produzido ÷ tempo de operação
- **Qualidade** = tempo padrão aprovado ÷ tempo padrão produzido
- **IROG** = Disponibilidade × Performance × Qualidade = tempo padrão aprovado ÷ tempo programado

### Regras adotadas para os dados do Iniflex (decisão de 26/11/2026)

- **Qualidade por peso.** O RPCP019 registra perdas só em kg, por recurso e dia, enquanto a produção
  vem em mt, mil ou kg. A qualidade é (kg produzido − kg perdido) ÷ kg produzido, usando o peso
  líquido de cada apontamento. O tempo padrão aprovado = tempo padrão produzido × qualidade.
- **Tempo de operação observado.** Quando há horários de apontamento, o tempo de operação é limitado
  à **união** dos horários apontados no dia: apontamentos sobrepostos no mesmo recurso não contam o
  tempo duas vezes. Tempo programado sem apontamento nem parada registrada vira **parada não
  apontada** (conta contra a disponibilidade) e aparece como aviso.
- **Duração impossível.** Apontamento com duração negativa ou acima de 24 h deixa o grão pendente
  (`APONTAMENTO_DURACAO_INVALIDA`) até ser corrigido no ERP. Ex.: OP 11412, recurso 501, 27/10/2026,
  122 dias.
- **Grão recurso × dia.** Cerca de 48% dos apontamentos do RPCP622 não informam o turno (os recursos
  201 e 301 nunca informam), então o IROG por turno fica indisponível até o turno ser apontado.

Todos os componentes são exibidos em percentual.

### Padrão produtivo

Cada padrão é cadastrado por recurso, opcionalmente por produto e etapa, como **taxa por hora** ou
**ciclo em segundos**, sempre com a unidade da quantidade (kg, mil, mt, un) e uma vigência. Vale o padrão
mais específico: produto + etapa, depois produto, depois etapa, depois o padrão geral do recurso.

### Por que minutos padrão

Produtos em kg, milheiro e metro não podem ser somados. Convertendo cada quantidade no tempo que ela
deveria levar segundo o padrão, todas as grandezas viram minutos e podem ser somadas sem misturar
unidades.

## Consolidação

A consolidação **soma os tempos** dos grãos calculados e só então divide:

- IROG consolidado = Σ tempo padrão aprovado ÷ Σ tempo programado
- Disponibilidade = Σ tempo de operação ÷ Σ tempo programado (e assim por diante)

Nunca se faz média simples dos percentuais. Um recurso que programou 60 min pesa 60 min, e não o mesmo
que um que programou 450 min.

### Componente a componente (desde a versão 1.2.0)

Cada pendência indica qual componente ela impede (tempo, performance ou qualidade). Na consolidação:

| Indicador | Entra no cálculo o grão que tem… |
| --- | --- |
| Disponibilidade | calendário, paradas classificadas e horários válidos |
| Performance | o acima **e** padrão produtivo para tudo o que produziu |
| Qualidade | peso dos apontamentos e perdas coerentes (perda ≤ produção) |
| **IROG** | **nenhuma pendência em todo o escopo** |

Assim a disponibilidade e a qualidade já aparecem enquanto os padrões de ciclo são cadastrados, mas o
**IROG fica pendente** até o escopo estar completo. Ele nunca é calculado só com a parte que sobrou:
com os dias produzidos pendentes, sobrariam apenas os dias parados, e o resultado seria um IROG 0 falso.

Todo dia **programado** no calendário entra no cálculo, mesmo sem apontamento: máquina programada e
parada é perda de disponibilidade. Recurso sem grade (ex.: 301, "sob demanda") não tem disponibilidade.

A tela mostra a **cobertura** (fração do tempo programado com IROG calculado) e os motivos das pendências.

## Pendências (o cálculo não substitui dado ausente por zero)

| Código | Quando ocorre | O que cadastrar |
| --- | --- | --- |
| `CALENDARIO_AUSENTE` | Recurso sem calendário no dia/turno | Calendário de operação |
| `SEM_TEMPO_PROGRAMADO` | Há produção, mas o tempo programado é zero | Revisar calendário ou exceções |
| `PARADA_SEM_CLASSIFICACAO` | Parada sem motivo programada / não programada | Classificação de paradas |
| `PARADAS_EXCEDEM_CALENDARIO` | Paradas somam mais que o tempo programado | Revisar paradas ou calendário |
| `PADRAO_AUSENTE` | Produto/etapa sem capacidade ou ciclo no recurso | Padrão produtivo |
| `UNIDADE_INCOMPATIVEL` | Unidade do apontamento difere da unidade do padrão | Padrão na unidade correta |
| `PERDA_SEM_PRODUCAO_CORRESPONDENTE` | Perda sem produção do mesmo produto/unidade | Vincular a perda ao produto |
| `PERDA_MAIOR_QUE_PRODUCAO` | Perda maior que a produção (possível duplicidade) | Conferir os registros de origem |
| `APONTAMENTO_DURACAO_INVALIDA` | Apontamento com duração negativa ou acima de 24 h | Corrigir início/fim no ERP |
| `PESO_AUSENTE` | Qualidade por peso sem peso líquido no apontamento | Peso líquido no apontamento |
| `VALOR_INVALIDO` | Quantidade, duração ou padrão negativo ou não numérico | Corrigir a origem |

Cada pendência informa o motivo, o cadastro necessário e quantos registros foram afetados, com os ids.

## Alertas de consistência (não bloqueiam o cálculo)

- `PERFORMANCE_ACIMA_100`: o valor é mantido, sem limite de 100%. Indica que o padrão pode estar
  subestimado e precisa ser revisto pela engenharia.
- `SEM_PRODUCAO`: grão com tempo programado e nenhuma produção.
- `PARADA_NAO_APONTADA`: tempo programado sem apontamento nem parada registrada.
- `PRODUCAO_FORA_DO_CALENDARIO`: horários apontados além do tempo programado.

## Regras de dados

- Nenhum padrão, meta ou calendário vem pré-preenchido. Os valores são cadastrados pela engenharia,
  com origem e responsável, e ficam registrados em `audit_log`.
- Cada registro carrega sua origem (`demo`, `manual`, `iniflex_report`, `iniflex_api`). Dados
  demonstrativos nunca entram no IROG real.
- Perdas ficam em registros próprios e nunca são somadas de novo à produção.

## Decisões de 26/11/2026 (aprovadas pelo administrador) — versão 1.3.0

| Situação | Regra adotada |
| --- | --- |
| Sem padrão oficial da engenharia | **Padrão PROVISÓRIO** = melhor ritmo sustentado demonstrado em Out/2026: P90 da velocidade por apontamento (máquina × produto × etapa × unidade), com **tempo efetivo** — trechos em que vários apontamentos rodaram juntos no mesmo recurso são divididos entre eles. Origem gravada como "PROVISÓRIO …"; o painel avisa "padrão provisório". Fallbacks: maior velocidade (apontamentos < 30 min) e P90 da etapa. Script: `scripts/irog_padroes_provisorios.ts`. |
| Padrão oficial cadastrado | Vence o provisório em empate de especificidade, **mesmo com a mesma data** de vigência. Nada precisa ser apagado. |
| Recurso sob demanda (301) | `resources.schedule_mode = 'on_demand'`: programado só no tempo em que foi acionado (união dos apontamentos do dia). Disponibilidade = 100% por definição; desempenho e qualidade normais. |
| Parada sem motivo no ERP | Motivo "Parada sem motivo informado (Iniflex)", **não programada** (critério conservador: conta contra a disponibilidade). |
| Apontamento com duração impossível (> 24 h) | Aviso, não pendência: o **horário é ignorado** no tempo de operação e a **quantidade continua contando** (ex.: OP 11412, 501, 27/10). Corrigir no ERP. |
| Perda em dia sem produção | Aviso, não pendência: a perda entra na **qualidade do período**; o dia fica sem qualidade própria. |
| Impressão apontada só por peso | No RPCP622 a "Quantidade" vem 0 nos apontamentos em KG da 201; nas demais máquinas em KG, quantidade = peso em 100% dos casos. Em KG com quantidade 0, **quantidade = peso líquido** (dados e importador). |

Resultado de Out/2026 com essas regras: Disponibilidade 73,5% · Desempenho 94,5% (provisório) ·
Qualidade 98,3% · **IROG 68,3%**.

## Decisões de 01/12/2026 — integração com a API do Iniflex — versão 1.4.0

| Situação | Regra adotada |
| --- | --- |
| Origem dos dados | Desde Nov/2026 os apontamentos chegam pela **API do Iniflex** a cada 20 min (agente `agent/iniflex-sync`). Out/2026 continua vindo da planilha RPCP622/RPCP019; datas cobertas pela planilha não recebem dados da API (sem contagem em dobro). |
| Produto ou etapa sem padrão (ex.: produto novo) | Mesmo método provisório (P90 com tempo efetivo), agora com os apontamentos reais de Out+Nov: padrão por máquina × produto × etapa × unidade para cada combinação que não tinha. Script: `scripts/irog_padroes_faltantes.ts`. |
| Produto novo que ainda não tem histórico | **Padrão geral da máquina na etapa** (sem produto): P90 de todos os apontamentos daquela máquina/etapa/unidade. Só é usado quando o produto não tem padrão próprio; o IROG não volta a ficar "Em implantação" por causa de produto novo. |
| Máquina com mais de uma unidade na etapa (501/502: mil e kg) | O motor escolhe o padrão **da mesma unidade do apontamento** antes de considerar especificidade. Sem nenhum padrão na unidade, continua acusando unidade incompatível. |
| Produção em turno fora do calendário aprovado (sábado da 201, domingo, 3º turno de 501/502) | Vira **turno extra** (`extra_shift`, duração do turno − intervalo = 420 min), a mesma regra dos 3º turnos de Out/2026. Registrado automaticamente a cada sincronização. |
| Quantidade em KG vinda da API | A API devolve quantidade 0 na 201 e arredondada nas demais: em KG, **quantidade = peso líquido (peso − tara)**, como na regra da planilha. |

Resultado de Nov/2026 (dados da API) com essas regras: Disponibilidade 74,7% · Desempenho 95,5%
(provisório) · Qualidade 98,7% · **IROG 70,2%**. A parada "INTERVALO" de 03/11 (201, 120 min) conta
como não programada até o motivo ser classificado.

## Índice de Eficiência do Operador (IEO) — aprovado em 01/12/2026

Mede o operador (não a máquina): tudo o que ele produziu contra a meta de cada item, sobre as horas
dos turnos que ele trabalhou, descontadas as perdas. Código: `src/lib/irog/operators.ts`.

**IEO = Desempenho × Aproveitamento do turno × Qualidade** = minutos-meta produzidos ÷ minutos de turno × qualidade

| Fator | Cálculo |
| --- | --- |
| Desempenho | minutos-meta ÷ horas apontadas. Cada apontamento vale quantidade ÷ padrão de ciclo do item (o mesmo padrão do IROG), então cada produto pesa pela própria meta. |
| Aproveitamento do turno | horas apontadas ÷ horas de turno. Horas apontadas = união dos horários do operador em todas as máquinas (simultâneos não contam em dobro; > 24 h ignorado). Cada turno do cadastro em que ele apontou ≥ 60 min conta o turno inteiro, **420 min líquidos** do intervalo; o 3º turno conta no dia em que começou. |
| Qualidade | (kg − perdas) ÷ kg, sobre a parte do período com perda por operador (API, desde Nov/2026). A perda vai para quem estava na máquina no horário dela (no Iniflex o nome na perda é de quem lançou). Só planilha → "—". |

Escolhas aprovadas: horas inferidas dos apontamentos (sem escala nem ponto), turno líquido de 420 min,
qualidade dentro do índice. Sem meta cadastrada para o IEO, as telas não usam faixas de cor.
Telas: "IROG — Operadores" (ranking, ficha com evolução, item a item, turnos e perdas), top 5 no
painel IROG, top 3 na TV, relatório 12. Nov/2026: IEO da equipe 49,6% (D 82,2% · A 61,1% · Q 98,8%).

### IEO da extrusora 101 — aprovado em 02/12/2026 (vale só para o operador)

Máquinas com **turnos do operador** cadastrados (`operator_shift_schedules`; hoje só a 101) usam estas
regras no IEO. O IROG da máquina, a tabela de turnos, o calendário e os padrões **não mudam**.
Código: `src/lib/irog/extrusion.ts` (regras), `operators.ts` (IEO) e `equipment.ts` (visão por equipamento).
Tela: "Eficiência da Produção" (abas Por equipamento e Por operador).

| Fator | Regra da extrusora |
| --- | --- |
| Desempenho | Meta = **meta da OP no Iniflex** para a máquina: kg planejado ÷ tempo previsto (`production_order_operations`, sincronizado pelo agente via `EXP_ORDEM_PRODUCAO_V1`). Cada apontamento vale kg líquido ÷ essa meta. OP sem tempo previsto ou com meta fora de 20–300 kg/h fica **sem meta** (fora do desempenho, sem valor inventado). |
| Aproveitamento | Turnos da máquina: T1 06:00–14:20 · T2 14:21–21:30 · T3 21:31–05:59, **sem intervalo** (a máquina produz sem parar): 501 + 430 + 509 = 1.440 min. Turno dividido entre operadores é **repartido pelo tempo que cada um apontou** nele; a soma da equipe nunca passa das horas da máquina. Turno sem nenhum apontamento não vai para ninguém: é disponibilidade da máquina (IROG). |
| Qualidade | (kg − perdas de **processo, manutenção e setup**) ÷ kg — decisão de 02/12/2026 (revista no mesmo dia: o setup entra). A perda vai para quem estava na máquina no horário. O setup (inicial, transição, partida) é **mostrado à parte** nas telas; a classificação vem do motivo (`loss_reasons.counts_for_operator = false` ⇒ setup; motivo novo de setup já nasce assim). |

Nov/2026 (dados da API): IEO da equipe 68,5% (D 77,8% · A 90,7% · Q 97,0%).
Exemplo (operador fictício): 500 min-meta em 625 min apontados com meta → D = 80% · 625 min apontados em 650 min de
turno (parte dele nos turnos repartidos) → A = 96,2% · 1.000 kg com 20 kg de processo/manutenção e 30 kg de setup →
Q = (1.000 − 50) ÷ 1.000 = 95% · IEO = 80% × 96,2% × 95% = 73,1%.
Ponto fraco da 101: ritmo de 68–72 kg/h contra meta das OPs de ~88 kg/h.

## Desempenho pela meta da OP (irog-1.5.0 — autorizado em 03/12/2026)

A fórmula do IROG não mudou (D × P × Q, consolidando tempos e quantidades). Mudou a **referência do
desempenho** de cada apontamento, nesta ordem:

1. Padrão **oficial** da engenharia (resource_standards sem origem "PROVISÓRIO"), quando existir;
2. **Meta da OP do Iniflex** na máquina: kg planejado ÷ tempo previsto da etapa (EXP_ORDEM_PRODUCAO_V1).
   Tempo padrão do apontamento = kg ÷ meta. Vale só se estiver entre 1/4 e 4× a mediana das metas da
   própria máquina (fora disso é dado suspeito da OP — ex.: impressora 201 com 137.700 kg/h);
3. Padrão **provisório** (ritmo demonstrado em out–nov/26), só quando a OP não tem meta válida.

Assim cada mês é medido pelas OPs que rodaram nele, sem depender de outubro. O resultado mostra, por mês,
quanto do kg foi medido pela meta da OP. O total do ano soma tempos e quantidades de todos os meses.
Implementação: src/lib/irog/opMeta.ts, src/lib/irog/engine.ts (ProductionFact.opRateKgPerHour), testes em
src/lib/irog/opMeta.test.ts.

## Decisões de 09/12/2026 — versão 1.6.0

| Situação | Regra adotada |
| --- | --- |
| Tempo programado da extrusora 101 | A 101 roda sem parar: **1.440 min/dia** nos dias do calendário (seg–sáb), com os turnos da máquina T1 06:00–14:21 (501) · T2 14:21–21:31 (430) · T3 21:31–06:00 (509). Antes: 3 × 420 = 1.260 min, o que inflava a disponibilidade. Migration `20261209_fase4c_calendario_101_1440.sql`. |
| Apontamento que passa da meia-noite | O horário de um apontamento lançado em outro dia (ex.: 3º turno das 20:00 às 02:47) passa a contar no **tempo produzindo** de cada dia que ele cobre. A quantidade continua no dia do apontamento. O IROG não muda: só deixa de aparecer como lentidão (desempenho) o que era tempo produzindo (disponibilidade). Ex.: 101 em 08/12: D 84,4% → 96,0%, P 85,8% → 75,4%, IROG 68,2% nos dois casos. |
| Produção Realizada na Visão Geral | Mostrada **por etapa** (Extrusão, Impressão, Rebobinadeira, Corte e Solda). A soma das etapas conta o mesmo material mais de uma vez e aparece só como referência. Para ver só uma etapa, use o filtro Setor. |

Painel do recurso (modelo de tela inspirado no Autoflex, com os nomes do nosso sistema): ITO = Disponibilidade, IPO = Desempenho, IAP = Qualidade, OEE = IROG.

### Painel do Recurso (09/12/2026)

Tela "Painel do Recurso" (menu Máquinas). Código: `src/lib/irog/resourcePanel.ts` (testes em `resourcePanel.test.ts`) e
`src/components/irog/ResourcePanelView.tsx`. Mostra um **turno da máquina** (o atual ou um dos 9 anteriores) e a OP dele:

| Indicador do turno | Cálculo |
| --- | --- |
| Disponibilidade | tempo apontado ÷ tempo do turno. No turno em andamento, a conta vai só até o **último apontamento encerrado** (o Iniflex só envia apontamento encerrado; o tempo depois dele é desconhecido, não é parada) e a tela avisa há quanto tempo não chega apontamento. |
| Desempenho | minutos-meta ÷ tempo apontado com meta; minutos-meta = kg ÷ meta da OP. Apontamento que cruza o turno entra pela parte do tempo que caiu nele, com o kg proporcional. |
| Qualidade | (kg − perdas) ÷ kg do **dia** do turno (perdas do Iniflex vêm por dia, sem horário). |
| IROG | D × P × Q. O IROG do dia aparece ao lado só depois que o dia fecha (06:00 do dia seguinte). |

OP mostrada: a do último apontamento do turno; se ela já foi encerrada no Iniflex e o turno está em andamento, a próxima da fila
(status F/P com fim programado depois de agora). Sem meta cadastrada para a máquina, as cores não indicam bom ou ruim.

### Cartão da máquina e cliente da OP (09/12/2026)

No topo do Painel do Recurso há o **cartão da máquina**, no formato do monitor usado no mesmo equipamento em outra fábrica:
IROG do turno, situação, OP, produto, **cliente**, velocímetro da média da OP contra a meta da OP (marcas em 25/50/75/100% da
meta, cores relativas a ela), média da OP, último apontamento, programado × produzido, operador, etapa e o andamento da OP.

- "Atual" e "Ativo há hh:mm:ss" do monitor original exigem dado ao vivo. O Iniflex só envia apontamento encerrado, então o
  cartão mostra o **último apontamento** (kg/h) e **há quanto tempo** ele terminou (verde até 60 min, amarelo depois).
- Cliente: OP (`EXP_ORDEM_PRODUCAO_V1` → `pedidos[0].pedido`) → pedido (`EXP_PEDIDO_V1` → `codigo_cliente`, `nome_cliente`).
  O filtro `data_pedido` é de um dia só, então o agente lê dia a dia (últimos 7 dias a cada execução; carga com
  `node sync.mjs clientes INICIO FIM`). Só número do pedido, código e nome do cliente são gravados
  (`iniflex_order_customers`, `production_orders.customer_code/customer_name`). Migration `20261209b_fase4d_cliente_da_op.sql`.
- **Ativo há hh:mm:ss (apontamento aberto).** Quando o operador inicia o apontamento no começo, a OP aparece no
  `EXP_ORDEM_PRODUCAO_V1` com `data_hora_ini` do recurso preenchida e `data_hora_fim` vazia (verificado em 09/12: OP 11515
  na 101 desde 11:26, último apontamento encerrado 06:40). O agente traz isso a cada execução (20 min); o cartão mostra
  "Ativo" com o relógio correndo desde o mais recente entre o início da OP na máquina e o fim do último apontamento
  encerrado dela. O trecho aberto **não entra** nos indicadores (ainda não tem kg); entra quando for encerrado. Aberto há
  mais de 24 h vira aviso de apontamento esquecido. O operador do apontamento aberto não vem na OP: o campo fica "—".
  Quando o operador só lança no fim, não há dado ao vivo e vale o "último apontamento há X".

### Cartões de todas as máquinas na TV (09/12/2026)

- Modo TV ganhou a **Visão 3 — Máquinas agora**: um cartão por máquina com turno (filtro de setor da TV vale). Gira junto
  com as outras visões.
- Turno das máquinas sem turno próprio cadastrado: **calendário aprovado do IROG** (work_calendars × turnos padrão, por dia
  da semana, + turno extra das exceções). Hoje 201, 501 e 502 (T1/T2, 420 min). A 301 não tem calendário: sem cartão.
- Disponibilidade do turno = apontado ÷ (decorrido × minutos líquidos ÷ duração do turno), ou seja, sem o intervalo do
  calendário. Na 101 (sem intervalo) não muda nada.
- Programado × produzido em **metros** só quando o apontamento é em metros (extrusora). Nas outras etapas a quantidade da
  OP está em outra unidade (milheiro, peças): o cartão compara em **kg** (peso planejado da OP × peso líquido apontado).
- Desempenho acima de 100% (ex.: 502 com 153% em 09/12) não é limitado, como no cálculo geral: o cartão marca ⚠ e o
  painel avisa que a meta da OP (tempo previsto do Iniflex) pode estar subestimada para a máquina.
- O agente passa a buscar a fila de OPs de 101, 201, 301, 501 e 502 (`OP_RECURSOS`), para a "próxima da fila" de cada uma.
- No Painel do Recurso o cartão fica em **faixa horizontal** acima da faixa escura.

### Produção Realizada com seleção de etapa (09/12/2026)

O cartão "Produção Realizada" da Visão Geral tem uma caixa de seleção. **Todas as etapas (separadas)**: cada etapa com o kg,
os apontamentos e uma barra proporcional à maior; elas não se somam (o mesmo material passa por várias etapas). Ao escolher
**uma etapa** (ou clicar nela): kg, apontamentos, aprovado, perda (kg e %) e o kg de cada máquina da etapa. A escolha vale só
para o cartão; o período e os filtros da tela continuam valendo.

### Tempo real da OP pelos apontamentos (09/12/2026)

Os campos `data_hora_ini`/`data_hora_fim` do recurso na OP do Iniflex **não são a hora em que a máquina começou**: na OP
11515 (101, 09/12) o Iniflex dizia início 11:26, e os apontamentos mostram 06:40–09:50 e 09:50–12:30. Por isso:
- **Tempo da OP · Real** = início do 1º apontamento da OP na máquina, fim do último ("Último apont." enquanto a OP não está
  encerrada) e **horas apontadas** (sem contar sobreposição).
- **Média da OP** (real kg/h) = kg apontado da OP na máquina ÷ horas apontadas dela (11515: 440,1 kg ÷ 5h50 = 75,4 kg/h).
- **Ativo** (apontamento aberto) conta do fim do último apontamento encerrado da OP (onde o próximo começa); o início do
  Iniflex só vale quando a OP ainda não tem apontamento (ou o último tem mais de 24 h).
- O início/fim do Iniflex continua sendo usado só para saber SE há apontamento aberto (início preenchido e fim vazio).

### Volume acabado por etapa (09/12/2026)

No cartão "Produção Realizada", cada etapa mostra o **volume acabado** de cada máquina na **unidade do apontamento** do
Iniflex (soma de `quantidade`): extrusora 101 em **metros**, corte e solda lateral 501 em **milheiros**, corte e solda fundo
502 em **milheiros ou kg** (depende do produto; aparece "kg + milheiros"), rebobinadeira 301 e impressão 201 em **kg**.
O campo `quant_volumes` do apontamento vem vazio no Iniflex, por isso não é usado. Unidades diferentes nunca são somadas.

### Material acabado por etapa (09/12/2026)

Coluna "Material Acabado por Etapa" na Visão Geral, pedida pelo administrador com base no relatório do Iniflex
**RPCP147 "Relação de OPs Apontadas – Última Etapa"** (peso líquido). Cada OP conta **uma vez**, só o que foi apontado na
**última etapa do roteiro dela** (maior `seq_etapa` da OP no `EXP_ORDEM_PRODUCAO_V1`): é o produto que sai para
faturamento. Bobina de carcaça termina na extrusora; filme técnico, na rebobinadeira; saco, no corte e solda (lateral 501
ou fundo 502). Soma por máquina: peso (kg) e quantidade na unidade do apontamento (m, milheiros; produtos em kg só em kg).
"Ver as OPs" abre a lista no formato do RPCP147 (OP, produto, cliente, data fim, peso, quantidade, totais da etapa).

Conferência 01–09/12/2026: Extrusão 594,70 kg (OP 11569, 21.392 m) e Rebobinadeira 1.074,10 kg (10 OPs) iguais ao
RPCP147; pesos e datas de fim das OPs do corte e solda iguais. O milheiro vem da API sem casas decimais (52 × 52,45 no
relatório): pode diferir no arredondamento. OP sem roteiro sincronizado fica de fora e é contada no cartão.
Substitui o "Fluxo da produção" (removido: somava tudo o que cada etapa produziu, contando o mesmo material várias vezes).
- Exibição em **gráfico de colunas** (uma coluna por recurso, kg em cima; embaixo etapa, código e m/milheiros): no cartão da
  Visão Geral (clicar numa coluna abre a lista de OPs) e no fim do **Painel do Recurso** (toda a fábrica, dia do turno
  escolhido ou mês até esse dia). Componente `FinishedGoodsChart.tsx`.
