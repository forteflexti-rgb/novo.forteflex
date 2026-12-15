# Próximas ações • revisão local
1. Revisar diferenças com a cópia atual, preservando as duas migrations em andamento. Não reaplicar fases de tema, lazy loading e dicionário já presentes.
2. Em ambiente de testes isolado, comparar períodos consecutivos em Qualidade dos Dados. Verificar que as paradas nas duas extremidades entram e as externas saem. Conferir origem nula, Engenharia e PROVISÓRIO. Validar unidade de produced_quantity e granularidade.
3. Usar Conferencia101.html com referência aprovada e tolerâncias informadas pela Engenharia. Ver docs/audit/REVISAO_LOCAL.md antes de ampliar para outras máquinas.
4. Validar RLS, contratos departamentais e evidências das matrizes. Não publicar sem autorização.

## Revisão de PCP e MES • base a65db25
Ver docs/reference/COBERTURA_PROJEDATA.md e INIFLEX_APS_FEATURE_MATRIX.md. Nova fila, Gantt e simulação locais em ApsPlanningView, aps.ts e readPlanningData. Substituído o uso do primeiro padrão por minutos de cada etapa. A sessão MES em src/lib/mes é uma regra isolada. Reenvio idêntico não duplica o evento na mesma sessão. Pausa exige motivo. Encerrar em pausa é permitido localmente. Validar essas decisões antes de integrar ao formulário. Sem persistência ou proteção entre dispositivos.

104 testes passaram, TypeScript e build concluídos. Chromium isolado com dados sintéticos em 390 e 1280 px, prioridade, restauração e pesquisa. Sem Supabase real, migrations, push ou deploy. Para validar em homologação, abrir PCP, comparar F/P com o ERP, simular capacidade de 50%, priorizar OP e restaurar. Verificar prazo, recurso, feriado e saldo. Para reverter, usar a versão anterior desses módulos em cópia separada, preservando alterações locais de qualidade. Próximo marco depende de dados aprovados da 101 e pesquisa complementar.

## MES manual • piloto
Consultar IMPLEMENTATION_STATE.md. A tela local de treinamento já utiliza a sessão MES. Próxima etapa é validar o vínculo OP, recurso e etapa com dados autorizados antes de habilitar registros compartilhados.

## Consulta MES ao Iniflex
Reutilizado o agente via Supabase, sem segunda ingestão. Ver IMPLEMENTATION_STATE.md. Pendente comparar um dia fechado da 101 e confirmar acesso por setor antes de publicar.

## Central de máquinas
Cartões integrados em Apontamentos Iniflex. Conferir o dia fechado da 101 conforme IMPLEMENTATION_STATE.md. Acompanhar paradas que atravessam datas separadamente da seleção diária.

## Operadores
Acompanhar o mesmo operador na mesma máquina por períodos consecutivos. Validar homônimos e conferência dos apontamentos da 101 com a liderança. Ver IMPLEMENTATION_STATE.md.

## Histórico da 101
Piloto restrito à extrusora 101. Validar dias fechados, OPs simultâneas e turnos compartilhados com a Engenharia. Consultar IMPLEMENTATION_STATE.md.

- Validar na 101 uma OP exclusiva e duas simultâneas no Iniflex. Conferir horários, produtos, quilos, rateio e tempo previsto com a liderança.

- Na ficha da 101, conferir com o Iniflex um turno compartilhado fechado e uma OP com mais de uma operação. Comparar os minutos atribuídos e a cobertura de metas antes de usar o resultado na avaliação.

- Conferir com a origem Iniflex os vínculos de perdas da 101 em dezembro antes de homologar qualidade e IEO. Não distribuir por estimativa.

- Validar custos com a controladoria e homologar vínculos na origem com a liderança. A tela não distribui perdas por suposição. O PDF é gerado sob demanda.
