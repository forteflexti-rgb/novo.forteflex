import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, PauseCircle } from 'lucide-react';
import { api } from '../../lib/api';
import type { CatalogData } from '../../types';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { resourceIdsFor, scopedQueryFilters } from '../GlobalFilterBar';
import { DataStatusBar } from '../irog/DataStatusBar';
import { pareto } from '../../lib/analytics/pareto';
import { ParetoChart } from './ParetoChart';

const fmt = (v: number, d = 0) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
/** Abaixo disso o Pareto é mostrado, mas com aviso de que não representa a fábrica. */
const MIN_RECORDS = 20;
const SOURCE_LABEL: Record<string, string> = { iniflex_api: 'API do Iniflex', iniflex_report: 'relatório importado', manual: 'lançamento manual' };

/** embedded: dentro da página da máquina (sem barra de situação e sem título próprios). */
export function DowntimeAnalyticsView({ catalog, embedded = false }: { catalog: CatalogData; embedded?: boolean }) {
  const { filters: global } = useGlobalFilters();
  const q = useMemo(() => scopedQueryFilters(embedded ? 'irog-machines' : 'downtime-analytics', global), [global, embedded]);
  const resourceIds = useMemo(() => resourceIdsFor(catalog, q), [catalog, q]);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getDowntimeAnalyticsData>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getDowntimeAnalyticsData({ startDate: q.startDate, endDate: q.endDate, resourceIds }));
      setLoadedAt(Date.now());
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar as paradas.');
    } finally {
      setLoading(false);
    }
  }, [q, resourceIds]);

  useEffect(() => {
    load();
  }, [load]);

  const machines = useMemo(() => new Map(catalog.machines.map((m) => [m.id, m.name || m.code])), [catalog.machines]);

  const view = useMemo(() => {
    if (!data) return null;
    const reasons = new Map(data.reasons.map((r) => [r.id, r]));
    const rows = data.rows.map((d) => {
      const r = d.reason_id ? reasons.get(d.reason_id) : undefined;
      const name = (r?.name ?? d.reason ?? '').trim();
      const generic = !name || /sem motivo/i.test(name) || /^Parada apontada no Iniflex/i.test(name);
      return { ...d, minutes: Number(d.duration_minutes ?? 0), reasonName: generic ? 'Sem motivo informado' : name, generic, planned: r?.is_planned ?? null };
    });
    const bySource = new Map<string, number>();
    for (const r of rows) bySource.set(r.source ?? 'outro', (bySource.get(r.source ?? 'outro') ?? 0) + 1);
    return {
      count: rows.length,
      minutes: rows.reduce((s, r) => s + r.minutes, 0),
      open: rows.filter((r) => r.status === 'open').length,
      bySource: [...bySource.entries()],
      reason: pareto(rows.map((r) => ({ key: r.generic ? '__none__' : r.reasonName, label: r.reasonName, value: r.minutes, unidentified: r.generic }))),
      machine: pareto(rows.map((r) => ({ key: r.resource_id ?? '__none__', label: r.resource_id ? machines.get(r.resource_id) ?? 'Máquina não cadastrada' : 'Sem máquina', value: r.minutes, unidentified: !r.resource_id }))),
    };
  }, [data, machines]);

  return (
    <div className="space-y-5">
      {!embedded && <DataStatusBar startDate={q.startDate} endDate={q.endDate} loadedAt={loadedAt} onRefresh={load} />}
      {!embedded && (
        <div>
          <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
            <PauseCircle className="w-5 h-5 text-teal-700" /> Análise de Paradas
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">Paradas registradas, em minutos, por motivo e por máquina (Pareto com acumulado; classe A = até 80%).</p>
        </div>      )}
      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {loading && !view && <p className="text-sm text-slate-500">Carregando paradas…</p>}

      {view && view.count < MIN_RECORDS && (
        <div className="flex items-start gap-2 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">
              {view.count === 0 ? 'Dados insuficientes: nenhuma parada registrada no período.' : `Dados insuficientes: só ${view.count} parada(s) no período — o Pareto abaixo não representa a fábrica.`}
            </p>
            <p>
              No período, o Iniflex foi consultado {fmt(data!.sync.runs)} vez(es) e enviou {fmt(data!.sync.received)} apontamento(s) de parada. Ou seja, as paradas quase não
              estão sendo apontadas no Iniflex — não é falha da integração. Enquanto isso não mudar, disponibilidade e IROG não enxergam as paradas reais.
            </p>
          </div>
        </div>
      )}

      {view && view.count > 0 && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Tempo parado</div>
              <div className="text-2xl font-bold font-display text-[#0f2544]">{fmt(view.minutes / 60, 1)} h</div>
              <div className="text-[11px] text-slate-500">{fmt(view.minutes)} min</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Paradas</div>
              <div className="text-2xl font-bold font-display text-[#0f2544]">{fmt(view.count)}</div>
              <div className="text-[11px] text-slate-500">{view.open} em aberto</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Sem motivo</div>
              <div className="text-2xl font-bold font-display text-amber-700">{fmt(view.reason.unidentifiedPct, 1)}%</div>
              <div className="text-[11px] text-slate-500">do tempo parado</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Origem</div>
              <div className="text-xs text-slate-700 mt-1 space-y-0.5">
                {view.bySource.map(([s, n]) => (
                  <div key={s}>{SOURCE_LABEL[s] ?? s}: {n}</div>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <ParetoChart title="Pareto de paradas — por motivo" result={view.reason} unit="min" />
            <ParetoChart title="Pareto de paradas — por máquina" result={view.machine} unit="min" />
          </div>
        </>
      )}
    </div>
  );
}
