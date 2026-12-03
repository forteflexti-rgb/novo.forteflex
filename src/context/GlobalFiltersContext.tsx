import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { defaultRange, presetRange, type PeriodPreset } from '../lib/periods';

/**
 * Filtros globais dos dashboards: escolhidos uma vez, valem em todas as telas de indicadores
 * (cada tela usa os que consegue calcular corretamente — ver FILTER_SCOPE em GlobalFilterBar).
 * Guardados na sessão do navegador para sobreviver à troca de tela e ao recarregar a página.
 */
export interface GlobalFilters {
  startDate: string;
  endDate: string;
  shiftId: string;
  sectorId: string;
  lineId: string;
  machineId: string;
  productId: string;
  /** OP: id (apontamentos) e número (registros consolidados). */
  orderId: string;
  orderNumber: string;
  /** Nome do operador no Iniflex. */
  operatorName: string;
}

const STORAGE_KEY = 'forteflex_global_filters_v1';

export const emptyFilters = (): GlobalFilters => ({
  ...defaultRange(),
  shiftId: '',
  sectorId: '',
  lineId: '',
  machineId: '',
  productId: '',
  orderId: '',
  orderNumber: '',
  operatorName: '',
});

interface Ctx {
  filters: GlobalFilters;
  setFilter: <K extends keyof GlobalFilters>(key: K, value: GlobalFilters[K]) => void;
  setFilters: (patch: Partial<GlobalFilters>) => void;
  applyPreset: (preset: PeriodPreset) => void;
  reset: () => void;
}

const GlobalFiltersContext = createContext<Ctx | null>(null);

function load(): GlobalFilters {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyFilters();
    const parsed = JSON.parse(raw);
    const base = emptyFilters();
    const out = { ...base, ...parsed } as GlobalFilters;
    return out.startDate && out.endDate ? out : base;
  } catch {
    return emptyFilters();
  }
}

export function GlobalFiltersProvider({ children }: { children: React.ReactNode }) {
  const [filters, setState] = useState<GlobalFilters>(load);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
    } catch {
      /* sessão indisponível: segue só em memória */
    }
  }, [filters]);

  const setFilters = useCallback((patch: Partial<GlobalFilters>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      // hierarquia: trocar o setor limpa linha e máquina; trocar a linha limpa a máquina
      if ('sectorId' in patch && patch.sectorId !== prev.sectorId) {
        if (!('lineId' in patch)) next.lineId = '';
        if (!('machineId' in patch)) next.machineId = '';
      }
      if ('lineId' in patch && patch.lineId !== prev.lineId && !('machineId' in patch)) next.machineId = '';
      if (next.startDate && next.endDate && next.startDate > next.endDate) next.endDate = next.startDate;
      return next;
    });
  }, []);
  const setFilter = useCallback(<K extends keyof GlobalFilters>(key: K, value: GlobalFilters[K]) => setFilters({ [key]: value } as Partial<GlobalFilters>), [setFilters]);
  const applyPreset = useCallback((preset: PeriodPreset) => setFilters(presetRange(preset)), [setFilters]);
  const reset = useCallback(() => setState(emptyFilters()), []);

  const value = useMemo(() => ({ filters, setFilter, setFilters, applyPreset, reset }), [filters, setFilter, setFilters, applyPreset, reset]);
  return <GlobalFiltersContext.Provider value={value}>{children}</GlobalFiltersContext.Provider>;
}

export function useGlobalFilters(): Ctx {
  const ctx = useContext(GlobalFiltersContext);
  if (!ctx) throw new Error('useGlobalFilters precisa estar dentro de GlobalFiltersProvider');
  return ctx;
}
