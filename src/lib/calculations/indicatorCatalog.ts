/**
 * Catálogo Central de Indicadores — ForteFlex Intelligence Platform (FASE 05).
 * Fonte única de metadados, fórmulas, denominadores, regras de exclusão,
 * versionamento e status de homologação dos indicadores industriais e de BI.
 */

export type IndicatorCategory =
  | 'MES / IROG'
  | 'Operadores / IEO'
  | 'Qualidade & Perdas'
  | 'PCP / OPs'
  | 'Planejado / Futuro';

export type HomologationStatus = 'homologado' | 'pendente_homologacao' | 'planejado';

export interface IndicatorDefinition {
  code: string;
  name: string;
  category: IndicatorCategory;
  description: string;
  formula: string;
  unit: string;
  numerator: string;
  denominator: string;
  source: string;
  granularity: string;
  applicableFilters: string[];
  exclusionRules: string[];
  roundingPolicy: string;
  version: string;
  effectiveFrom: string;
  approvalOwner: string;
  homologationStatus: HomologationStatus;
  calculationMemoryNote: string;
  referenceFiles: string[];
}

export const INDICATOR_CATALOG: readonly IndicatorDefinition[] = [
  {
    code: 'IROG',
    name: 'Índice de Rendimento Operacional Global (IROG)',
    category: 'MES / IROG',
    description:
      'Mede a eficiência global da máquina ou fábrica combinando Disponibilidade, Performance e Qualidade sobre o tempo programado em calendário.',
    formula: 'Disponibilidade × Performance × Qualidade = Tempo padrão aprovado ÷ Tempo programado',
    unit: '%',
    numerator: 'Tempo padrão aprovado (minutos padrão produzidos × qualidade em peso)',
    denominator: 'Tempo programado (calendário − paradas programadas)',
    source: 'production_events, downtime_records, loss_events, work_calendars, calendar_exceptions, resource_standards',
    granularity: 'recurso × dia (consolidado por soma de tempos, nunca média simples de percentuais)',
    applicableFilters: ['Período', 'Setor', 'Linha', 'Máquina', 'Produto', 'OP'],
    exclusionRules: [
      'Registros com source = "demo" ou "iniflex_report_substituido" são excluídos.',
      'Apontamentos com duração negativa ou > 24 h (1440 min) bloqueiam o grão como APONTAMENTO_DURACAO_INVALIDA.',
      'Ausência de calendário, padrão ou parada não classificada deixa o IROG como pendente (nunca zero).',
    ],
    roundingPolicy: '2 casas decimais na exibição (cálculo interno em ponto flutuante sem arredondamento intermediário)',
    version: 'irog-1.6.0',
    effectiveFrom: '2026-11-26',
    approvalOwner: 'Engenharia Industrial / Diretoria (pendente homologação piloto 101)',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote:
      'Disponível com detalhamento completo por grão no modal de Memória de Cálculo do Painel IROG.',
    referenceFiles: ['src/lib/irog/engine.ts', 'src/lib/irog/overview.ts', 'docs/irog-metodologia.md'],
  },
  {
    code: 'DISP',
    name: 'Disponibilidade Operacional',
    category: 'MES / IROG',
    description:
      'Fração do tempo programado em que o recurso efetivamente operou, descontando paradas não programadas e tempo sem apontamento.',
    formula: 'Tempo de operação ÷ Tempo programado',
    unit: '%',
    numerator: 'Tempo programado − paradas não programadas (limitado à união dos intervalos apontados)',
    denominator: 'Calendário − paradas programadas',
    source: 'work_calendars, calendar_exceptions, downtime_records, production_events',
    granularity: 'recurso × dia',
    applicableFilters: ['Período', 'Setor', 'Linha', 'Máquina'],
    exclusionRules: [
      'Feriados e paralisações em calendar_exceptions saem do tempo programado.',
      'Recursos em modo sob demanda (ex.: 301 Rebobinadeira) têm tempo programado igual à união dos apontamentos.',
    ],
    roundingPolicy: '2 casas decimais na exibição',
    version: 'irog-1.6.0',
    effectiveFrom: '2026-11-26',
    approvalOwner: 'Engenharia Industrial (em homologação na Extrusora 101)',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote:
      'Apontamentos simultâneos no mesmo recurso não somam tempo em dobro (união de intervalos via unionMinutes).',
    referenceFiles: ['src/lib/irog/engine.ts', 'src/lib/irog/overview.ts'],
  },
  {
    code: 'PERF',
    name: 'Performance Produtiva',
    category: 'MES / IROG',
    description:
      'Relação entre o tempo-padrão que a produção deveria consumir e o tempo real de operação do recurso.',
    formula: 'Tempo padrão produzido ÷ Tempo de operação',
    unit: '%',
    numerator: 'Σ (quantidade produzida ÷ taxa padrão por hora × 60)',
    denominator: 'Tempo de operação',
    source: 'production_events, resource_standards, production_order_operations',
    granularity: 'recurso × dia',
    applicableFilters: ['Período', 'Setor', 'Linha', 'Máquina', 'Produto', 'OP'],
    exclusionRules: [
      'Não limita artificialmente em 100%; valores > 100% geram alerta PERFORMANCE_ACIMA_100.',
      'Padrão oficial da engenharia tem prioridade sobre padrão provisório (P90).',
    ],
    roundingPolicy: '2 casas decimais na exibição',
    version: 'irog-1.6.0',
    effectiveFrom: '2026-11-26',
    approvalOwner: 'Engenharia Industrial',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote: 'Converte kg, mil e mt para minutos padrão para permitir consolidação sem misturar unidades.',
    referenceFiles: ['src/lib/irog/engine.ts', 'src/lib/irog/standardsSheet.ts'],
  },
  {
    code: 'QUAL_PESO',
    name: 'Qualidade em Peso',
    category: 'Qualidade & Perdas',
    description:
      'Proporção do peso líquido produzido que não foi perdida em refugo, aparas ou descartes.',
    formula: '(Peso líquido produzido − Peso perdido) ÷ Peso líquido produzido',
    unit: '%',
    numerator: 'Peso líquido produzido (kg) − Peso perdido (kg)',
    denominator: 'Peso líquido produzido (kg)',
    source: 'production_events.net_weight_kg, loss_events.weight_kg',
    granularity: 'recurso × dia (ou operador × período no IEO)',
    applicableFilters: ['Período', 'Setor', 'Linha', 'Máquina', 'Operador'],
    exclusionRules: [
      'Perdas ficam em registros próprios e nunca são somadas novamente à produção.',
      'Se perda > produção no grão, acusa pendência PERDA_MAIOR_QUE_PRODUCAO.',
    ],
    roundingPolicy: '2 casas decimais na exibição',
    version: 'irog-1.6.0',
    effectiveFrom: '2026-11-26',
    approvalOwner: 'Qualidade / Engenharia',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote: 'Base universal em kg adotada porque o Iniflex aponta perdas somente em kg.',
    referenceFiles: ['src/lib/irog/engine.ts', 'src/lib/quantities.ts'],
  },
  {
    code: 'IEO',
    name: 'Índice de Eficiência do Operador (IEO)',
    category: 'Operadores / IEO',
    description:
      'Avalia o operador combinando Desempenho, Aproveitamento de Turno e Qualidade atribuída na máquina.',
    formula: 'Desempenho × Aproveitamento do turno × Qualidade',
    unit: '%',
    numerator: '(Minutos-meta ÷ Horas apontadas) × (Horas apontadas ÷ Horas de turno) × ((kg − perda) ÷ kg)',
    denominator: 'Horas de turno creditadas (com rateio em turno dividido e teto físico entre máquinas)',
    source: 'production_events, operator_shift_schedules, production_order_operations, loss_events',
    granularity: 'operador × período / turno / item',
    applicableFilters: ['Período', 'Setor', 'Máquina', 'Operador'],
    exclusionRules: [
      'Na Extrusora 101, meta da OP fora de 20–300 kg/h é ignorada do desempenho (nunca inventada).',
      'OPs simultâneas no mesmo recurso têm tempo rateado por allocateConcurrentMinutes (std_proportional → weight_proportional → equal_split).',
      'Perdas de setup entram na qualidade do operador, sendo exibidas separadamente para transparência.',
    ],
    roundingPolicy: '2 casas decimais nos percentuais; arredondamento Hamilton (roundToTarget) nos minutos dos itens',
    version: 'ieo-1.2.0',
    effectiveFrom: '2026-12-03',
    approvalOwner: 'Diretoria / Engenharia (aprovado em 02/12/2026 para piloto 101)',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote:
      'Rateios igualitários (equal_split) são explicitamente sinalizados como tempo estimado na ficha detalhada.',
    referenceFiles: ['src/lib/irog/operators.ts', 'src/lib/irog/extrusion.ts', 'src/lib/irog/engine.ts'],
  },
  {
    code: 'PROD_KGH',
    name: 'Produtividade Média (kg/h)',
    category: 'MES / IROG',
    description: 'Taxa média real de produção em quilogramas por hora apontada.',
    formula: 'Peso líquido produzido (kg) ÷ (Minutos trabalhados ÷ 60)',
    unit: 'kg/h',
    numerator: 'Σ net_weight_kg',
    denominator: 'União dos intervalos apontados em horas',
    source: 'production_events',
    granularity: 'recurso / operador / período',
    applicableFilters: ['Período', 'Máquina', 'Operador', 'Produto'],
    exclusionRules: ['Exclui apontamentos em aberto (sem ended_at) e durações inválidas (> 24h).'],
    roundingPolicy: '1 casa decimal (kg/h)',
    version: '1.0.0',
    effectiveFrom: '2026-12-01',
    approvalOwner: 'Produção / Engenharia',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote: 'Exibido no Painel do Recurso e no Ranking de Operadores.',
    referenceFiles: ['src/lib/irog/resourcePanel.ts', 'src/lib/irog/operators.ts'],
  },
  {
    code: 'IND_PERDA',
    name: 'Índice de Perdas sobre Produção',
    category: 'Qualidade & Perdas',
    description: 'Percentual de material perdido em relação ao total produzido em kg.',
    formula: '(Peso perdido ÷ Peso produzido) × 100',
    unit: '%',
    numerator: 'Σ loss_events.weight_kg',
    denominator: 'Σ production_events.net_weight_kg',
    source: 'loss_events, production_events',
    granularity: 'recurso / setor / fábrica × período',
    applicableFilters: ['Período', 'Setor', 'Máquina', 'Motivo de Perda'],
    exclusionRules: ['Registros sem produção no mesmo período não geram divisão por zero (retorna indisponível).'],
    roundingPolicy: '2 casas decimais',
    version: '1.0.0',
    effectiveFrom: '2026-11-26',
    approvalOwner: 'Qualidade',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote: 'Complementado pelo Pareto de Perdas (Classe A até 80% acumulado).',
    referenceFiles: ['src/lib/analytics/pareto.ts', 'src/lib/quantities.ts'],
  },
  {
    code: 'ADERENCIA_OP',
    name: 'Aderência à Programação de OPs',
    category: 'PCP / OPs',
    description: 'Percentual de ordens de produção concluídas até a data de término planejada.',
    formula: '(OPs concluídas no prazo ÷ OPs com término planejado no período) × 100',
    unit: '%',
    numerator: 'OPs encerradas com actual_end <= planned_end',
    denominator: 'Total de OPs com término planejado no período',
    source: 'production_orders, production_order_operations',
    granularity: 'fábrica / período',
    applicableFilters: ['Período', 'Máquina', 'Status da OP'],
    exclusionRules: ['OPs sem data planejada não entram no denominador.'],
    roundingPolicy: '1 casa decimal',
    version: '1.0.0',
    effectiveFrom: '2026-12-05',
    approvalOwner: 'PCP / Diretoria',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote: 'Exibido na Visão da Diretoria.',
    referenceFiles: ['src/lib/analytics/board.ts', 'src/lib/analytics/orders.ts'],
  },
  {
    code: 'MAT_ACABADO',
    name: 'Material Acabado por Etapa (Última Etapa)',
    category: 'PCP / OPs',
    description: 'Volume líquido acabado medido exclusivamente na última etapa do roteiro de cada OP (modelo RPCP147), evitando soma dupla entre etapas.',
    formula: 'Σ produção da última etapa do roteiro de cada OP',
    unit: 'kg / mt / mil (por etapa/unidade)',
    numerator: 'Apontamentos pertencentes à etapa final (maior step_seq) da OP',
    denominator: 'N/A (volume absoluto)',
    source: 'production_events, production_order_operations, process_steps',
    granularity: 'etapa × máquina × dia/mês',
    applicableFilters: ['Período', 'Etapa', 'Máquina'],
    exclusionRules: ['Etapas intermediárias da mesma OP não são somadas ao volume acabado final.'],
    roundingPolicy: '2 casas decimais em kg; 0 ou 3 casas conforme unidade',
    version: '1.0.0',
    effectiveFrom: '2026-12-10',
    approvalOwner: 'PCP / Diretoria',
    homologationStatus: 'pendente_homologacao',
    calculationMemoryNote: 'Implementado em finishedGoods.ts e validado por testes unitários.',
    referenceFiles: ['src/lib/irog/finishedGoods.ts', 'src/components/irog/FinishedGoodsChart.tsx'],
  },
  {
    code: 'TEEP',
    name: 'TEEP — Produtividade Efetiva Total do Equipamento',
    category: 'Planejado / Futuro',
    description: 'Mede o aproveitamento sobre o tempo calendário total (24h × 7 dias), multiplicando OEE pela Utilização do Calendário.',
    formula: 'OEE × (Tempo planejado ÷ Tempo calendário total)',
    unit: '%',
    numerator: 'Tempo padrão aprovado',
    denominator: 'Tempo calendário total do período (24h/dia)',
    source: 'work_calendars, irog_results',
    granularity: 'recurso × mês',
    applicableFilters: ['Período', 'Setor', 'Máquina'],
    exclusionRules: ['Bloqueado até homologação oficial da metodologia de calendário total (Fase 05/06).'],
    roundingPolicy: '2 casas decimais',
    version: 'planejado',
    effectiveFrom: '—',
    approvalOwner: 'Engenharia / Diretoria',
    homologationStatus: 'planejado',
    calculationMemoryNote: 'Indicador estruturado no Plano Mestre (Seção 12). Ainda não exposto nos painéis.',
    referenceFiles: ['docs/audit/FORMULA_AUDIT.md'],
  },
  {
    code: 'MTBF_MTTR',
    name: 'MTBF e MTTR (Confiabilidade de Manutenção)',
    category: 'Planejado / Futuro',
    description: 'Tempo médio entre falhas (MTBF) e tempo médio para reparo (MTTR) separados de paradas operacionais ou de setup.',
    formula: 'MTBF = Tempo de operação ÷ Nº falhas corretivas | MTTR = Tempo de reparo ÷ Nº falhas corretivas',
    unit: 'horas / minutos',
    numerator: 'Tempo operando / Tempo em manutenção corretiva',
    denominator: 'Quantidade de falhas corretivas classificadas',
    source: 'downtime_records, downtime_reasons (categoria Manutenção)',
    granularity: 'recurso × mês',
    applicableFilters: ['Período', 'Setor', 'Máquina'],
    exclusionRules: ['Exclui paradas de setup, falta de material e paradas programadas.'],
    roundingPolicy: '1 casa decimal',
    version: 'planejado',
    effectiveFrom: '—',
    approvalOwner: 'Manutenção / Engenharia',
    homologationStatus: 'planejado',
    calculationMemoryNote: 'Previsto para Fase 07 (Módulo Manutenção).',
    referenceFiles: ['docs/reference/AUTOFLEX_FEATURE_MATRIX.md'],
  },
] as const;

export function getIndicatorByCode(code: string): IndicatorDefinition | undefined {
  return INDICATOR_CATALOG.find((item) => item.code.toUpperCase() === code.trim().toUpperCase());
}
