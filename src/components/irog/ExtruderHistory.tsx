import { previewText, previewNote } from '../../lib/irog/preview';
import { Management101 } from './Management101';
import { OperatorCalculation } from '../CalculationHelp';
import React, { useState, useEffect, useMemo } from 'react';
import { RefreshCw } from 'lucide-react';
import { loadExtruderHistory } from '../../lib/irog/supabaseApi';
import { buildIrogOverview, type IrogSourceData } from '../../lib/irog/overview';
import {
  compare101,
  lastClosed,
  only101,
  orderRates,
  reviewLosses101,
  periods,
  series101,
  type Scale,
  type Slice,
} from '../../lib/irog/extruderHistory';
import { action101, opportunities, recurringSignals } from '../../lib/irog/progress';
import { OperatorProgress } from './OperatorProgress';
import { IrogCalculationMemoryModal } from './IrogCalculationMemoryModal';
import type { CatalogData } from '../../types';

const number = (n: number | null | undefined, suffix = '') =>
  n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + suffix;
const fmt = (s: string) => s.slice(8) + '/' + s.slice(5, 7);
const label = (span: Slice) =>
  span.startDate === span.endDate ? fmt(span.startDate) : fmt(span.startDate) + ' – ' + fmt(span.endDate);
const field = 'block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm mt-1 text-slate-900 max-w-full';

export default function ExtruderHistory({ catalog, admin = false }: { catalog: CatalogData; admin?: boolean }) {
  const id = only101(catalog.machines);
  const [scale, setScale] = useState<Scale>('semana');
  const [end, setEnd] = useState(() => lastClosed());
  const [name, setName] = useState('__all__');
  const [selection, setSelection] = useState<{ key: string; index: number }>();
  const [refresh, setRefresh] = useState(0);
  const ranges = useMemo(() => periods(end, scale), [end, scale]);
  const [data, setData] = useState<{ key: string; source: IrogSourceData }>();
  const [error, setError] = useState(false);
  const key = JSON.stringify([id, scale, end, refresh]);
  const valid = !!id && !!ranges.length && end <= lastClosed() && end >= '2000-01-01';
  useEffect(() => {
    let active = true;
    setError(false);
    if (!valid || !id) return;
    loadExtruderHistory(id, ranges[0].startDate, end)
      .then((source) => {
        if (!source.operatorShifts?.some((s) => s.resource_id === id)) throw new Error();
        if (active) setData({ key, source });
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [key, valid]);
  const source = data?.key === key ? data.source : null;
  const series = useMemo(() => (source ? series101(source, ranges) : []), [source, ranges]);
  const names = [...new Set(series.flatMap((group) => group.result.ranking.map((r) => r.name)))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );
  const chosen = selection?.key === key ? selection.index : undefined;
  const latest = series.map((s) => s.result.ranking.length > 0).lastIndexOf(true);
  const index = chosen ?? latest;
  if (!id)
    return (
      <p role="alert">
        Não foi possível identificar uma única extrusora ativa com o código 101. Confira o cadastro e o acesso do
        perfil.
      </p>
    );
  return (
    <div className="space-y-4 text-slate-800">
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="font-bold text-xl text-navy-900">Extrusora 101 · Desempenho da operação</h2>
        <p className="text-xs text-slate-600 mt-1">
          Apontamentos da API Iniflex. O dia de produção fecha às 06h de São Paulo. Semanas de segunda a domingo.
        </p>
        <p className="mt-3 text-sm">
          Escolha um nome para ver a evolução individual ou <b>Todos</b> para acompanhar os resultados da máquina.
          Os indicadores vêm dos apontamentos do Iniflex.
        </p>
        <div className="flex flex-wrap gap-4 items-end mt-4 text-xs">
          <label>
            Histórico
            <select className={field} value={scale} onChange={(e) => setScale(e.target.value as Scale)}>
              <option value="dia">14 dias</option>
              <option value="semana">8 semanas</option>
              <option value="mês">6 meses</option>
              {['30', '60', '90'].map((n) => (
                <option key={n} value={n}>
                  Últimos {n} dias
                </option>
              ))}
            </select>
          </label>
          <label>
            Até o dia
            <input
              type="date"
              className={field}
              value={end}
              min="2000-01-01"
              max={lastClosed()}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label className="max-w-full">
            Operador
            <select
              className={field}
              value={name === '__all__' || names.includes(name) ? name : ''}
              onChange={(e) => setName(e.target.value)}
            >
              <option value="">Escolha o operador</option>
              <option value="__all__">Todos</option>
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <button
            className="inline-flex items-center gap-2 py-2 font-semibold text-blue-700"
            onClick={() => setRefresh((x) => x + 1)}
          >
            <RefreshCw size={15} />
            Atualizar
          </button>
        </div>
      </section>
      {series.some(p => p.reportOnly) && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
        Há dias cobertos por relatório Iniflex. O relatório histórico está preservado fora dos indicadores da API. O histórico individual usa apenas a API e marca esses períodos como parciais.
      </p>}
      {!valid ? (
        <p>Escolha uma data já encerrada.</p>
      ) : error ? (
        <p role="alert">
          Confira a conexão, as permissões e os turnos cadastrados na extrusora 101. Não foi possível montar a
          ficha.
        </p>
      ) : !source ? (
        <p role="status">Consultando a extrusora 101…</p>
      ) : !names.length ? (
        <p>Nenhum operador identificado na API para as datas escolhidas.</p>
      ) : name === '__all__' ? (
        <>
          <Comparison
            series={series}
            names={names}
            index={index}
            onSelect={(i) => setSelection({ key, index: i })}
            onOpen={setName}
          />
          <Management101
            key={key + ':' + index}
            source={source}
            series={series}
            index={index}
            names={names}
            admin={admin}
            refresh={() => setRefresh((x) => x + 1)}
          />
        </>
      ) : names.includes(name) ? (
        <HistoryResults
          initialIndex={index}
          key={key + name}
          source={source}
          series={series}
          name={name}
          id={id}
        />
      ) : (
        <p>Selecione Todos para o painel executivo ou um operador para abrir a ficha.</p>
      )}
    </div>
  );
}

export function HistoryResults({
  initialIndex,
  source,
  series,
  name,
  id,
}: {
  initialIndex?: number;
  source: IrogSourceData;
  series: ReturnType<typeof series101>;
  name: string;
  id: string;
}) {
  const rows = useMemo(
    () => series.map(({ span, result }) => ({ span, detail: result.detail(name) })),
    [series, name],
  );
  const [index, setIndex] = useState(() =>
    initialIndex != null && rows[initialIndex]?.detail
      ? initialIndex
      : rows.map((r) => !!r.detail).lastIndexOf(true),
  );
  const [memory, setMemory] = useState(false);
  const { span, detail } = rows[index];
  const previous = rows[index - 1];
  const metric = useMemo(
    () =>
      buildIrogOverview(source, {
        startDate: span.startDate,
        endDate: span.endDate,
        machineId: id,
        includeDemo: false,
      }).machines.find((m) => m.id === id),
    [span, source, id],
  );
  const orders = useMemo(() => orderRates(source, series[index].events, name), [source, index, name, series]);
  const [pendingKey, setPendingKey] = useState('');
  const periodKey = JSON.stringify([name, span.startDate, span.endDate]);
  const pending = orders.filter((o) => o.checks.length);
  const showPending = pending.length > 0 && pendingKey === periodKey;
  const priority = orders.filter((o) => (o.difference ?? 0) >= 1).sort((a, b) => b.difference! - a.difference!)[0];
  if (!detail) return null;
  const max = Math.max(100, ...rows.map((r) => r.detail?.summary.efficiencyIndexPercent ?? 0));
  const homonyms = new Set(rows.flatMap((r) => r.detail?.operatorIds ?? [])).size > 1;
  if (homonyms)
    return (
      <p role="alert">
        Há cadastros diferentes com o mesmo nome. Confirme a identificação no Iniflex antes de comparar.
      </p>
    );
  const { shared, focus } = action101(detail, span.partial);
  const { ieo, delta } = compare101(series, index, [name])[0];
  const s = detail.summary;
  const { samples, signals } = recurringSignals(rows.slice(0, index + 1));
  const losses = opportunities(detail).losses;
  const unidentified = reviewLosses101(source, series[index]);
  const lossTotal = losses.reduce((n, [, kg]) => n + kg, 0);
  const chart = (
    <div className="space-y-2">
      <h5 className="font-bold">Histórico de eficiência · Extrusora 101</h5>
      <div className="grid grid-cols-[1fr_2fr_1fr_1fr] gap-1 text-xs font-semibold text-slate-500">
        <span>Período</span>
        <span>IEO</span>
        <span>kg/h</span>
        <span>Perda</span>
      </div>
      {rows.map(({ span: p, detail: d }, i) => {
        const s = d?.summary;
        const ieo = d?.issues?.length ? null : s?.efficiencyIndexPercent;
        const loss = s && s.lossKg != null && s.producedKg > 0 ? (s.lossKg / s.producedKg) * 100 : null;
        return (
          <button
            type="button"
            key={p.startDate}
            disabled={!d}
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
            className={
              'w-full text-left grid grid-cols-[1fr_2fr_1fr_1fr] items-center gap-1 p-1 text-xs rounded-md tabular-nums disabled:text-slate-400 ' +
              (index === i ? 'bg-blue-50 font-bold' : 'hover:bg-slate-50')
            }
          >
            <span>
              {label(p)}
              {p.partial ? ' *' : ''}
            </span>
            <span className="flex items-center gap-2">
              <span className="hidden sm:block flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                <span className="block h-full bg-teal-600" style={{ width: ((ieo ?? 0) / max) * 100 + '%' }} />
              </span>
              {ieo == null ? (d ? previewText(s,'efficiencyIndexPercent') : 'Sem dados') : number(ieo, '%')}
            </span>
            <span>{number(s?.kgPerHour)}</span>
            <span>{number(d?.issues?.length ? null : loss, '%')}</span>
          </button>
        );
      })}
      <p className="text-xs text-slate-500">
        * Período parcial. <span className="print:hidden">Clique em uma linha para abrir a ficha.</span> Cada IEO é
        recalculado pelos apontamentos. Perda em kg sobre o peso produzido.
      </p>
    </div>
  );
  return (
    <>
      <OperatorCalculation detail={detail} title={name + ' · Extrusora 101 · ' + label(span)} />
      <div className="rounded-xl bg-white p-4 border border-slate-200 flex flex-wrap justify-between gap-3 items-center text-sm">
        <span>Máquina 101 · {label(span)} · IROG da máquina · API Iniflex</span>
        <button disabled={!metric} className="font-bold text-blue-700" onClick={() => setMemory(true)}>
          IROG {number(metric?.irogPercent, '%')} {metric?.incompleteCount ? '· parcial' : ''} · Ver cálculo
        </button>
      </div>
      <IrogCalculationMemoryModal entity={memory ? (metric ?? null) : null} onClose={() => setMemory(false)} />
      <OperatorProgress
        key={span.startDate}
        detail={detail}
        start={span.startDate}
        end={span.endDate}
        calendar={{
          startDate: previous?.span.startDate ?? '',
          endDate: previous?.span.endDate ?? '',
          detail: previous?.detail ?? null,
          partial: span.partial,
        }}
      >
        <section className="rounded-xl p-4 bg-teal-50 text-teal-950 space-y-2 break-inside-avoid">
          <h3 className="text-lg font-bold">Seu resultado na Extrusora 101</h3>
          <p>
            {ieo == null
              ? s.preview?.efficiencyIndexPercent != null ? 'Sua eficiência estimada é ' + previewText(s,'efficiencyIndexPercent') + '.' : 'Sua eficiência está pendente de conferência.'
              : (span.partial ? 'Sua eficiência parcial foi de ' : 'Sua eficiência foi de ') +
                number(ieo, '%') +
                '.'}{' '}
            {delta != null &&
              (delta === 0
                ? 'O índice ficou estável.'
                : (delta > 0 ? 'Subiu ' : 'Caiu ') +
                  number(Math.abs(delta), ' pontos percentuais em relação ao período anterior.'))}
          </p>
          <p>
            Você produziu <b>{number(s.producedKg, ' kg')}</b> em{' '}
            {number(s.workedMinutes / 60, ' horas apontadas')}. Ritmo médio de{' '}
            <b>{number(s.kgPerHour, ' kg/h')}</b>.{' '}
            {s.standardCoveragePercent === 100 && s.targetKgPerHour != null && (
              <>Meta média das ordens · {number(s.targetKgPerHour, ' kg/h')}.</>
            )}
          </p>
          <p>
            <b>Próximo passo</b> · {focus[2]}
          </p>
          <p className="text-xs">
            Este resultado mede o trabalho na máquina no período selecionado. Considere o produto, as paradas e as
            condições do turno na conversa com a liderança.
          </p>
        </section>
        {chart}
        {unidentified.length > 0 && (
          <p className="rounded-lg bg-amber-50 text-amber-950 p-3 text-sm">
            <b>Perdas sem operador identificado na 101</b> · {unidentified.length} registro(s) ·{' '}
            {number(
              unidentified.reduce((s, l) => s + Number(l.kg ?? 0), 0),
              ' kg',
            )}{' '}
            com peso informado. Total da máquina no período, sem atribuição individual. Confira o vínculo no
            Iniflex antes de avaliar a qualidade.
          </p>
        )}
        <section className="rounded-lg border p-3 text-sm break-inside-avoid">
          <h3 className="font-bold">Conferência das ordens</h3>
          <p>
            {orders.length - pending.length} de {orders.length} grupos com ritmo comparável à meta. Registros sem
            OP formam um único grupo.
          </p>
          {pending.length > 0 && (
            <p className="text-amber-900 mt-1">
              {pending.length} grupo(s) fora da comparação. Confira peso, horários, rateio e meta em Ritmo por
              ordem.
            </p>
          )}
        </section>
        <section className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm break-inside-avoid">
          <h3 className="font-bold text-teal-900">Plano de acompanhamento · {label(span)}</h3>
          <p className="my-2">
            <b>{focus[0]}</b> · {focus[1]}
          </p>
          <p>{focus[2]}</p>
          <p className="mt-2 text-xs">
            Turnos compartilhados · {shared.length} de {detail.shiftCredits?.length ?? 0} com crédito. A parcela de
            tempo reflete os apontamentos. Paradas do turno exigem análise da equipe.
          </p>
        </section>
        <section className="bg-white border border-slate-200 rounded-xl p-4 text-sm">
          <h3 className="font-bold">Gargalos recorrentes</h3>
          <p className="text-slate-600 my-2">
            Até {label(span)} · {samples} períodos completos com registros do operador na janela exibida. Cada
            motivo ou produto conta uma vez por período.
          </p>
          {samples < 2 ? (
            <p>São necessários dois períodos completos com dados.</p>
          ) : !signals.length ? (
            <p>Nenhum sinal se repetiu nos registros disponíveis.</p>
          ) : (
            <>
              {signals.map((r) => (
                <div
                  key={JSON.stringify(r)}
                  className="flex flex-wrap justify-between gap-2 py-2 border-t border-slate-100"
                >
                  <span>
                    {r.kind} · <b>{r.name}</b>
                  </span>
                  <span>
                    <b>
                      {r.count} de {samples} períodos
                    </b>{' '}
                    · {number(r.total, ' ' + r.unit)}
                  </span>
                </div>
              ))}
              <p className="text-xs text-slate-600 mt-2">
                O ritmo soma os minutos acima do padrão nos itens abaixo da meta, sem tempos estimados. Paradas
                podem envolver outras pessoas no turno. Os tempos podem se sobrepor. Revise o motivo com a equipe e
                acompanhe se volta a ocorrer no próximo período.
              </p>
            </>
          )}
        </section>
      </OperatorProgress>
      {unidentified.length > 0 && (
        <details className="rounded-xl bg-white border border-amber-300 p-4 text-sm">
          <summary className="cursor-pointer font-bold text-amber-900">
            Conferir perdas por ordem e data ({unidentified.length})
          </summary>
          <p className="my-3">
            Todas as perdas da 101 sem operador neste período. Confira o horário original da perda no Iniflex e
            compare com o início e o fim dos apontamentos. Mesmo um único nome na ordem e data não confirma quem
            operava no momento.
          </p>
          {unidentified.map((l) => (
            <div key={l.id} className="flex flex-wrap gap-2 justify-between py-2 border-t border-slate-200">
              <b>
                {fmt(l.date)} · {l.order} · {number(l.kg, ' kg')}
              </b>
              <span>{l.reason}</span>
            </div>
          ))}
        </details>
      )}
      {shared.length > 0 && (
        <details className="bg-white border border-slate-200 rounded-xl p-4 text-sm">
          <summary className="cursor-pointer font-bold">
            Conferir rateio dos turnos compartilhados ({shared.length})
          </summary>
          <p className="my-2">
            A parcela é calculada pelos minutos apontados pelo operador divididos pela soma dos minutos de todos os
            operadores no turno. Ordens simultâneas da mesma pessoa contam uma vez. O peso permanece individual.
          </p>
          {shared.map((c) => (
            <div key={c.key} className="flex flex-wrap justify-between gap-2 border-t py-2">
              <b>
                {fmt(c.date)} · {c.code}
              </b>
              <span>
                {number(c.worked, ' min')} apontados · {number(c.share * 100, '%')} do turno
              </span>
              <span>
                {number(c.credited, ' min')} atribuídos de {number(c.net, ' min')}
              </span>
            </div>
          ))}
        </details>
      )}
      <div className="grid lg:grid-cols-2 gap-4 text-sm">
        <section className="rounded-xl bg-white p-4 border border-slate-200">
          <h3 className="font-bold">Paradas da 101 nos turnos do operador</h3>
          <p className="text-xs text-slate-500 my-2">
            Inclui turnos compartilhados. Cada parada encerrada conta uma vez por motivo. Os tempos de motivos
            diferentes podem coincidir.
          </p>
          {!detail.shiftStops?.length && <p>Sem paradas encerradas identificadas.</p>}
          {detail.shiftStops?.map((r) => (
            <div key={r.name} className="flex flex-wrap justify-between gap-2 py-2 border-t border-slate-100">
              <span>{r.name}</span>
              <strong>
                {r.count} registro(s) · {number(r.minutes, ' min')}
              </strong>
            </div>
          ))}
        </section>
        <section className="rounded-xl bg-white p-4 border border-slate-200">
          <h3 className="font-bold">Perdas por motivo</h3>
          <p className="text-xs text-slate-500 my-2">
            Participação no peso de perdas identificado no período. Conferir a causa com a equipe.
          </p>
          {!losses.length && <p>Sem perdas com peso positivo identificado.</p>}
          {losses.map(([reason, kg]) => (
            <div key={reason} className="py-2 border-t border-slate-100">
              <div className="flex flex-wrap justify-between gap-2">
                <span>{reason}</span>
                <strong>
                  {number(kg, ' kg')} · {number((100 * kg) / lossTotal, '%')}
                </strong>
              </div>
              <div className="mt-1 h-1.5 bg-amber-100 rounded">
                <div className="bg-amber-500 h-full rounded" style={{ width: (100 * kg) / lossTotal + '%' }} />
              </div>
            </div>
          ))}
        </section>
      </div>
      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <h3 className="font-bold">Ritmo por ordem · {label(span)}</h3>
        <p className="text-xs text-slate-500 my-2">
          Tempo compartilhado entre ordens simultâneas é rateado. Metas ausentes ou ambíguas ficam em branco (—).
        </p>
        {priority && (
          <p className="bg-amber-50 text-amber-950 rounded-lg p-3 mb-3 text-sm">
            Maior diferença acima do tempo previsto entre as ordens comparáveis ·{' '}
            <b>
              OP {priority.number} · {number(priority.difference, ' min')}
            </b>
            {priority.shared ? ' (com rateio)' : ''}. Confira o produto, as paradas e as condições da máquina com a
            equipe. A diferença sozinha não indica erro do operador.
          </p>
        )}
        {pending.length > 0 && (
          <button
            type="button"
            className="mb-3 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-sm font-semibold"
            role="switch"
            aria-checked={showPending}
            onClick={() => setPendingKey(showPending ? '' : periodKey)}
          >
            Somente pendências ({pending.length}) · {showPending ? 'ativado' : 'desativado'}
          </button>
        )}
        <p className="text-xs mb-2">Selecione uma OP para conferir seus apontamentos.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right whitespace-nowrap">
            <thead>
              <tr>
                {['OP', 'Peso (kg)', 'Minutos', 'Real (kg/h)', 'Meta (kg/h)', 'Meta atingida'].map((h) => (
                  <th key={h} className="p-2">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(showPending ? pending : orders).map((o) => (
                <OrderRow key={JSON.stringify([name, index, o.number])} order={o} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

const clock = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const stamp = (date: string | null) =>
  date && Number.isFinite(Date.parse(date)) ? clock.format(new Date(date)) : '—';
const methods = {
  exclusive: 'Exclusivo',
  std_proportional: 'Rateio por tempo padrão',
  weight_proportional: 'Rateio por peso',
  equal_split: 'Rateio igual',
};
function OrderRow({ order: o }: { order: ReturnType<typeof orderRates>[number] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className="border-t border-slate-100">
        <td className="p-2">
          <button
            type="button"
            className="font-semibold text-blue-700 underline py-2"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {o.number || 'Sem OP'}
          </button>
          {o.shared ? ' · rateio' : ''}
          {o.checks.length > 0 && <span className="block text-xs text-amber-800">Conferir</span>}
        </td>
        <td>{number(o.kg)}</td>
        <td>{number(o.minutes)}</td>
        <td>{number(o.rate)}</td>
        <td>{number(o.target)}{o.scheduledTarget && <small className="block">Programação Iniflex</small>}</td>
        <td>{number(o.rate != null && o.target ? (o.rate / o.target) * 100 : null, '%')}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="bg-slate-50 p-3 text-left whitespace-normal">
            <div className="sticky left-0 max-w-[65vw]">
              <h4 className="font-bold">Apontamentos da ordem · {o.count}</h4>
              <p className="my-2">
                {o.difference === null ? (
                  o.checks.join(' · ')
                ) : (
                  <>
                    Para {number(o.kg, ' kg')}, a meta prevê {number((o.kg! * 60) / o.target!, ' min')}. Tempo
                    atribuído de {number(o.minutes, ' min')} ·{' '}
                    <b>
                      {Math.abs(o.difference) < 0.005
                        ? 'Dentro do previsto'
                        : number(Math.abs(o.difference), ' min') +
                          (o.difference > 0 ? ' acima' : ' abaixo') +
                          ' do previsto'}
                    </b>
                    .
                  </>
                )}
              </p>
              <p className="text-xs text-slate-600">
                Horário de Brasília · O tempo atribuído considera o rateio de intervalos simultâneos do operador.
              </p>
              {o.entries.map(({ event: e, product, elapsed, credited, method }) => (
                <div
                  key={e.id}
                  className="border-t border-slate-200 py-3 mt-2 grid md:grid-cols-2 gap-1 break-words"
                >
                  <strong>{product || 'Produto sem identificação'}</strong>
                  <span>
                    {stamp(e.started_at)} → {stamp(e.ended_at)}
                  </span>
                  <span>
                    Quantidade · {number(e.quantity)} {e.unit} · Peso líquido · {number(e.net_weight_kg, ' kg')}
                  </span>
                  <span>
                    {elapsed && credited && method ? (
                      <>
                        Duração · {number(elapsed, ' min')} · Atribuído · {number(credited, ' min')} ·{' '}
                        {methods[method]}
                      </>
                    ) : (
                      'Conferir horários e rateio'
                    )}
                  </span>
                </div>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function Comparison({
  series,
  names,
  index,
  onSelect,
  onOpen,
}: {
  series: ReturnType<typeof series101>;
  names: string[];
  index: number;
  onSelect: (i: number) => void;
  onOpen: (name: string) => void;
}) {
  const rows = useMemo(() => compare101(series, index, names), [series, index, names]);
  const span = series[index].span;
  const before = series[index - 1]?.span;
  const peak = Math.max(100, ...rows.map((r) => r.ieo ?? 0));
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <h3 className="text-lg font-bold">Comparativo dos operadores</h3>
        <span className="rounded-lg bg-teal-50 text-teal-900 px-3 py-2 text-sm font-semibold">
          {label(span)}
          {span.partial ? ' · parcial' : ''} · {series[index].result.ranking.length} com apontamentos
        </span>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Períodos do comparativo">
        {series.map(({ span: p, result }, i) => (
          <button
            type="button"
            key={p.startDate}
            disabled={!result.ranking.length}
            aria-pressed={i === index}
            onClick={() => onSelect(i)}
            className={
              'rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40 ' +
              (i === index ? 'bg-teal-700 text-white border-teal-700' : 'border-slate-200 hover:bg-slate-50')
            }
          >
            {label(p)}
            {p.partial ? ' · parcial' : ''}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-600">
        Selecione um nome para abrir a ficha. A variação do IEO compara cada pessoa com o próprio resultado{' '}
        {before ? 'de ' + label(before) : 'do período anterior'}, em pontos percentuais. Exige dois períodos
        completos e comparáveis.
      </p>
      <div className="overflow-x-auto">
        <table aria-label="Resultados por operador" className="w-full text-sm text-right whitespace-nowrap">
          <thead>
            <tr className="bg-slate-50 text-slate-600">
              {[
                'Operador',
                'IEO',
                'Variação',
                'Produção (kg)',
                'Horas apontadas',
                'Real (kg/h)',
                'Meta (kg/h)',
                'Desempenho',
                'Aproveitamento',
                'Qualidade',
                'Perdas vinculadas (kg)',
              ].map((h, i) => (
                <th scope="col" key={h} className={'p-3 ' + (!i ? 'text-left sticky left-0 bg-slate-50' : '')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, summary: s, ieo, delta, issues, ambiguous }) => (
              <tr key={name} className="border-t border-slate-200">
                <th
                  scope="row"
                  className="p-3 text-left sticky left-0 bg-white max-w-[10rem] whitespace-normal break-words"
                >
                  <button
                    type="button"
                    disabled={!s}
                    onClick={() => onOpen(name)}
                    className="text-left text-blue-700 underline disabled:no-underline disabled:text-slate-500"
                  >
                    {name}
                  </button>
                </th>
                {!s ? (
                  <td colSpan={10} className="text-left p-3 text-slate-500">
                    {ambiguous ? 'Conferir cadastros' : 'Sem apontamentos'}
                  </td>
                ) : (
                  <>
                    <td className="p-3 font-bold min-w-28">
                      {ieo == null ? previewText(s,'efficiencyIndexPercent') : number(ieo, '%')}
                      {ieo != null && (
                        <div className="mt-1 rounded bg-slate-100 h-1.5">
                          <div
                            className="bg-teal-600 rounded h-full"
                            style={{ width: (100 * ieo) / peak + '%' }}
                          />
                        </div>
                      )}
                    </td>
                    <td
                      className={
                        'p-3 ' + (delta == null || !delta ? '' : delta > 0 ? 'text-teal-700' : 'text-amber-800')
                      }
                    >
                      {delta != null && delta > 0 ? '+' : ''}
                      {number(delta, ' p.p.')}
                    </td>
                    {[
                      number(s.producedKg),
                      number(s.workedMinutes / 60),
                      number(s.kgPerHour),
                      number(s.targetKgPerHour),
                      number(s.performancePercent, '%'),
                      number(s.utilizationPercent, '%'),
                      s.qualityPercent == null ? previewText(s,'qualityPercent') : number(s.qualityPercent, '%'),
                      number(s.lossKg),
                    ].map((v, i) => (
                      <td key={i} className="p-3">
                        {v}
                      </td>
                    ))}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-600">
        {previewNote} O traço indica dado indisponível. Produtos, metas
        e tempo de turno podem variar entre operadores.
      </p>
      {rows.some((r) => r.issues.length > 0) && (
        <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
          <b>Pendências para conferência</b>
          {rows
            .filter((r) => r.issues.length)
            .map((r) => (
              <p key={r.name}>
                <strong>{r.name}</strong> · {r.issues.join(' · ')}
              </p>
            ))}
        </div>
      )}
    </section>
  );
}
