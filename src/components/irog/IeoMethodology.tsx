import React from 'react';

/**
 * Explicação do Índice de Eficiência do Operador, como é calculado HOJE em
 * src/lib/irog/operators.ts e src/lib/irog/extrusion.ts. Ao mudar uma regra lá, atualize aqui.
 */
const Step: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <section className="flex gap-3">
    <div className="shrink-0 w-6 h-6 rounded-full bg-[#0f2544] text-white text-[11px] font-bold flex items-center justify-center">{n}</div>
    <div className="space-y-1.5 min-w-0">
      <h5 className="text-[13px] font-bold text-[#0f2544]">{title}</h5>
      {children}
    </div>
  </section>
);

const Formula: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="font-mono text-[12px] text-[#0f2544] bg-white border border-slate-200 rounded-md px-2.5 py-1.5 overflow-x-auto">{children}</div>
);

const Tag: React.FC<{ kind: 'medido' | 'calculado' | 'estimado'; children?: React.ReactNode }> = ({ kind, children }) => {
  const cls = kind === 'medido' ? 'bg-emerald-100 text-emerald-800' : kind === 'calculado' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800';
  return <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${cls}`}>{children ?? kind}</span>;
};

export const IeoMethodology: React.FC = () => (
  <div className="mb-4 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-4">
    <div className="space-y-1.5">
      <h4 className="text-sm font-display font-bold text-[#0f2544]">Como o IEO é calculado</h4>
      <Formula>IEO = Desempenho × Aproveitamento do turno × Qualidade</Formula>
      <p className="rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-900">
        <b>Escopo atual: somente a extrusora 101.</b> As demais máquinas entram no IEO depois que as regras delas forem validadas.
      </p>
      <p>
        O IEO mede o <b>operador</b>, não a máquina: é calculado à parte do IROG e não muda nenhum número do IROG. Todos os dados vêm da{' '}
        <b>API do Iniflex</b>, gravados pelo agente da fábrica a cada ~10 min: apontamentos de produção (operador, máquina, OP, início, fim e kg
        líquido), perdas (com o operador que estava na máquina) e ordens de produção (kg planejado e tempo previsto). Nada é digitado à mão.
      </p>
      <p className="flex flex-wrap items-center gap-1.5">
        Cada tempo é identificado como <Tag kind="medido" /> (horários do apontamento), <Tag kind="calculado" /> (vem de uma regra, como o rateio
        pela meta) ou <Tag kind="estimado" /> (divisão em partes iguais, sem meta nem peso: aparece com “≈” e não é medição real).
      </p>
    </div>

    <Step n={1} title="Horas apontadas — quanto tempo ele realmente trabalhou">
      <Formula>horas apontadas = união dos horários (início → fim) de todos os apontamentos dele</Formula>
      <ul className="list-disc pl-5 space-y-1">
        <li>
          <Tag kind="medido" /> Vem do início e do fim de cada apontamento. Quando várias OPs correm juntas na extrusora, o mesmo minuto{' '}
          <b>conta uma vez só</b>. Ex.: 4 OPs apontadas das 11:00 às 15:50 = 290 min, não 4 × 290.
        </li>
        <li>Apontamento com mais de 24 h é erro de fechamento no Iniflex: o horário é ignorado (o kg continua valendo).</li>
      </ul>
    </Step>

    <Step n={2} title="Desempenho — produziu no ritmo da meta?">
      <Formula>Desempenho = minutos-meta ÷ minutos apontados</Formula>
      <p>Cada apontamento vale os minutos que <i>deveria</i> ter levado pela meta (os “minutos-meta”):</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>
          A meta é a da <b>própria OP no Iniflex</b> = <span className="font-mono">kg planejado ÷ tempo previsto</span>, em kg/h. Cada OP tem a sua
          meta, então cada produto pesa pela sua própria meta.
        </li>
        <li>
          Minutos-meta do apontamento = <span className="font-mono">kg líquido ÷ meta × 60</span>. Ex.: 400 kg numa OP de 100 kg/h = 240 min-meta.
        </li>
        <li>
          OP com meta incoerente (fora de 20–300 kg/h) ou sem tempo previsto <b>fica fora do desempenho</b> — nada é inventado —, mas continua nas
          horas apontadas e no kg produzido. Os “minutos apontados” do desempenho são só os dos apontamentos que têm meta.
        </li>
        <li>Desempenho acima de 100% é mostrado como está (não é cortado): indica meta da OP folgada ou apontamento a conferir.</li>
      </ul>
    </Step>

    <Step n={3} title="Aproveitamento do turno — usou o turno que tinha?">
      <Formula>Aproveitamento = horas apontadas ÷ horas de turno atribuídas a ele</Formula>
      <ul className="list-disc pl-5 space-y-1">
        <li>
          Turnos reais da extrusora 101: <b>T1 06:00–14:21 (501 min)</b>, <b>T2 14:21–21:31 (430 min)</b>, <b>T3 21:31–06:00 (509 min)</b>, sem
          intervalo — somam 24 h. São minutos corridos do turno da máquina, diferentes dos 420 min planejados por turno que o IROG usa.
        </li>
        <li>
          Turno dividido entre operadores é <b>repartido pelo tempo que cada um apontou nele</b>. Ex.: no T1, Ana apontou 300 min e Bia 201 min →
          Ana fica com 300 min de turno e Bia com 201. A soma da equipe nunca passa das horas da máquina.
        </li>
        <li>
          Operador sozinho no turno fica com o turno inteiro, mesmo que tenha apontado só parte dele. Turno sem nenhum apontamento não vai para
          ninguém (é disponibilidade da máquina, assunto do IROG).
        </li>
        <li>O T3 passa da meia-noite e é um turno só, do dia em que começou. Apontamento que cruza a troca de turno é dividido entre os dois.</li>
        <li>
          Paradas da máquina <b>não</b> são descontadas diretamente do operador. Mas o tempo do turno <b>sem apontamento</b> — seja parada, seja falta
          de lançamento — reduz o aproveitamento.
        </li>
      </ul>
    </Step>

    <Step n={4} title="Qualidade — quanto do que produziu foi perdido?">
      <Formula>Qualidade = (kg produzido − kg de perda) ÷ kg produzido</Formula>
      <ul className="list-disc pl-5 space-y-1">
        <li>
          A perda vai para <b>quem estava na máquina</b> no horário dela (campo “operador da máquina” do Iniflex), não para quem lançou. Quem lançou
          aparece na ficha.
        </li>
        <li>Entram perdas de processo, manutenção e setup. O setup (inicial, transição, partida) é mostrado à parte, mas conta na qualidade.</li>
        <li>
          Calculada só sobre a produção vinda da API (desde nov/2026). A planilha de outubro não tem perda por operador: quem só tem dados de outubro
          fica com qualidade e IEO “—”, nunca 100% por falta de dado.
        </li>
      </ul>
    </Step>

    <Step n={5} title="Item a item e OPs simultâneas">
      <p>Quando várias OPs correm juntas na mesma máquina, o tempo físico é repartido entre elas — a soma nunca passa do tempo real:</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>
          <Tag kind="calculado" /> pela <b>meta</b> de cada OP, quando todas têm meta; senão pelo <b>peso</b> (kg/min) de cada uma.
        </li>
        <li>
          <Tag kind="estimado" /> em <b>partes iguais</b> quando falta meta e peso — aparece com “≈ ESTIMADO” na tabela.
        </li>
        <li>O rateio só muda o tempo de cada item: kg e quantidades de cada OP são sempre os do Iniflex.</li>
      </ul>
    </Step>

    <div className="rounded-md border border-blue-200 bg-blue-50 p-3 space-y-1.5">
      <h5 className="text-[13px] font-bold text-[#0f2544]">Exemplo (extrusora 101, um dia)</h5>
      <p>
        Ana apontou das 06:00 às 11:00 (300 min) uma OP com meta de 100 kg/h e produziu 400 kg. Bia assumiu das 11:00 às 14:21 (201 min). Houve 8 kg
        de perda de processo e 30 kg de setup com Ana na máquina.
      </p>
      <ul className="list-disc pl-5 space-y-0.5 font-mono text-[11.5px]">
        <li>Minutos-meta = 400 kg ÷ 100 kg/h × 60 = 240 min → Desempenho = 240 ÷ 300 = 80,0%</li>
        <li>T1 (501 min) repartido: Ana 300 min, Bia 201 min → Aproveitamento = 300 ÷ 300 = 100,0%</li>
        <li>Qualidade = (400 − 8 − 30) ÷ 400 = 90,5%</li>
        <li>IEO = 80,0% × 100,0% × 90,5% = 72,4%</li>
      </ul>
    </div>

    <div className="space-y-1">
      <h5 className="text-[13px] font-bold text-[#0f2544]">Equipe e totais</h5>
      <p>
        O índice da equipe <b>não é média</b> dos operadores: é <span className="font-mono">Σ (minutos-meta × qualidade) ÷ Σ horas de turno</span>,
        só de quem tem índice. Os minutos são calculados com precisão total e arredondados só na tela, de forma que a soma das linhas bate com o
        total.
      </p>
    </div>
  </div>
);
