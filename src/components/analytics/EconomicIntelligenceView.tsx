import React, { useEffect, useMemo, useState } from 'react';
import { DollarSign, Info } from 'lucide-react';
import type { CatalogData } from '../../types';
import { api } from '../../lib/api';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { calculateEconomicImpact, type EconomicParams } from '../../lib/analytics/economicImpact';
import { KpiCard, SectionCard, StatusBadge } from '../ui/EnterprisePrimitives';

const STORAGE_KEY = 'forteflex_economic_params_v1';

const brl = (v: number | null) =>
  v === null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function EconomicIntelligenceView({ catalog }: { catalog: CatalogData }) {
  const { filters } = useGlobalFilters();
  const [params, setParams] = useState<EconomicParams>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : { costPerKgLoss: null, costPerHourDowntime: null };
    } catch {
      return { costPerKgLoss: null, costPerHourDowntime: null };
    }
  });
  const [lossKg, setLossKg] = useState(0);
  const [downtimeMin, setDowntimeMin] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
    } catch {
      // ignore
    }
  }, [params]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getIrogOverview(filters)
      .then((ov) => {
        if (!active) return;
        setLossKg(ov.factory.lossQuantity ?? 0);
        setDowntimeMin(ov.factory.downtimeMinutes ?? 0);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, catalog.machines]);

  const impact = useMemo(
    () =>
      calculateEconomicImpact({
        lossKg,
        unplannedDowntimeMinutes: downtimeMin,
        params,
      }),
    [lossKg, downtimeMin, params],
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600/10 text-emerald-800 flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-display font-bold text-slate-900">Inteligência Econômica & Custo de Perdas/Paradas</h2>
              <StatusBadge
                label={impact.classification}
                variant={impact.classification === 'Estimativa Gerencial' ? 'warning' : 'neutral'}
              />
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Relaciona perdas (kg) e paradas registradas com parâmetros gerenciais informados pela diretoria. Não substitui custo contábil oficial.
            </p>
          </div>
        </div>
      </div>

      <SectionCard
        title="Parâmetros Gerenciais de Referência (Sem Chute Automático)"
        subtitle="Informe o valor médio por kg de perda e o custo/hora de parada para habilitar a estimativa econômica."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Custo Médio da Perda (R$ / kg)</label>
            <input
              type="number"
              min={0}
              step={0.01}
              placeholder="Ex.: 12.50"
              value={params.costPerKgLoss ?? ''}
              onChange={(e) =>
                setParams((p) => ({ ...p, costPerKgLoss: e.target.value ? Number(e.target.value) : null }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Custo/Hora de Máquina Parada (R$ / h)</label>
            <input
              type="number"
              min={0}
              step={1}
              placeholder="Ex.: 280.00"
              value={params.costPerHourDowntime ?? ''}
              onChange={(e) =>
                setParams((p) => ({ ...p, costPerHourDowntime: e.target.value ? Number(e.target.value) : null }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>
      </SectionCard>

      {loading ? (
        <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Perdas no Período"
            value={`${impact.totalLossKg.toLocaleString('pt-BR')} kg`}
            subtitle="Base: loss_events"
          />
          <KpiCard
            label="Impacto Estimado de Perdas"
            value={brl(impact.estimatedLossCost)}
            subtitle={impact.estimatedLossCost !== null ? 'Estimativa gerencial' : 'Informe R$/kg acima'}
            tone={impact.estimatedLossCost !== null ? 'warning' : 'default'}
          />
          <KpiCard
            label="Impacto Estimado de Paradas"
            value={brl(impact.estimatedDowntimeCost)}
            subtitle={`${(impact.totalUnplannedDowntimeMinutes / 60).toFixed(1)} h paradas`}
            tone={impact.estimatedDowntimeCost !== null ? 'warning' : 'default'}
          />
          <KpiCard
            label="Oportunidade Econômica Total"
            value={brl(impact.totalEstimatedImpact)}
            subtitle={impact.classification}
            tone={impact.totalEstimatedImpact !== null ? 'danger' : 'default'}
          />
        </div>
      )}

      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <span>
          Política de governança: capacidade ociosa de calendário não é classificada automaticamente como prejuízo contábil, e nenhuma perda é somada duas vezes entre etapas.
        </span>
      </div>
    </div>
  );
}
