import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, PackageX } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import type { CatalogData } from '../../types';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { resourceIdsFor, scopedQueryFilters } from '../GlobalFilterBar';
import { DataStatusBar } from '../irog/DataStatusBar';
import { pareto, type ParetoInput } from '../../lib/analytics/pareto';
import { ParetoChart } from './ParetoChart';

const fmt = (v: number, d = 1) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const NO_REASON = 'Sem motivo informado';

/** embedded: dentro da página da máquina (sem barra de situação e sem título próprios). */
export function LossAnalyticsView({ catalog, embedded = false }: { catalog: CatalogData; embedded?: boolean }) {
  const { filters: global } = useGlobalFilters();
  const q = useMemo(() => scopedQueryFilters(embedded ? 'irog-machines' : 'loss-analytics', global), [global, embedded]);
  const resourceIds = useMemo(() => resourceIdsFor(catalog, q), [catalog, q]);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getLossAnalyticsData>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [tab, setTab] = useState<'reason' | 'machine' | 'product' | 'operator' | 'category'>('reason');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await api.getLossAnalyticsData({
          startDate: q.startDate,
          endDate: q.endDate,
          resourceIds,
          orderId: q.orderId || undefined,
          productId: q.productId || undefined,
          operatorName: q.operatorId || undefined,
        }),
      );
      setLoadedAt(Date.now());
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar as perdas.');
    } finally {
      setLoading(false);
    }
  }, [q, resourceIds]);

  useEffect(() => {
    load();
  }, [load]);

  const machines = useMemo(() => new Map(catalog.machines.map((m) => [m.id, m.name || m.code])), [catalog.machines]);
  const products = useMemo(() => new Map(catalog.products.map((p) => [p.id, p.name])), [catalog.products]);

  const view = useMemo(() => {
    if (!data) return null;
    const reasons = new Map(data.reasons.map((r) => [r.id, r]));
    const rows = data.rows.map((l) => {
      const r = l.reason_id ? reasons.get(l.reason_id) : undefined;
      const reason = r?.name ?? l.reason_text?.trim() ?? '';
      return { ...l, kg: Number(l.weight_kg ?? 0), reasonName: reason || NO_REASON, noReason: !reason, category: r?.category ?? null };
    });
    const by = (key: (x: (typeof rows)[number]) => { key: string; label: string; unidentified?: boolean }): ParetoInput[] =>
      rows.map((x) => ({ ...key(x), value: x.kg }));
    const daily = new Map<string, number>();
    for (const x of rows) daily.set(x.production_date, (daily.get(x.production_date) ?? 0) + x.kg);
    const noWeight = rows.filter((x) => x.weight_kg === null).length;
    const withOperator = rows.filter((x) => x.machine_operator_name).length;
    return {
      total: rows.reduce((s, x) => s + x.kg, 0),
      count: rows.length,
      noWeight,
      withOperator,
      reason: pareto(by((x) => ({ key: x.noReason ? '__none__' : x.reasonName, label: x.reasonName, unidentified: x.noReason }))),
      machine: pareto(by((x) => ({ key: x.resource_id ?? '__none__', label: x.resource_id ? machines.get(x.resource_id) ?? 'Máquina não cadastrada' : 'Sem máquina', unidentified: !x.resource_id }))),
      product: pareto(by((x) => ({ key: x.product_id ?? '__none__', label: x.product_id ? products.get(x.product_id) ?? 'Produto não cadastrado' : 'Sem produto', unidentified: !x.product_id }))),
      operator: pareto(by((x) => ({ key: x.machine_operator_name?.trim() || '__none__', label: x.machine_operator_name?.trim() || 'Sem operador informado', unidentified: !x.machine_operator_name }))),
      category: pareto(by((x) => ({ key: x.category ?? '__none__', label: x.category ?? 'Sem tipo (sem motivo)', unidentified: !x.category }))),
      daily: [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, kg]) => ({ day: d.slice(8, 10) + '/' + d.slice(5, 7), kg })),
    };
  }, [data, machines, products]);

  const TABS = [
    ['reason', 'Por motivo'],
    ['machine', 'Por máquina'],
    ['product', 'Por produto'],
    ['operator', 'Por operador'],
    ['category', 'Por tipo de apara'],
  ] as const;

  return (
    <div className="space-y-5">
      {!embedded && <DataStatusBar startDate={q.startDate} endDate={q.endDate} loadedAt={loadedAt} onRefresh={load} />}
      {!embedded && (
        <div>
          <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
            <PackageX className="w-5 h-5 text-teal-700" /> Análise de Perdas
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Perdas apontadas no Iniflex, em <b>kg</b> — a única unidade comum (os apontamentos vêm em kg, milheiro ou metro). Pareto: causas da maior para a menor, com o
            acumulado; as que somam até 80% são a classe A.
          </p>
        </div>      )}
      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {loading && !view && <p className="text-sm text-slate-500">Carregando perdas…</p>}

      {view && view.count === 0 && <p className="p-6 bg-white border border-slate-200 rounded-xl text-center text-slate-500">Dados insuficientes: nenhuma perda apontada no período com os filtros escolhidos.</p>}

      {view && view.count > 0 && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Perda total</div>
              <div className="text-2xl font-bold font-display text-orange-700">{fmt(view.total)} kg</div>
              <div className="text-[11px] text-slate-500">{view.count} apontamentos</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Maior causa</div>
              <div className="text-sm font-bold text-[#0f2544] truncate" title={view.reason.rows[0]?.label}>{view.reason.rows[0]?.label}</div>
              <div className="text-[11px] text-slate-500">{fmt(view.reason.rows[0]?.sharePct ?? 0)}% do total</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Sem motivo</div>
              <div className={`text-2xl font-bold font-display ${view.reason.unidentifiedPct > 20 ? 'text-amber-700' : 'text-[#0f2544]'}`}>{fmt(view.reason.unidentifiedPct)}%</div>
              <div className="text-[11px] text-slate-500">do peso perdido</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Com operador</div>
              <div className="text-2xl font-bold font-display text-[#0f2544]">{fmt((view.withOperator / view.count) * 100, 0)}%</div>
              <div className="text-[11px] text-slate-500">dos apontamentos</div>
            </div>
          </div>

          {(view.reason.unidentifiedPct > 20 || view.noWeight > 0) && (
            <p className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {view.reason.unidentifiedPct > 20 && (
                  <>
                    {fmt(view.reason.unidentifiedPct)}% do peso não tem motivo (as perdas de outubro vieram do relatório importado, que não traz o motivo). Elas entram no
                    total, mas aparecem em cinza no Pareto.{' '}
                  </>
                )}
                {view.noWeight > 0 && <>{view.noWeight} apontamento(s) sem peso entram como 0 kg.</>}
              </span>
            </p>
          )}

          <div role="tablist" className="flex flex-wrap gap-2 border-b border-slate-200">
            {TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${tab === id ? 'border-teal-600 text-[#0f2544]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <ParetoChart title={`Pareto de perdas — ${TABS.find((t) => t[0] === tab)![1].toLowerCase()}`} result={view[tab]} unit="kg" />

          <section className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-semibold text-[#0f2544] mb-2">Perda por dia (kg)</h3>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={view.daily}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: any) => [`${fmt(Number(v))} kg`, 'Perda']} />
                  <Bar dataKey="kg" fill="#f97316" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
