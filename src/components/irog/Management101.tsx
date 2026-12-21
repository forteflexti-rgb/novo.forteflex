import {PilotStatus101} from './PilotStatus101';
import { Conference101 } from './Conference101';
import { audit101 } from '../../lib/irog/evidence101';
import { buildIrogOverview } from '../../lib/irog/overview';
import { previewText, previewNote } from '../../lib/irog/preview';
import React, { useEffect, useMemo, useState } from 'react';
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import { compare101, series101, reviewLosses101, only101 } from '../../lib/irog/extruderHistory';
import { opRateKgPerHour } from '../../lib/irog/extrusion';
import { executive101, operatingIndicators } from '../../lib/irog/management101';
import type { IrogSourceData } from '../../lib/irog/overview';
import { supabase } from '../../lib/supabase';
const box = 'bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-sm min-w-0';
const field = 'rounded-lg border border-slate-300 px-3 py-2 bg-white text-sm max-w-full min-w-0';
const btn = 'rounded-lg bg-teal-700 text-white font-semibold px-4 py-2 disabled:opacity-50';
const fmt = (v: number | null | undefined, u = '') =>
  v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + u;
const date = (v: string) => v.slice(0, 10).split('-').reverse().join('/');
const colors = ['#0f766e', '#1d4ed8', '#b45309', '#9333ea', '#be123c', '#334155'];
type Props = {
  source: IrogSourceData;
  series: ReturnType<typeof series101>;
  index: number;
  names: string[];
  admin: boolean;
  refresh: () => void;
};
export function Management101(props: Props) {
  const { source, series, index, names, admin } = props;
  const current = series[index],
    span = current.span;
  const d = useMemo(() => executive101(source, series, index, names), [source, series, index, names]);
  const [product, setProduct] = useState(d.items[0]?.id ?? '');
  const prior = useMemo(
    () =>
      index > 0 && !span.partial && !series[index - 1].span.partial && series[index - 1].events.length
        ? executive101(source, series, index - 1, names)
        : null,
    [source, series, index, names, span],
  );
  const measures = operatingIndicators(d);
  const old = prior ? operatingIndicators(prior) : null;
  const priorLabel = prior
    ? 'Anterior · ' + date(series[index - 1].span.startDate) + ' a ' + date(series[index - 1].span.endDate)
    : 'Sem período anterior completo para comparar';
  const labelChange = (a: number | null, b: number | null | undefined, unit: string) =>
    a == null || b == null ? '—' : (a > b ? '+' : '') + fmt(a - b, unit);
  const changes = old
    ? [
        ['Atingimento da meta', labelChange(measures.attainment, old.attainment, ' p.p.')],
        ['Perdas por tonelada', labelChange(measures.lossPerTon, old.lossPerTon, ' kg/t')],
        ['Paradas não planejadas', labelChange(d.minutes, prior?.minutes, ' min')],
      ]
    : [];
  const outcome =
    measures.attainment == null
      ? 'Sem ordens comparáveis para medir o ritmo.'
      : 'Nas ordens comparáveis, a produção atingiu ' +
        fmt(measures.attainment, '%') +
        ' da meta de ritmo. ' +
        (measures.coverage == null
          ? 'Cobertura indisponível.'
          : 'Essas ordens representam ' + fmt(measures.coverage, '%') + ' do peso produzido.');
  const [metric, setMetric] = useState('Ritmo');
  const [error, setError] = useState('');
  const period = date(span.startDate) + ' a ' + date(span.endDate) + (span.partial ? ' · parcial' : '');
  const cards = [
    ['Produção', fmt(d.kg, ' kg')],
    ['Meta no tempo comparável', fmt(d.expected || null, ' kg')],
    ['Real com meta válida e tempo confirmado', fmt(d.expected ? d.covered : null, ' kg')],
    ['Perdas', fmt(d.waste, ' kg')],
    ['Perda por tonelada', fmt(measures.lossPerTon, ' kg/t')],
    ['Parada não planejada', d.minutes == null ? 'Sem registros classificados' : fmt(d.minutes, ' min')],
  ];
  const trend = useMemo(() => {
    let history = series;
    if (series.length === 2) {
      const days = [];
      for (let t = Date.parse(span.startDate); t <= Date.parse(span.endDate); t += 86400000) {
        const day = new Date(t).toISOString().slice(0, 10);
        days.push({ startDate: day, endDate: day, partial: false });
      }
      history = series101(source, days);
    }
    return history.map(({ span: p, result }) => {
      const point: Record<string, string | number | null> = {
        day: date(p.startDate).slice(0, 5) + (p.partial ? '*' : ''),
      };
      d.rows.forEach(({ name, ambiguous }, i) => {
        const detail = result.detail(name),
          s = detail?.summary;
        point['n' + i] =
          !s || ambiguous
            ? null
            : metric === 'IEO'
              ? detail?.issues?.length
                ? null
                : s.efficiencyIndexPercent
              : metric === 'Perda'
                ? s.qualityPercent == null || s.lossKg == null || !s.producedKg
                  ? null
                  : (1000 * s.lossKg) / s.producedKg
                : s.kgPerHour;
      });
      return point;
    });
  }, [source, series, span, d, metric]);
  const items = d.items.filter((i) => i.id === product);
  const itemRows = items.map((p) => [
    p.person,
    fmt(p.kg),
    fmt(p.minutes),
    fmt(p.real),
    fmt(p.target),
    fmt(p.attainment, '%'),
    [...p.orders].join(', '),
  ]);
  const headers = ['Operador', 'Kg', 'Min', 'Real kg/h', 'Meta kg/h', 'Atingido', 'OP'];
  const pending = reviewLosses101(source, current);
  const machineId = only101(source.resources);
  const audit = useMemo(()=>audit101(source,current),[source,current]);
  const report = useMemo(()=>buildIrogOverview(source, {
    startDate:span.startDate, endDate:span.endDate, machineId:machineId ?? undefined, includeDemo:false
  }),[source,span,machineId]);
  const activeOrders = new Set(current.events.map(e => e.order_id));
  const numbers = new Set(source.orders?.filter(o => activeOrders.has(o.id)).map(o => o.order_number));
  const operations = source.orderOperations ?? [];
  const notices = [
    'Indicadores em conferência. Perdas sem confirmação ficam fora da atribuição individual.',
    audit.missingDays.length ? audit.missingDays.length+' dia(s) com produção sem lançamento de perda. Verificar antes de confirmar qualidade.' : '',
    audit.noTarget.length ? 'OPs sem meta válida para o operador · '+audit.noTarget.join(', ') : '',
    current.reportOnly ? 'Período parcial. Os totais desta ficha incluem apenas a API. Dias de relatório estão excluídos.' : '',
    ...operations.filter(o => o.resource_id === machineId && numbers.has(o.order_number) &&
      Number(o.planned_minutes) === 0).map(o => {
        const rate = machineId && opRateKgPerHour(operations, o.order_number, machineId);
        return rate ? 'OP ' + o.order_number + ' · Meta de ' + fmt(rate, ' kg/h') +
          ' calculada pelo peso e intervalo programados no Iniflex. Tempo previsto zerado ou ausente.' : '';
      }),
    d.minutes == null ? 'Sem paradas encerradas e classificadas na integração. Confirme os registros no Iniflex.' : '',
    !d.missingWeight && d.kg - d.covered > 0.0005
      ? fmt(d.kg - d.covered, ' kg') + ' fora do cálculo de atingimento. Confira as OPs abaixo.'
      : '',
    pending.length
      ? pending.length + ' perdas sem nome de operador, incluídas na conferência' +
        (pending.every((l) => l.kg != null)
          ? ' (' + fmt(pending.reduce((sum, l) => sum + Number(l.kg), 0), ' kg') + ')'
          : '') + '. Confira o horário e o operador antes de aprovar.'
      : '',
  ].filter(Boolean);
  async function pdf() {
    setError('');
    try {
      const { jsPDF } = await import('jspdf');
      const { default: table } = await import('jspdf-autotable');
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(16);
      doc.text('ForteFlex | Extrusora 101 | ' + period, 14, 15);
      const sections: [string[], string[][]][] = [
        [
          ['Indicador', 'Resultado'],
          [
            ...cards,
            ['IROG da máquina em conferência',fmt(report.machines[0]?.irogPercent,'%')],
            ['Matrículas coerentes na API',audit.verified+' de '+current.events.length],
            ['Peso das perdas com vínculo compatível',fmt(audit.coverage,'%')],
            ['Perdas para conferir',audit.review.length+' · '+fmt(audit.reviewKg,' kg')],
            ['Déficit bruto por OP', fmt(measures.below, ' kg')],
            ['Ritmo', outcome],
            ['Comparação', priorLabel],
            ...changes,
          ],
        ],
        [
          ['Dia','OP','Kg','Motivo da conferência'],
          audit.review.map(r=>[date(r.day),r.order,fmt(r.kg),r.issue]),
        ],
        [
          ['Operador', 'Kg', 'Kg/h', 'Meta kg/h', 'Qualidade', 'IEO', 'Variação', 'Pendências'],
          d.rows.map((r) => [
            r.name,
            fmt(r.summary?.producedKg),
            fmt(r.summary?.kgPerHour),
            fmt(r.summary?.targetKgPerHour),
            r.summary?.qualityPercent == null ? previewText(r.summary,'qualityPercent') : fmt(r.summary.qualityPercent,'%'),
            r.ieo == null ? previewText(r.summary,'efficiencyIndexPercent') : fmt(r.ieo, '%'),
            fmt(r.delta, ' p.p.'),
            r.issues.join(', ') || (!r.summary ? 'Sem apontamento' : '-'),
          ]),
        ],
        [
          ['Diagnóstico', 'Evolução', 'Conferência sugerida'],
          d.diagnoses.map((r) => [r.name, r.change, r.advice]),
        ],
        [
          ['Produto', ...headers],
          d.items.map((p) => [
            p.title,
            p.person,
            fmt(p.kg),
            fmt(p.minutes),
            fmt(p.real),
            fmt(p.target),
            fmt(p.attainment, '%'),
            [...p.orders].join(', '),
          ]),
        ],
        [
          ['Pendências por ordem'],
          [
            ...notices,
            ...d.checks,

          ].map((s) => [s]),
        ],
        [
          ['Critérios'],
          [
            [previewNote],
            ['Déficit = soma das diferenças positivas entre meta e produção de cada OP comparável.'],
            [
              'IEO = desempenho x aproveitamento x qualidade. Traço indica dado indisponível. O contexto do turno deve ser confirmado.',
            ],
            [
              'Paradas sem classificação excluídas: ' +
                d.unclassified +
                '. ' +
                (d.missingWeight ? 'Pesos incompletos.' : ''),
            ],
          ],
        ],
      ];
      let y = 21;
      for (const [head, body] of sections) {
        if (!body.length) continue;
        if (y > 180) {
          doc.addPage();
          y = 15;
        }
        table(doc, {
          head: [head],
          body,
          startY: y,
          styles: { fontSize: 9 },
          headStyles: { fillColor: [15, 118, 110] },
          rowPageBreak: 'avoid',
        });
        y = (doc as any).lastAutoTable.finalY + 6;
      }
      doc.save('ForteFlex-101-' + span.endDate + '.pdf');
    } catch {
      setError('Falha ao gerar PDF. Confira a conexão e tente novamente.');
    }
  }
  return (
    <>
      <PilotStatus101/>
      <Conference101 key={span.startDate+'|'+span.endDate} audit={audit} report={report} records={current.events.length} losses={current.losses.length}/>
      <section className={box}>
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h3 className="text-lg font-bold">Painel executivo · 101</h3>
            <p>{period}</p>
          </div>
          <button className={btn} onClick={pdf}>
            Baixar relatório em PDF
          </button>
        </div>
        <p className="rounded-xl bg-teal-50 text-teal-950 p-3 font-semibold">{outcome}</p>
        {notices.map((notice) => (
          <p key={notice} className="rounded-lg bg-amber-50 p-3 text-amber-950">{notice}</p>
        ))}
        {error && <p role="alert">{error}</p>}
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {cards.map(([title, value]) => (
            <div key={title} className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs text-slate-600">{title}</p>
              <b className="text-lg text-teal-800">{value}</b>
            </div>
          ))}
        </div>
        <p>
          Déficit bruto de <b>{fmt(measures.below, ' kg')}</b> nas OPs abaixo da meta, sem compensar ordens acima
          do previsto. Base de tempo apontado. {d.missingWeight ? 'Há registros sem peso. Totais parciais.' : ''}
        </p>
        <div className="border-t pt-3 space-y-2">
          <h4 className="font-bold">O que mudou na 101?</h4>
          <p className="text-xs">{priorLabel}</p>
          {changes.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-3">
              {changes.map(([name, value]) => (
                <div key={name} className="border rounded-lg p-3">
                  <p>{name}</p>
                  <b>{value}</b>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs">
            Menos kg/t indica redução da perda proporcional. Os minutos são totais e podem variar com os dias de
            operação. {d.unclassified} parada(s) sem classificação ficaram fora da soma.
          </p>
        </div>
      </section>
      <section className={box}>
        <h3 className="font-bold text-lg">Evolução comparada</h3>
        <div className="flex flex-wrap gap-2">
          {['Ritmo', 'IEO', 'Perda'].map((m, i) => (
            <button key={m} className={metric === m ? btn : field} onClick={() => setMetric(m)}>
              {m} · {['kg/h', '%', 'kg/t'][i]}
            </button>
          ))}
        </div>
        <div className="overflow-hidden min-w-0">
          <ResponsiveContainer width="100%" height={295}>
            <LineChart data={trend}>
              <XAxis dataKey="day" fontSize={11} />
              <YAxis width={48} fontSize={11} />
              <Tooltip />
              <Legend />
              {names.map((name, i) => (
                <Line
                  key={name}
                  dataKey={'n' + i}
                  name={name}
                  stroke={colors[i % colors.length]}
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs">
          Datas de início dos períodos. * Período parcial. Os intervalos de 30, 60 e 90 dias mostram os dias da
          janela selecionada. Lacunas indicam ausência de valor comparável.
        </p>
      </section>
      <section className={box}>
        <h3 className="font-bold text-lg">Mesmo produto · comparativo</h3>
        {items.length ? (
          <>
            <select
              aria-label="Produto para comparação"
              className={field}
              value={product}
              onChange={(e) => setProduct(e.target.value)}
            >
              {[...new Map(d.items.map((i) => [i.id, i])).values()].map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.people} operador(es)
                </option>
              ))}
            </select>
            <div className="overflow-x-auto">
              <table className="w-full text-right whitespace-nowrap">
                <thead>
                  <tr>
                    {headers.map((h) => (
                      <th className="p-2" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {itemRows.map((row) => (
                    <tr key={row[0]} className="border-t">
                      {row.map((v, i) => (
                        <td key={i} className="p-2">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs">
              Mesma identificação de produto. Ritmo pelo tempo atribuído, meta ponderada pelos minutos padrão das
              OPs. Confira diferenças de lote e condições antes de avaliar.
            </p>
          </>
        ) : (
          <p>Sem produto com peso, tempo e meta válidos.</p>
        )}
        <h3 className="font-bold">Diagnóstico individual</h3>
        {d.diagnoses.map((r) => (
          <div key={r.name} className="border-l-4 border-teal-600 pl-3">
            <b>{r.name}</b> · {r.change}
            <p>{r.advice}</p>
            {r.issues && <p className="text-amber-800">{r.issues}</p>}
          </div>
        ))}
      </section>
      <section className={box}>
        <h3 className="font-bold text-lg">Central de conferência</h3>
        {d.checks.map((c, i) => (
          <p key={i}>{c}</p>
        ))}
        {!!audit.review.length && <p>Das {audit.review.length} perdas para conferir, {pending.length} estão sem nome de operador. Confira divergências de OP e horário na origem. A lista por motivo está no início da ficha.</p>}
        {!audit.review.length && !d.checks.length && !audit.noTarget.length && !audit.missingDays.length && !!current.events.length && <p>Sem divergências identificadas nas OPs e perdas registradas.</p>}
        {admin ? (
          <Journal {...props} pending={pending} />
        ) : (
          <p className="text-xs">Aprovações e planos individuais disponíveis ao administrador.</p>
        )}
      </section>
    </>
  );
}

type Entry = {
  id: string;
  kind: string;
  person: string;
  subject: string;
  notes: string;
  owner_name: string | null;
  goal: number | null;
  actual: number | null;
  due_day: string | null;
  start_day: string;
  end_day: string;
  created_at: string;
};
function Journal({
  series,
  index,
  names,
  refresh,
  pending,
}: Props & { pending: ReturnType<typeof reviewLosses101> }) {
  const [kind, setKind] = useState('plano'),
    [loss, setLoss] = useState(''),
    [person, setPerson] = useState('');
  const [history, setHistory] = useState<Entry[]>([]),
    [message, setMessage] = useState(''),
    [saving, setSaving] = useState(false);
  const current = series[index],
    span = current.span;
  const selected = pending.find((l) => l.id === loss);
  const people = compare101(series, index, names).filter(
    (r) =>
      r.summary &&
      (!selected ||
        current.events.some((e) => e.production_date === selected.date && e.operator_name?.trim() === r.name &&
          e.badgeVerified && e.order_id && e.order_id===selected.orderId)),
  );
  const summary = people.find((r) => r.name === person)?.summary;
  const records = history.filter((x) => !person || x.person === person);
  const baseline = records.find(
    (r) => r.kind === 'plano' && r.person === person && r.actual != null && r.end_day < span.startDate,
  );
  const evidence = records
    .filter((r) => r.person === person && ['plano', 'avaliação'].includes(r.kind) && r.actual != null)
    .sort((a, b) => a.end_day.localeCompare(b.end_day));
  const training = kind === 'plano' || kind === 'avaliação';
  useEffect(() => {
    let active = true;
    supabase
      ?.from('management_101')
      .select('id,created_at,kind,person,subject,notes,owner_name,goal,actual,due_day,start_day,end_day')
      .order('created_at', { ascending: false })
      .limit(500)
      .then(({ data, error }) => {
        if (active) {
          if (error) setMessage('Não foi possível consultar o histórico.');
          else setHistory(data ?? []);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase || saving) return;
    if(kind==='perda' && (!selected?.orderId || !selected.kg || selected.kg<=0 || !people.some(p=>p.name===person))){
      setMessage('Confira a OP, o peso e a matrícula do operador antes de aprovar.');
      return;
    }
    const form = e.currentTarget,
      fields = new FormData(form);
    const value = (k: string) => String(fields.get(k) ?? '').trim();
    setSaving(true);
    setMessage('');
    try {
      const { error } = await supabase.rpc('manage_101', {
        p_kind: kind,
        p_person: kind === 'gargalo' ? 'Máquina 101' : person,
        p_start: selected?.date ?? span.startDate,
        p_end: selected?.date ?? span.endDate,
        p_subject: kind === 'perda' ? 'Vínculo aprovado · ' + selected?.order : value('subject'),
        p_notes: value('notes'),
        p_owner: value('owner') || null,
        p_due: value('due') || null,
        p_goal: value('goal') ? Number(value('goal')) : null,
        p_actual: kind === 'perda' ? selected?.kg : (summary?.kgPerHour ?? null),
        p_loss: kind === 'perda' ? loss : null,
      });
      if (error) throw error;
      refresh();
    } catch {
      setMessage('Não foi possível gravar. Confira seu acesso e se os registros continuam atuais.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-3 border-t pt-3">
      <h3 className="font-bold">
        Gestão da liderança · {date(span.startDate)} a {date(span.endDate)}
      </h3>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3">
        <select
          className={field}
          aria-label="Ação"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            setPerson('');
            setLoss('');
          }}
        >
          <option value="plano">Plano de desenvolvimento</option>
          <option value="avaliação">Registrar treinamento e avaliação</option>
          <option value="gargalo">Classificar gargalo da máquina</option>
          <option value="perda">Aprovar operador de uma perda</option>
        </select>
        {kind === 'perda' && (
          <select
            aria-label="Perda"
            required
            className={field}
            value={loss}
            onChange={(e) => {
              setLoss(e.target.value);
              setPerson('');
            }}
          >
            <option value="">Escolha uma perda com peso, OP e operador candidato</option>
            {pending
              .filter((l) => l.kg != null && l.kg > 0 && l.orderId && l.count>0)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {date(l.date)} · {l.order} · {l.kg} kg · {l.id}
                </option>
              ))}
          </select>
        )}
        {kind !== 'gargalo' && (
          <select
            aria-label="Operador para registro"
            required
            className={field}
            value={person}
            onChange={(e) => setPerson(e.target.value)}
          >
            <option value="">Escolha o operador</option>
            {people.map((p) => (
              <option key={p.name}>{p.name}</option>
            ))}
          </select>
        )}
        {training && person && (
          <p>
            Ritmo no período · {fmt(summary?.kgPerHour, ' kg/h')}{' '}
            {baseline && (
              <>
                {' '}
                · Antes do plano ({date(baseline.end_day)}) · {fmt(baseline.actual, ' kg/h')} · Meta{' '}
                {fmt(baseline.goal, ' kg/h')}
                {summary?.kgPerHour != null && baseline.actual != null && (
                  <> · Variação {fmt(summary.kgPerHour - baseline.actual, ' kg/h')}</>
                )}
              </>
            )}
          </p>
        )}
        {training && person && evidence.length > 1 && (
          <div className="overflow-hidden min-w-0">
            <p>Ritmo em planos e avaliações · kg/h por fim de período</p>
            <ResponsiveContainer width="100%" height={190}>
              <LineChart data={evidence}>
                <XAxis dataKey="end_day" tickFormatter={(v) => date(v).slice(0, 5)} />
                <YAxis />
                <Tooltip />
                <Line dataKey="actual" name="Registrado" stroke="#0f766e" isAnimationActive={false} />
                <Line dataKey="goal" name="Meta" stroke="#b45309" isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {kind === 'gargalo' && (
          <select aria-label="Origem do gargalo" className={field} name="subject" required>
            {[
              'Não identificada',
              'Operação',
              'Manutenção',
              'Matéria-prima',
              'Planejamento',
              'Qualidade',
              'Regulagem e preparação',
              'Falta de programação',
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
        {training && (
          <input
            name="subject"
            className={field}
            required
            maxLength={500}
            placeholder={kind === 'plano' ? 'Dificuldade identificada' : 'Treinamento realizado e data'}
          />
        )}
        {kind === 'plano' && (
          <div className="flex flex-wrap gap-2">
            <input className={field} required name="owner" placeholder="Responsável" />
            <input
              className={field}
              type="number"
              min="0.01"
              step="0.01"
              required
              name="goal"
              placeholder="Meta em kg/h"
            />
            <label>
              Prazo <input className={field} type="date" required name="due" />
            </label>
          </div>
        )}
        <textarea
          key={kind}
          name="notes"
          className={field}
          maxLength={1500}
          required
          placeholder={
            kind === 'perda'
              ? 'Evidência do horário e do operador no Iniflex'
              : 'Evidência, ação proposta ou resultado observado'
          }
        />
        {kind === 'perda' && (
          <label>
            <input type="checkbox" required key={loss + person} /> Confirmei o horário e o operador na origem. A
            aprovação atualiza o vínculo no portal. O IEO depende também de horário compatível e matrícula confirmada.
          </label>
        )}
        <button className={btn} disabled={saving}>
          {saving ? 'Salvando…' : kind === 'perda' ? 'Aprovar vínculo e recalcular' : 'Salvar registro'}
        </button>
      </form>
      {message && <p role="alert">{message}</p>}
      <details>
        <summary className="cursor-pointer">
          Histórico administrativo · {records.length} registros entre os últimos 500
        </summary>
        {records.map((r) => (
          <div className="border-t py-2" key={r.id}>
            <b>
              {date(r.created_at)} · {r.person} · {r.kind}
            </b>
            <p>
              {r.subject} · {r.notes}
            </p>
            <p>
              {date(r.start_day)} a {date(r.end_day)} · {fmt(r.actual, r.kind === 'perda' ? ' kg' : ' kg/h')}{' '}
              {r.goal != null && (
                <>
                  {' '}
                  · Meta {r.goal} kg/h · {r.owner_name} · Prazo {date(r.due_day!)}
                </>
              )}
            </p>
          </div>
        ))}
      </details>
    </div>
  );
}
