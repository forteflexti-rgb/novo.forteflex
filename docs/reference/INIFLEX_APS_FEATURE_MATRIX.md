# PCP e APS • comparação funcional em 14/12/2026

Referência pública em https://www.projedata.com.br/iniflex-aps. Os itens do Script Master são requisitos ForteFlex. A página comercial não comprova algoritmo, licença ou paridade.

| Cenário | Implementação local | Teste de aceite em homologação |
|---|---|---|
| Fila | ApsPlanningView consulta etapas F/P da origem iniflex_api sem actual_end. Identidade por ordem, etapa e código de recurso. | Comparar contagens por status e OP com o PCP. Verificar permissão de cada perfil. |
| Gantt diário | Janela azul por scheduled_start e scheduled_end inclusivos no fuso da fábrica. Verde por alocação simulada. | Conferir data de virada e janela sem programação. Validar encerramento à meia-noite. |
| Carga | planned_minutes integral por etapa. A fila inteira é confrontada com a janela, inclusive OPs futuras. Não há inferência por peso. | Verificar com o PCP se setup já integra o tempo previsto. Conciliar saldo das etapas iniciadas. |
| Calendário | work_calendars por turno e vigência, calendar_exceptions globais e locais. Máximo de 1440 min por dia. | Validar feriado e extra. Sem regra vigente ou com turno duplicado, capacidade pendente. |
| Sequenciamento | Iniciadas, prioridade, prazo e número. step_seq anterior exige conclusão no dia anterior ou antes. Empates de etapa podem rodar em paralelo. | Conferir se o roteiro permite paralelismo. Não considera material, troca ou restrição intradiária. |
| Cenários | Ajustar capacidade ou priorizar OP. Comparar risco e sobrecarga com cenário inicial. Restaurar sem persistir. | Conferir que nenhuma requisição de escrita ocorre. Ausências podem subestimar risco. |
| Aderência | Diretoria em board.ts. Situação parcial. | Separar desvio de prazo, lead time real e saldo por etapa. |
| Restrições restantes | Material, setup por sequência, saldos intradiários e ordens hipotéticas pendentes. | Exigir dados de estoque, materiais reservados e regras de troca validadas. |

Nenhuma linha possui homologação industrial. A simulação pode antecipar a janela do ERP. O prazo é o fim da etapa, não a entrega ao cliente.
