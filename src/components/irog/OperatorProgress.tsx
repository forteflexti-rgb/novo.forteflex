import { previewText, previewNote } from '../../lib/irog/preview';
import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../../lib/api';
import type { OperatorDetail } from '../../lib/irog/operators';
import { comparable, opportunities, priorPeriod } from '../../lib/irog/progress';
import { dayClosed } from '../../lib/mes/monitor';

const num = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const date = (s: string) => s.split('-').reverse().join('/');
const metrics = [
  ['efficiencyIndexPercent', 'Eficiência (IEO)', '%'],
  ['performancePercent', 'Desempenho contra a meta', '%'],
  ['utilizationPercent', 'Aproveitamento do turno', '%'],
  ['qualityPercent', 'Qualidade', '%'],
  ['kgPerHour', 'Ritmo apontado', 'kg/h'],
  ['avgKgPerShiftHour', 'Produção por hora de turno', 'kg/h'],
  ['targetKgPerHour', 'Meta das ordens', 'kg/h'],
] as const;

type CalendarComparison = { startDate: string; endDate: string; detail: OperatorDetail | null; partial: boolean };
export function OperatorProgress({
  detail,
  start,
  end,
  calendar,
  children,
}: {
  detail: OperatorDetail;
  start: string;
  end: string;
  calendar?: CalendarComparison;
  children?: React.ReactNode;
}) {
  const span = calendar ?? priorPeriod(start, end);
  const machine = detail.resourceIds?.length === 1 ? detail.resourceIds[0] : null;
  const [loaded, setBefore] = useState<OperatorDetail | null>();
  const before = calendar ? calendar.detail : loaded;
  const [failed, setFailed] = useState(false);
  const s = detail.summary;
  useEffect(() => {
    let active = true;
    if (calendar || !machine || !span) return;
    api
      .getOperatorEfficiency({ ...span, machineId: machine, includeDemo: false })
      .then((r) => {
        if (active) setBefore(r.detail(s.name));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [machine, start, end, s.name]);
  if (!machine)
    return (
      <p className="p-3 bg-amber-50 text-amber-900">
        Escolha uma máquina no filtro para comparar a evolução individual.
      </p>
    );
  if (!span) return <p>Escolha o início e o fim do período.</p>;
  const conflicting = new Set([...(detail.operatorIds ?? []), ...(before?.operatorIds ?? [])]).size > 1;
  const prior = conflicting ? undefined : before?.summary;
  const valid = before && comparable(detail, before);
  const partial = calendar?.partial || !dayClosed(end, Date.now());
  const delta = valid ? s.efficiencyIndexPercent! - prior!.efficiencyIndexPercent! : null;
  const { items, losses } = opportunities(detail);
  const top = items[0],
    loss = losses[0],
    stop = detail.shiftStops?.[0];
  const gap = s.shiftMinutes - s.workedMinutes;
  const warnings = [...(detail.issues ?? []), ...(before?.issues ?? []).map((x) => 'Período anterior — ' + x)];
  if (conflicting) warnings.push('cadastros diferentes para o mesmo nome');
  const changes = valid
    ? metrics
        .slice(1, 4)
        .map(([key, label]) => ({ label, value: Number((s[key]! - prior![key]!).toFixed(2)) }))
        .sort((a, b) => a.value - b.value)
    : [];
  const best = changes.at(-1),
    worst = changes[0];
  const previousItem =
    top && before?.items.find((i) => i.productId === top.productId && i.unit === top.unit && !i.timeIsEstimated);
  const message = failed
    ? 'Falha ao consultar o período anterior. Use Atualizar.'
    : before === undefined
      ? 'Consultando o período anterior…'
      : !before
        ? 'Sem histórico com o mesmo nome nesta máquina.'
        : !valid
          ? 'Comparação pendente de conferência.'
          : delta === 0
            ? 'IEO estável'
            : (delta! > 0 ? 'IEO subiu ' : 'IEO caiu ') + num(Math.abs(delta!)) + ' p.p.';
  return (
    <section className="operator-progress rounded-xl border border-slate-200 overflow-hidden text-sm text-slate-800">
      <div className="bg-navy-900 text-white p-4 sm:p-5 flex flex-wrap justify-between items-start gap-3">
        <div>
          <div className="text-xs tracking-wider font-medium">EVOLUÇÃO NA MÁQUINA {s.machines.join(', ')}</div>
          <h4 className="font-bold text-xl mt-1">{s.name}</h4>
          <p className="mt-1 text-sm">
            {date(start)} a {date(end)} {partial ? '· Período em aberto' : ''}
          </p>
        </div>
        <button
          type="button"
          disabled={!failed && before === undefined}
          onClick={() => window.print()}
          className="print:hidden inline-flex gap-2 items-center border border-white/50 rounded-lg py-2 px-3 text-xs"
        >
          <Printer size={15} />
          Imprimir ou salvar PDF
        </button>
      </div>
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex gap-3 flex-wrap items-center justify-between">
          <p role="status" className="font-semibold text-base">
            {message}
            {partial && valid ? ' · parcial' : ''}
          </p>
          <span className="text-xs">
            {span.startDate
              ? 'Anterior · ' + date(span.startDate) + ' a ' + date(span.endDate)
              : 'Início do histórico'}
          </span>
        </div>
        {valid && (
          <div className="space-y-2 text-xs">
            {(
              [
                ['Anterior', prior!.efficiencyIndexPercent!],
                ['Atual', s.efficiencyIndexPercent!],
              ] as const
            ).map(([label, n]) => (
              <div key={label} className="grid grid-cols-[4rem_1fr_4rem] items-center gap-2">
                <span>IEO {label.toLowerCase()}</span>
                <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={label === 'Atual' ? 'bg-blue-600 h-full' : 'bg-slate-400 h-full'}
                    style={{
                      width:
                        (100 * n) / Math.max(100, s.efficiencyIndexPercent!, prior!.efficiencyIndexPercent!) + '%',
                    }}
                  />
                </div>
                <strong className="text-right">{num(n)}%</strong>
              </div>
            ))}
            {best && best.value > 0 && (
              <p>
                Maior avanço · {best.label} (+{num(best.value)} p.p.)
              </p>
            )}
            {worst && worst.value < 0 && (
              <p>
                Maior queda · {worst.label} ({num(worst.value)} p.p.)
              </p>
            )}
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-2 text-xs">
          {(
            [
              ['Atual', s],
              ['Anterior', prior],
            ] as const
          ).map(([label, row]) => (
            <div key={label} className="bg-slate-50 p-3 rounded-lg">
              <b>{label}</b>{' '}
              {row ? (
                <>
                  · {num(row.shiftMinutes / 60)} h de turno · {row.records} registros · {num(row.producedKg)} kg ·{' '}
                  {num(row.standardCoveragePercent)}% com meta
                </>
              ) : (
                '· Sem base'
              )}
            </div>
          ))}
        </div>
        {warnings.length > 0 && (
          <p className="bg-amber-50 p-3 text-xs text-amber-950 rounded-lg">
            Conferir antes de comparar · {warnings.join(' • ')}
          </p>
        )}
        <table className="w-full text-xs sm:text-sm tabular-nums text-right">
          <thead>
            <tr className="text-slate-500">
              <th className="text-left">Indicador</th>
              <th>Anterior</th>
              <th>Atual</th>
              <th>Variação</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(([key, label, unit]) => {
              const a = prior?.[key],
                b = s[key];
              const d = valid && a != null && b != null ? Number((b - a).toFixed(2)) : null;
              return (
                <tr key={key} className="border-b border-slate-100">
                  <th className="text-left py-2 font-medium">
                    {label} <span className="text-xs text-slate-500">({unit})</span>
                  </th>
                  <td>{prior?.preview && (key==='qualityPercent' || key==='efficiencyIndexPercent') ? previewText(prior,key) : num(a)}</td>
                  <td className="font-semibold">{s.preview && (key==='qualityPercent' || key==='efficiencyIndexPercent') ? previewText(s,key) : num(b)}</td>
                  <td>{d === null ? '—' : (d > 0 ? '+' : '') + num(d) + (unit === '%' ? ' p.p.' : '')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {(s.preview || prior?.preview) && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-950">{previewNote}</p>}
        {children}
        <h5 className="font-bold text-base">Pontos para a conversa com o operador</h5>
        <div className="grid gap-3 lg:grid-cols-3 text-xs leading-relaxed">
          <div className="border-l-4 border-blue-500 bg-slate-50 p-3">
            <b>Ritmo por produto</b>
            {top && detail.summary.standardCoveragePercent === 100 && !detail.issues?.length ? (
              <>
                <p className="font-semibold mt-1">
                  {top.productName} · {num(top.targetPercent)}% da meta
                </p>
                <p>
                  {num(top.actualPerHour)} de {num(top.targetPerHour)} {top.unit}/h. Maior diferença acumulada
                  abaixo da meta, equivalente a {num(top.gap)} min.
                </p>
                {valid && previousItem?.targetPercent != null && (
                  <p>Mesmo produto antes · {num(previousItem.targetPercent)}% da meta.</p>
                )}
                <p>Conferir especificação, regulagem e meta da OP antes de repetir o lote.</p>
              </>
            ) : (
              <p>
                {detail.issues?.length
                  ? 'Validar a base antes de apontar um desvio.'
                  : 'Nenhum desvio abaixo da meta em itens identificados com tempo não estimado.'}
              </p>
            )}
          </div>
          <div className="border-l-4 border-amber-500 bg-slate-50 p-3">
            <b>Tempo de turno</b>
            <p>
              {gap > 0
                ? num(gap) + ' min de turno sem apontamento de produção.'
                : gap < 0
                  ? 'Horas apontadas superam o turno. Conferir rateio.'
                  : 'Sem diferença entre turno e apontamentos.'}
            </p>
            {stop ? (
              <p>
                Maior motivo de parada da máquina nas janelas de turno · {stop.name} ({num(stop.minutes)} min).
                Conferir com a liderança, inclusive nos turnos compartilhados.
              </p>
            ) : (
              <p>Revisar paradas, intervalos e apontamentos com a liderança.</p>
            )}
          </div>
          <div className="border-l-4 border-teal-600 bg-slate-50 p-3">
            <b>Perdas registradas</b>
            <p>{s.lossKg == null ? 'Sem peso de perda comparável.' : num(s.lossKg) + ' kg no período.'}</p>
            {loss ? (
              <p>
                Maior motivo · {loss[0]} ({num(loss[1])} kg). Revisar a ocorrência, a matéria-prima e o
                procedimento de partida com a equipe.
              </p>
            ) : (
              <p>Nenhum motivo com peso positivo identificado.</p>
            )}
          </div>
        </div>
        <p className="text-xs text-slate-600">
          Comparação pelo nome do Iniflex na mesma máquina,{' '}
          {calendar ? 'em períodos de calendário consecutivos.' : 'em períodos consecutivos de igual duração.'}{' '}
          Confira homônimos, volume de horas, produtos e turnos. Os dados indicam pontos a investigar. Uma parada,
          perda ou diferença de ritmo não comprova erro individual.
        </p>
      </div>
    </section>
  );
}
