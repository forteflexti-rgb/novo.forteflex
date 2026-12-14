import React, { useMemo, useState } from 'react';
import { ArrowDownRight, Calculator, Factory } from 'lucide-react';
import type { CatalogData, IrogEntityMetrics, IrogFactoryOverview } from '../types';
import { dayClosed, monitorMachines } from '../lib/mes/monitor';
import type { Feed } from '../lib/mes/iniflex';
import { getIrogOverview } from '../lib/irog/supabaseApi';
import { IrogCalculationMemoryModal } from './irog/IrogCalculationMemoryModal';

const format = (n: number | null, unit: string) =>
  n === null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' ' + unit;
const time = (n: number) =>
  new Date(n).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
type Props = {
  catalog: CatalogData;
  feed: Feed;
  date: string;
  machine: string;
  query: string;
  select: (id: string) => void;
};
export function MachineMonitor({ catalog, feed, date, machine, query, select }: Props) {
  const cards = useMemo(
    () => monitorMachines(feed, date, catalog.machines, machine, query),
    [feed, date, catalog.machines, machine, query],
  );
  const [overview, setOverview] = useState<IrogFactoryOverview>();
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [memory, setMemory] = useState<IrogEntityMetrics | null>(null);
  const closed = dayClosed(date, Date.now());
  const byId = new Map(overview?.machines.map((m) => [m.id, m]));
  async function calculate() {
    setStatus('loading');
    try {
      setOverview(await getIrogOverview({ startDate: date, endDate: date, includeDemo: false }));
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }
  function indicator(entity: IrogEntityMetrics) {
    return (
      <button
        type="button"
        onClick={() => setMemory(entity)}
        className="inline-flex items-center gap-1.5 rounded-md border border-current px-2 py-1 text-xs font-semibold"
        aria-label={'Memória de cálculo de ' + entity.name}
      >
        <Calculator size={14} />
        IROG {entity.irogPercent == null ? 'pendente' : format(entity.irogPercent, '%')}
        {entity.incompleteCount > 0 ? ' · parcial' : ''}
      </button>
    );
  }
  const stopped = cards.filter((c) => c.openStops).length;
  const empty = cards.filter((c) => !c.count).length;
  return (
    <section className="space-y-3" aria-label="Central de máquinas">
      <div className="rounded-xl bg-navy-900 text-white p-5">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <h2 className="flex gap-2 items-center text-lg font-semibold">
            <Factory size={21} />
            Central de máquinas
          </h2>
          {query.trim() ? (
            <span className="text-xs">Limpe a OP para consultar o IROG diário.</span>
          ) : !closed ? (
            <span className="text-xs">IROG disponível após 06h do dia seguinte</span>
          ) : overview ? (
            !machine && indicator(overview.factory)
          ) : (
            <button
              type="button"
              className="px-3 py-2 rounded-lg border border-white/40 font-semibold text-sm"
              disabled={status === 'loading'}
              onClick={calculate}
            >
              {status === 'loading' ? 'Calculando…' : 'Consultar IROG diário'}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm my-3">
          <span>{cards.length} recursos</span>
          <span className="text-amber-200">{stopped} com parada aberta</span>
          <span>{empty} sem apontamento</span>
          {machine && (
            <button className="underline" onClick={() => select('')}>
              Todas as máquinas
            </button>
          )}
        </div>
        <p className="text-xs text-slate-200">
          Situação dos registros iniciados no dia selecionado. A coleta periódica não confirma o estado físico
          atual. O ritmo usa o peso encerrado e o tempo sem sobreposição.
        </p>
        {overview && !query.trim() && (
          <p className="text-xs text-slate-200 mt-2">
            O IROG usa todas as fontes válidas do painel industrial. Abra o indicador para conferir a memória de
            cálculo.
          </p>
        )}
        {status === 'error' && (
          <p role="alert" className="text-amber-200 text-sm mt-2">
            IROG indisponível. Os apontamentos continuam acessíveis.
          </p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => {
          const m = c.machine,
            metric = byId.get(m.id);
          const color = c.openStops
            ? 'border-amber-400'
            : c.openProduction
              ? 'border-blue-500'
              : c.count
                ? 'border-teal-500'
                : 'border-slate-300';
          return (
            <article
              key={m.id}
              className={'bg-white border-t-4 rounded-xl shadow-sm p-4 flex flex-col min-w-0 ' + color}
            >
              <div className="flex gap-3 items-center">
                <span className="bg-slate-100 font-mono font-bold text-sm rounded-lg px-2 py-2">{m.code}</span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold break-words">{m.name}</h3>
                  <p className={'text-xs font-medium ' + (c.openStops ? 'text-amber-800' : 'text-slate-600')}>
                    {c.state}
                  </p>
                </div>
              </div>
              {c.reason && (
                <p className="mt-3 text-xs break-words rounded-md bg-amber-50 text-amber-950 p-2">{c.reason}</p>
              )}
              <dl className="grid grid-cols-2 gap-2 py-4 text-xs">
                <div>
                  <dt>Peso encerrado</dt>
                  <dd className="text-base font-semibold tabular-nums">{format(c.kg, 'kg')}</dd>
                </div>
                <div>
                  <dt>Ritmo médio</dt>
                  <dd className="text-base font-semibold tabular-nums">{format(c.rate, 'kg/h')}</dd>
                </div>
                <div>
                  <dt>OP em destaque</dt>
                  <dd className="font-medium break-all">{c.orders.join(', ') || '—'}</dd>
                </div>
                <div>
                  <dt>Último horário</dt>
                  <dd className="font-medium">{c.last ? time(c.last) : '—'}</dd>
                </div>
              </dl>
              <div className="mt-auto flex flex-wrap gap-2 justify-between items-center border-t border-slate-100 pt-3">
                {metric && !query.trim() && indicator(metric)}
                <button
                  type="button"
                  disabled={!c.count}
                  onClick={() => select(m.id)}
                  className="inline-flex gap-1 items-center text-sm text-blue-700 font-semibold disabled:text-slate-400"
                >
                  Ver registros ({c.count})<ArrowDownRight size={15} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <IrogCalculationMemoryModal entity={memory} onClose={() => setMemory(null)} />
    </section>
  );
}
