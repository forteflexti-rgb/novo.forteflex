import { previewText } from '../lib/irog/preview';
import React, { createContext, useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, X } from 'lucide-react';
import type { AppRoute } from './LayoutShell';

type Guide = [string, string][];
const rhythm: Guide = [
  [
    'Ritmo real em kg/h',
    'Peso líquido ÷ horas apontadas. Para converter minutos em horas, divida por 60. Exemplo com 120 kg em 90 minutos → 120 ÷ 1,5 = 80 kg/h.',
  ],
  [
    'Meta da ordem de produção (OP)',
    'Kg planejados ÷ horas previstas para a máquina. Minutos padrão = kg produzidos × 60 ÷ meta em kg/h. Atingimento = ritmo real ÷ meta × 100. Exemplo com 80 kg/h e meta de 100 kg/h → 80%.',
  ],
];
const operator: Guide = [
  [
    'Eficiência do operador (IEO)',
    'Desempenho × aproveitamento × qualidade. Multiplique as taxas em forma decimal. Exemplo com 90%, 80% e 95% → 0,90 × 0,80 × 0,95 = 68,4%. Sem um dos fatores, o índice fica indisponível.',
  ],
  [
    'Desempenho',
    'Minutos padrão ÷ minutos de produção com meta × 100 na extrusora. Cobertura = apontamentos com padrão válido ÷ total de apontamentos × 100.',
  ],
  [
    'Aproveitamento do turno',
    'Minutos apontados ÷ minutos de turno atribuídos × 100. Intervalos simultâneos contam uma vez. Na extrusora, a parcela do turno é proporcional aos minutos de cada operador. Exemplo com 120 de 180 minutos apontados → ⅔ de um turno de 501 minutos = 334 minutos.',
  ],
  [
    'Qualidade do operador',
    '(Kg da API − perdas atribuídas) ÷ kg da API × 100, com mínimo de zero. Inclui processo, manutenção e preparação (setup). Nas máquinas com turnos cadastrados, perdas sem peso ou sem vínculo confirmado no dia permitem uma prévia com as perdas vinculadas, se houver base suficiente. A prévia pode cair após a conferência. A parada do turno, por si só, não identifica o responsável.',
  ],
  ...rhythm,
  [
    'Produção média por hora de turno',
    'Kg produzidos ÷ horas de turno atribuídas, incluindo períodos sem produção.',
  ],
];
const machine: Guide = [
  [
    'Rendimento da máquina (IROG)',
    'Tempo padrão da produção aprovada ÷ tempo programado × 100. Exemplo com 300 minutos padrão em 480 minutos programados → 62,5%. O consolidado usa somas de tempos elegíveis, sem fazer média simples dos percentuais.',
  ],
  [
    'Disponibilidade',
    'Minutos de operação ÷ minutos programados × 100. A operação considera o tempo programado menos paradas não planejadas ou o funcionamento observado, conforme a base disponível.',
  ],
  [
    'Desempenho',
    'Tempo padrão do volume produzido ÷ tempo de operação × 100. O padrão converte a produção em minutos pelo ritmo ou ciclo cadastrado.',
  ],
  [
    'Qualidade',
    'Por peso, (kg produzidos − kg perdidos) ÷ kg produzidos × 100. Na base de tempos, minutos padrão aprovados ÷ minutos padrão produzidos × 100. Confira as pendências de cobertura antes de comparar.',
  ],
];
const records: Guide = [
  [
    'Origem dos volumes',
    'Nos lançamentos manuais, produzido, aprovado e perda são campos informados. Na consolidação de quantidades do Iniflex, aprovado = produzido − perdas. Confira a unidade e a origem antes de somar.',
  ],
];
const dashboard: Guide = [
  [
    'Meta e perdas',
    'Atingimento = realizado ÷ planejado × 100. Perda = perdas ÷ realizado × 100. No painel administrativo, a falta de uma base positiva pode aparecer como 0%.',
  ],
  ...records,
];
const pareto: Guide = [
  [
    'Participação e acumulado',
    'Valor do motivo ÷ total filtrado × 100. O acumulado soma os valores dos motivos do maior para o menor antes de dividir pelo total. Exemplo com 30 e 20 de um total de 100 → 30% e 50% acumulados.',
  ],
];
const stops: Guide = [
  [
    'Tempo de parada',
    'Duração em minutos = fim − início, considerando a data quando atravessa a meia-noite. Uma hora equivale a 60 minutos. Confira a situação da parada e o intervalo selecionado.',
  ],
];
const loss: Guide = [
  [
    'Índice de perda',
    'Kg perdidos ÷ kg produzidos × 100. Exemplo com 5 kg perdidos em 200 kg produzidos → 2,5%. A participação de um motivo usa o total perdido como base.',
  ],
];
const guides: Record<AppRoute, Guide> = {
  'irog-history101': [
    [
      'Painel executivo · Todos',
      'Para cada OP comparável, multiplicamos a meta em kg/h pelas horas atribuídas. O déficit soma apenas diferenças positivas entre o previsto e o produzido. Perdas por tonelada = kg perdidos × 1.000 ÷ kg produzidos. Atingimento = produção das ordens comparáveis ÷ meta dessas ordens × 100. Cobertura = peso comparável ÷ peso total × 100.',
    ],
    [
      'Mesmo produto',
      'Somamos o peso e os minutos atribuídos ao mesmo produto por pessoa. Meta ponderada = kg × 60 ÷ soma dos minutos padrão. Atingimento = minutos padrão ÷ minutos atribuídos × 100. A recomendação destaca a maior diferença em minutos entre produtos abaixo da meta.',
    ],
    ...operator,
    [
      'Evolução e recorrência',
      'Variação em pontos percentuais = IEO atual − anterior. De 70% para 75% são +5 pontos. A recorrência exige o mesmo sinal em pelo menos dois períodos completos com ficha, contando uma vez por período.',
    ],
    [
      'Ritmo por ordem',
      'Diferença = minutos atribuídos − minutos padrão. Valor positivo indica tempo acima do previsto. O rateio simultâneo usa o tempo padrão proporcional à duração, depois o peso proporcional à duração. Divisão igual é estimativa e fica fora da comparação por OP.',
    ],
    [
      'Conferência das ordens',
      'Grupos comparáveis = total de grupos − grupos com pendências de peso, horário, identificação, meta ou rateio estimado. Registros sem OP formam um grupo. O botão Ver cálculo detalha o IROG da máquina separadamente.',
    ],
    ...machine,
  ],
  'irog-operators': operator,
  'irog-factory': machine,
  'irog-machines': machine,
  'irog-drilldown': machine,
  'irog-efficiency': [
    [
      'Eficiência do equipamento',
      'Desempenho × aproveitamento × qualidade. Desempenho = horas padrão ÷ horas com meta. Aproveitamento = horas apontadas ÷ horas de turno com produção. Qualidade = (kg − perdas de processo e setup) ÷ kg. A média por hora programada inclui turnos sem operador.',
    ],
    ...rhythm,
    ...operator.slice(0, 4),
  ],
  'irog-resource-panel': [
    [
      'Turno em andamento',
      'Disponibilidade = minutos trabalhados ÷ capacidade líquida já decorrida, até 100%. Desempenho = minutos padrão ÷ minutos com meta. Qualidade usa a produção do dia descontadas as perdas do dia, dividida pela produção do dia.',
    ],
    ...rhythm,
  ],
  'irog-balance': [['Produção por máquina', 'Peso líquido dividido pelos minutos rateados. Atingimento usa apenas apontamentos com tempo e meta válidos. A cobertura mostra a fração do peso considerada. A variação em kg compara períodos consecutivos de mesma duração.']],
  'irog-iniflex': [...records, ...rhythm, ...stops],
  'quality-log': [['Inspeções e lotes','Confira a OP e a máquina. Registre a característica medida, valor, unidade e resultado. A identificação de lote é manual.']],
  'maintenance-log': [['Manutenção','Insira uma preventiva com prazo ou uma falha corretiva. O encerramento registra a solução. O tempo em aberto não equivale à duração de uma parada.']],
  'mes-session': [['Diário de execução', 'Inicie uma etapa aberta no Iniflex. Registre pausas, retomadas e encerramento da sua execução. Os horários são do servidor. O peso, a produção oficial e o encerramento da OP continuam no Iniflex.']],
  'production-entry': [
    [
      'Registro manual',
      'O aprovado é informado no formulário e não pode ultrapassar o produzido. Os valores salvos conservam a unidade escolhida.',
    ],
    ...stops,
  ],
  'my-records': records,
  'admin-records': records,
  'admin-dashboard': dashboard,
  'admin-tv': [...dashboard, ...machine],
  'admin-reports': [...dashboard, ...machine, ...operator],
  commercial: [['Prazo de produção','Cada OP conta uma vez. Uma etapa em fila ou em produção com prazo da OP anterior a hoje sinaliza atraso. O encerramento considera a última data das etapas finalizadas, no horário de Brasília.']],
  board: [
    ['Peso comparável','Previsto é a soma das metas de cada OP em kg/h multiplicadas pelas horas rateadas. O saldo é o peso real comparável menos o previsto. Cobertura é a parcela do peso com dados válidos.'],
    [
      'Comparação de períodos',
      'Diferença = atual − anterior. Variação relativa = diferença ÷ valor absoluto anterior × 100, quando a base é diferente de zero. Aderência = conclusões no prazo ÷ programações com término previsto no período × 100.',
    ],
    ...machine,
    ...loss,
  ],
  'orders-analytics': [
    [
      'Avanço por etapa',
      'Kg produzidos na etapa ÷ kg planejados na etapa × 100. Sem peso planejado positivo não há percentual. Somar etapas pode contar o mesmo material mais de uma vez.',
    ],
    ...rhythm,
  ],
  losses: loss,
  'loss-analytics': [...loss, ...pareto],
  downtimes: stops,
  'downtime-analytics': [...stops, ...pareto],
  'economic-impact': [
    [
      'Custo estimado',
      'Perda em kg × custo por kg, mais minutos de parada não planejada ÷ 60 × custo por hora. Apenas parcelas com custo positivo configurado entram na soma. Exemplo com 10 kg a R$ 2 e 30 minutos a R$ 100/h → R$ 70.',
    ],
  ],
  'aps-planning': [
    [
      'Carga da máquina',
      'Carga planejada em minutos ÷ capacidade disponível em minutos × 100. Exemplo com 600 minutos para 480 disponíveis → 125%, um excesso de 120 minutos.',
    ],
  ],
  'data-quality': [
    [
      'Saúde dos dados',
      '(Eventos reais − ocorrências críticas de produção) ÷ eventos reais × 100, com mínimo de zero. Conta ocorrências críticas, inclusive quando o mesmo evento tem mais de uma. Sem eventos, o índice fica indisponível.',
    ],
  ],
  'indicator-dictionary': [...machine, ...operator, ...loss],
  'dashboard-builder': [
    [
      'Indicadores do painel',
      'Cada cartão segue o indicador escolhido e seus filtros. Confira a unidade e o período de cada cartão.',
    ],
    ...machine,
    ...loss,
  ],
  'ai-reports': [
    [
      'Leitura do relatório',
      'Confira os filtros e o indicador citado no texto gerado. Valide as conclusões com os lançamentos de origem.',
    ],
    ...machine,
    ...operator,
    ...loss,
  ],
  'ai-formulas': [
    [
      'Conferência de fórmulas',
      'Identifique a unidade de cada campo e resolva os parênteses antes da divisão. Para obter um percentual, multiplique a razão por 100 uma única vez.',
    ],
    ...machine,
    ...operator,
  ],
  'admin-shifts': [['Tempo disponível','Duração do turno menos o intervalo em minutos. O crédito de um turno compartilhado é proporcional ao tempo apontado por operador.']],
  'communication': [['Mensagens e comunicados','Apenas o remetente e os destinatários têm acesso. Confirme a leitura para avisar o remetente. Respostas são individuais.']],
  'mine': [...rhythm, ['Atingimento e cobertura','Atingimento divide os quilos comparáveis pelos quilos previstos para os minutos rateados. Cobertura é o percentual do peso com tempo e meta válidos. A comparação usa duas janelas de sete dias.']],
  'admin-links': [['Identidade','A administração confirma um código por conta. O vínculo permite consultar a produção pessoal importada do Iniflex.']],
  'service-orders': [
    [
      'Chamados',
      'Os chamados são registros de atendimento. Confira categoria, situação e datas de cada solicitação. A quantidade de chamados não mede tempo de parada.',
    ],
  ],
  'admin-users': [
    [
      'Usuários e acessos',
      'A lista apresenta cadastros, perfis e permissões. Esta página não calcula eficiência.',
    ],
  ],
  'admin-catalog': [
    [
      'Cadastros industriais',
      'Turnos definem janelas de tempo. Unidades e padrões determinam como converter volume em tempo previsto. Confira a máquina e a vigência.',
    ],
    ...rhythm,
  ],
  'admin-imports': [
    [
      'Importação',
      'Confira as linhas processadas e os erros do arquivo. Uma linha importada representa um registro de origem, não necessariamente uma OP distinta.',
    ],
  ],
  'admin-settings': [
    [
      'Configuração',
      'As opções definem o funcionamento do portal. Os indicadores são calculados nos painéis com os filtros e registros disponíveis.',
    ],
  ],
  'platform-hub': [
    [
      'Integrações',
      'Confira a origem e a situação de cada integração. O estado da conexão não mede a produtividade da máquina.',
    ],
  ],
  'admin-alerts': [
    [
      'Alertas e auditoria',
      'Confira a regra, o limite e o registro que gerou cada alerta. Mais de uma ocorrência pode se referir à mesma máquina.',
    ],
  ],
};

const Target = createContext<HTMLDivElement | null>(null);
export function CalculationValues({ children }: { children: React.ReactNode }) {
  const target = useContext(Target);
  return target
    ? createPortal(
        <div className="bg-teal-50 text-teal-950 rounded-xl p-4 mb-4 text-sm space-y-1">{children}</div>,
        target,
      )
    : null;
}
export function CalculationHelp({
  route,
  title,
  children,
}: {
  route: AppRoute;
  title: string;
  children?: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          dialog.current?.scrollTo(0, 0);
        }}
        className="print:hidden inline-flex items-center gap-2 rounded-lg px-3 py-2 bg-teal-700 text-white hover:bg-teal-800 text-sm font-semibold"
      >
        <Calculator size={17} aria-hidden />
        Como é calculado?
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="calculation-heading"
        className="m-auto w-[min(92vw,40rem)] max-h-[85dvh] rounded-2xl bg-white text-slate-800 shadow-xl backdrop:bg-slate-950/50 p-0 overflow-y-auto text-left"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-teal-700">Como é calculado?</p>
            <h2 id="calculation-heading" className="font-bold text-lg">
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Fechar explicação"
            className="p-2 rounded-lg hover:bg-slate-100"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <div className="p-5">
          <div ref={setTarget} />
          {guides[route].map(([heading, body], i) => (
            <section key={i} className="mb-4">
              <h3 className="font-semibold text-sm">{heading}</h3>
              <p className="text-sm leading-relaxed mt-1">{body}</p>
            </section>
          ))}
        </div>
      </dialog>
      <Target.Provider value={target}>{children}</Target.Provider>
    </>
  );
}

export function OperatorCalculation({
  detail,
  title,
}: {
  detail: import('../lib/irog/operators').OperatorDetail;
  title: string;
}) {
  const number = (v: number | null, suffix: string) =>
    v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + suffix;
  return (
    <CalculationValues>
      <h3 className="font-bold">{title}</h3>
      {detail.issues?.length ? (
        <p className="font-semibold">Conferir antes de avaliar · {detail.issues.join(' · ')}</p>
      ) : null}
      <p>
        Ritmo · {number(detail.summary.producedKg, ' kg')} ÷ ({number(detail.summary.workedMinutes, ' min')} ÷ 60)
        ≈ {number(detail.summary.kgPerHour, ' kg/h')}
      </p>
      <p>
        Aproveitamento · {number(detail.summary.workedMinutes, ' min')} ÷{' '}
        {number(detail.summary.shiftMinutes, ' min')} ≈ {number(detail.summary.utilizationPercent, '%')}
      </p>
      <p>
        IEO · {number(detail.summary.performancePercent, '%')} × {number(detail.summary.utilizationPercent, '%')} ×{' '}
        {detail.summary.preview ? previewText(detail.summary,'qualityPercent') : number(detail.summary.qualityPercent, '%')} ≈ <b>{detail.summary.preview ? previewText(detail.summary,'efficiencyIndexPercent') : number(detail.summary.efficiencyIndexPercent, '%')}</b>
      </p>
      <p className="text-xs">
        Valores exibidos arredondados. O cálculo usa a precisão original. O traço indica dado indisponível.
      </p>
    </CalculationValues>
  );
}
