import React, { useEffect, useState } from 'react';
import { LayoutGrid, Plus, Trash2, Copy, ArrowUp, ArrowDown } from 'lucide-react';
import type { CatalogData, IrogFactoryOverview } from '../../types';
import { api } from '../../lib/api';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { INDICATOR_CATALOG } from '../../lib/calculations/indicatorCatalog';
import { KpiCard, SectionCard, StatusBadge } from '../ui/EnterprisePrimitives';

interface WidgetConfig {
  id: string;
  indicatorCode: string;
  span: 1 | 2;
}

const STORAGE_KEY = 'forteflex_custom_dashboard_v1';
const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'w-irog', indicatorCode: 'IROG', span: 1 },
  { id: 'w-disp', indicatorCode: 'DISP', span: 1 },
  { id: 'w-perf', indicatorCode: 'PERF', span: 1 },
  { id: 'w-qual', indicatorCode: 'QUAL_PESO', span: 1 },
];

export function DashboardBuilderView({ catalog }: { catalog: CatalogData }) {
  const { filters } = useGlobalFilters();
  const [widgets, setWidgets] = useState<WidgetConfig[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_WIDGETS;
    } catch {
      return DEFAULT_WIDGETS;
    }
  });
  const [newCode, setNewCode] = useState('PROD_KGH');
  const [overview, setOverview] = useState<IrogFactoryOverview | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(widgets));
    } catch {
      // ignore
    }
  }, [widgets]);

  useEffect(() => {
    let active = true;
    api
      .getIrogOverview(filters)
      .then((ov) => {
        if (active) setOverview(ov);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [filters, catalog.machines]);

  const resolveValue = (code: string): string => {
    if (!overview) return 'Carregando...';
    const f = overview.factory;
    switch (code) {
      case 'IROG':
        return f.irogPercent !== null ? `${f.irogPercent}%` : 'Pendente';
      case 'DISP':
        return f.availabilityPercent !== null ? `${f.availabilityPercent}%` : 'Pendente';
      case 'PERF':
        return f.performancePercent !== null ? `${f.performancePercent}%` : 'Pendente';
      case 'QUAL_PESO':
        return f.qualityPercent !== null ? `${f.qualityPercent}%` : 'Pendente';
      case 'PROD_KGH':
        return f.operatingTimeMinutes > 0 ? `${(f.producedQuantity / (f.operatingTimeMinutes / 60)).toFixed(1)} kg/h` : '—';
      case 'IND_PERDA':
        return f.producedQuantity > 0 ? `${((f.lossQuantity / f.producedQuantity) * 100).toFixed(2)}%` : '—';
      default:
        return 'Não integrado';
    }
  };

  const addWidget = () => {
    setWidgets((prev) => [...prev, { id: `w-${Date.now()}`, indicatorCode: newCode, span: 1 }]);
  };

  const moveWidget = (idx: number, dir: -1 | 1) => {
    setWidgets((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-700 flex items-center justify-center shrink-0">
            <LayoutGrid className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-display font-bold text-slate-900">Construtor de Dashboards (Seguro / Declarativo)</h2>
              <StatusBadge label="Datasets Autorizados" variant="info" />
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Monte e organize seus cartões apenas com indicadores catalogados. Nenhuma query SQL ou script arbitrário é executado.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {INDICATOR_CATALOG.map((ind) => (
              <option key={ind.code} value={ind.code}>
                {ind.code} — {ind.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={addWidget}
            className="px-3 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Adicionar
          </button>
        </div>
      </div>

      <SectionCard title="Layout Personalizado" subtitle="Salvo automaticamente no navegador e sincronizado com o filtro global de período.">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {widgets.map((w, idx) => {
            const def = INDICATOR_CATALOG.find((i) => i.code === w.indicatorCode);
            return (
              <div key={w.id} className="relative group">
                <KpiCard
                  label={def ? `${def.code} — ${def.name}` : w.indicatorCode}
                  value={resolveValue(w.indicatorCode)}
                  subtitle={def ? `Versão ${def.version} · ${def.category}` : 'Indicador'}
                  tone={def?.homologationStatus === 'planejado' ? 'default' : 'info'}
                />
                <div className="mt-1.5 flex items-center justify-end gap-1 text-[11px]">
                  <button type="button" onClick={() => moveWidget(idx, -1)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer" title="Mover antes">
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => moveWidget(idx, 1)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer" title="Mover depois">
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWidgets((prev) => [...prev, { ...w, id: `w-${Date.now()}` }])}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title="Duplicar"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWidgets((prev) => prev.filter((x) => x.id !== w.id))}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    title="Remover"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
