import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, Cpu } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import type { CatalogData, IrogFactoryOverview } from '../../types';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { DataStatusBar } from './DataStatusBar';
import { IrogCalculationMemoryModal } from './IrogCalculationMemoryModal';
import { OrdersAnalyticsView } from '../analytics/OrdersAnalyticsView';
import { LossAnalyticsView } from '../analytics/LossAnalyticsView';
import { DowntimeAnalyticsView } from '../analytics/DowntimeAnalyticsView';
import { ProductionEfficiencyView } from './ProductionEfficiencyView';

const pct = (v: number | null | undefined) => (v === null || v === undefined ? 'Não calculável' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`);
const num = (v: number, d = 0) => v.toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d });

type Tab = 'orders' | 'losses' | 'downtimes' | 'efficiency';

/**
 * Página de uma máquina: IROG do período (D × P × Q, mesma regra da Visão Geral), evolução diária,
 * e as análises recortadas nela — OPs, perdas, paradas e, onde há turnos do operador (hoje a 101),
 * a eficiência por OP e por operador. A máquina escolhida vira o filtro global de máquina.
 */
export function MachinePageView({ catalog, initialMachineId }: { catalog: CatalogData; initialMachineId?: string }) {
  const { filters: global, setFilters } = useGlobalFilters();
  const machines = useMemo(
    () => catalog.machines.filter((m) => m.active).sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true })),
    [catalog.machines],
  );
  const [overview, setOverview] = useState<IrogFactoryOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('orders');
  const [withShifts, setWithShifts] = useState<string[]>([]);
  const [memoryOpen, setMemoryOpen] = useState(false);

  // máquina: a pedida pela navegação, senão a do filtro global, senão a extrusora 101
  useEffect(() => {
    if (initialMachineId && initialMachineId !== global.machineId) setFilters({ machineId: initialMachineId });
    else if (!global.machineId) {
      const m101 = machines.find((m) => m.code === '101') ?? machines[0];
      if (m101) setFilters({ machineId: m101.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMachineId]);
  const machineId = global.machineId;
  const machine = machines.find((m) => m.id === machineId) ?? null;

  useEffect(() => {
    api.getMachinesWithOperatorShifts().then(setWithShifts).catch(() => setWithShifts([]));
  }, []);
  const hasEfficiency = !!machineId && withShifts.includes(machineId);
  useEffect(() => {
    if (tab === 'efficiency' && !hasEfficiency) setTab('orders');
  }, [tab, hasEfficiency]);

  const load = useCallback(async () => {
    if (!machineId) return;
    setLoading(true);
    setError(null);
    try {
      setOverview(await api.getIrogOverview({ startDate: global.startDate, endDate: global.endDate, machineId, includeDemo: false }));
      setLoadedAt(Date.now());
    } catch (err: any) {
      setError(err.message || 'Erro ao calcular os indicadores da máquina.');
    } finally {
      setLoading(false);
    }
  }, [machineId, global.startDate, global.endDate]);

  useEffect(() => {
    load();
  }, [load]);

  const m = overview?.machines.find((x) => x.id === machineId) ?? null;
  const unit = machine?.capacity_unit || 'kg';
  const daily = (overview?.charts.dailyIrog ?? []).map((d) => ({ ...d, day: d.date.slice(8, 10) + '/' + d.date.slice(5, 7) }));

  const TABS: Array<[Tab, string]> = [
    ['orders', 'OPs da máquina'],
    ['losses', 'Perdas'],
    ['downtimes', 'Paradas'],
    ...(hasEfficiency ? ([['efficiency', 'Eficiência por OP e operadores']] as Array<[Tab, string]>) : []),
  ];

  return (
    <div className="space-y-5">
      <DataStatusBar startDate={global.startDate} endDate={global.endDate} loadedAt={loadedAt} onRefresh={load} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
            <Cpu className="w-5 h-5 text-teal-700" /> {machine ? `${machine.code} — ${machine.name}` : 'Máquina'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {machine?.sector_name ?? ''}
            {machine?.line_name ? ` · ${machine.line_name}` : ''} · IROG = Disponibilidade × Desempenho × Qualidade, calculado sobre o tempo programado da máquina no dia.
          </p>
        </div>
        <label className="text-sm">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5">Máquina</span>
          <select value={machineId} onChange={(e) => setFilters({ machineId: e.target.value })} className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm">
            {machines.map((x) => (
              <option key={x.id} value={x.id}>
                {x.code} — {x.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {loading && !m && <p className="text-sm text-slate-500">Calculando indicadores da máquina…</p>}
      {!loading && overview && !m && <p className="p-4 bg-white border border-slate-200 rounded-xl text-sm text-slate-500">Dados insuficientes: a máquina não tem calendário nem apontamentos no período.</p>}

      {m && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
            {[
              ['IROG', pct(m.irogPercent), m.targetIrogPercent !== null ? `meta ${pct(m.targetIrogPercent)}` : 'sem meta cadastrada'],
              ['Disponibilidade', pct(m.availabilityPercent), `${num(m.operatingTimeMinutes / 60, 1)} h de ${num(m.plannedTimeMinutes / 60, 1)} h`],
              ['Desempenho', pct(m.performancePercent), 'produzido ÷ capacidade no tempo operando'],
              ['Qualidade', pct(m.qualityPercent), 'aprovado ÷ produzido'],
              ['Produzido', `${num(m.producedQuantity)} ${unit}`, `${m.recordsCount} apontamentos`],
              ['Perda', `${num(m.lossQuantity, 1)} ${unit}`, ''],
              ['Tempo parado', `${num(m.downtimeMinutes / 60, 1)} h`, 'paradas apontadas'],
              ['Situação do cálculo', m.incompleteCount > 0 ? `${m.incompleteCount} dia(s) incompleto(s)` : 'Completo', m.status],
            ].map(([label, value, sub]) => (
              <div key={label} className="bg-white border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
                <div className="text-lg font-bold font-display text-[#0f2544] leading-tight">{value}</div>
                {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setMemoryOpen(true)} className="text-xs font-medium text-teal-800 hover:underline inline-flex items-center gap-1 cursor-pointer">
            <Calculator className="w-3.5 h-3.5" /> Ver memória de cálculo do IROG
          </button>

          <section className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-semibold text-[#0f2544] mb-2">IROG por dia</h3>
            {daily.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">Dados insuficientes no período.</p>
            ) : (
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={daily}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} unit="%" domain={[0, (max: number) => Math.max(100, Math.ceil(max / 25) * 25)]} />
                    <Tooltip formatter={(v: any, n: any) => [v === null ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`, n]} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line dataKey="irog" name="IROG" stroke="#0f2544" strokeWidth={2.5} dot={false} connectNulls />
                    <Line dataKey="availability" name="Disponibilidade" stroke="#0d9488" dot={false} connectNulls />
                    <Line dataKey="performance" name="Desempenho" stroke="#f97316" dot={false} connectNulls />
                    <Line dataKey="quality" name="Qualidade" stroke="#64748b" dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </>
      )}

      {machineId && (
        <>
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
          {tab === 'orders' && <OrdersAnalyticsView catalog={catalog} embedded />}
          {tab === 'losses' && <LossAnalyticsView catalog={catalog} embedded />}
          {tab === 'downtimes' && <DowntimeAnalyticsView catalog={catalog} embedded />}
          {tab === 'efficiency' && hasEfficiency && <ProductionEfficiencyView key={machineId} catalog={catalog} fixedResourceId={machineId} />}
        </>
      )}

      <IrogCalculationMemoryModal entity={memoryOpen ? m : null} onClose={() => setMemoryOpen(false)} />
    </div>
  );
}
