import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, FilterX, Info } from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFiltersContext';
import { matchPreset, PERIOD_LABEL, type PeriodPreset } from '../lib/periods';
import { api } from '../lib/api';
import type { CatalogData } from '../types';
import type { AppRoute } from './LayoutShell';

export type FilterKey = 'shift' | 'sector' | 'line' | 'machine' | 'product' | 'operator' | 'order';

const IROG_NOTE =
  'O IROG é calculado sobre o tempo programado da máquina no dia. Recortar por turno, produto, operador ou OP reduziria a produção sem reduzir o tempo e distorceria disponibilidade e IROG — por isso esses filtros não se aplicam aqui.';

/**
 * Filtros que cada tela calcula corretamente. O período vale em todas. Um filtro fora da lista
 * aparece desabilitado, com o motivo — nunca é aplicado pela metade.
 */
export const FILTER_SCOPE: Partial<Record<AppRoute, { keys: FilterKey[]; note?: string }>> = {
  'dashboard-builder': { keys: ['sector', 'line', 'machine'], note: IROG_NOTE },
  'irog-factory': { keys: ['sector', 'line', 'machine'], note: IROG_NOTE },
  'irog-machines': { keys: ['sector', 'line', 'machine'], note: IROG_NOTE },
  'irog-drilldown': { keys: ['sector', 'line', 'machine'], note: IROG_NOTE },
  board: { keys: ['sector', 'line', 'machine'], note: IROG_NOTE },
  'irog-operators': {
    keys: ['sector', 'machine', 'operator'],
    note: 'IEO em máquinas com escala de operadores. O operador escolhido abre a ficha dele. Turno, produto e OP não se aplicam: o índice é do operador no período.',
  },
  'irog-resource-panel': {
    keys: [],
    note: 'Painel do turno: escolha a máquina e o turno na própria tela. Os filtros globais não se aplicam.',
  },
  'irog-efficiency': {
    keys: [],
    note: 'Eficiência por equipamento: somente máquinas com turnos do operador, escolhidas no seletor “Equipamento” da tela. Vale só o período.',
  },
  'admin-dashboard': { keys: ['shift', 'sector', 'line', 'machine', 'product', 'operator', 'order'] },
  'orders-analytics': {
    keys: ['sector', 'line', 'machine', 'product', 'order'],
    note: 'Entram as OPs com apontamento ou prazo no período; o andamento é acumulado desde o início da OP. Turno e operador não se aplicam: a OP passa por vários turnos e operadores.',
  },
  'loss-analytics': {
    keys: ['sector', 'line', 'machine', 'product', 'operator', 'order'],
    note: 'Perdas em kg (unidade comum). Turno não se aplica: as perdas do Iniflex não têm horário.',
  },
  'downtime-analytics': { keys: ['sector', 'line', 'machine'], note: 'Paradas em minutos, por motivo e por máquina.' },
  'ai-formulas': {
    keys: [],
    note: 'Vale só o período: cada indicador já define na própria fórmula as máquinas que entram.',
  },
  'ai-reports': {
    keys: ['sector', 'line', 'machine'],
    note: 'A IA recebe o IROG do período e do escopo escolhidos aqui, e pode consultar o banco para detalhes de qualquer data citada no pedido.',
  },
};

const LABEL: Record<FilterKey, string> = {
  shift: 'Turno',
  sector: 'Setor',
  line: 'Linha',
  machine: 'Máquina',
  product: 'Produto',
  operator: 'Operador',
  order: 'Ordem de produção',
};

const sel = 'w-full min-h-[34px] px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed';

export function GlobalFilterBar({ route, catalog }: { route: AppRoute; catalog: CatalogData }) {
  const { filters, setFilter, setFilters, applyPreset, reset } = useGlobalFilters();
  const scope = FILTER_SCOPE[route];
  const [operatorNames, setOperatorNames] = useState<string[]>([]);
  const [orderText, setOrderText] = useState(filters.orderNumber);

  const on = (k: FilterKey) => !!scope?.keys.includes(k);
  const preset = matchPreset(filters);

  useEffect(() => {
    if (!on('operator')) return;
    let alive = true;
    api
      .getOperatorNames({ startDate: filters.startDate, endDate: filters.endDate })
      .then((n) => alive && setOperatorNames(n))
      .catch(() => alive && setOperatorNames([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.startDate, filters.endDate, route]);

  useEffect(() => setOrderText(filters.orderNumber), [filters.orderNumber]);

  const lines = useMemo(() => catalog.lines.filter((l) => !filters.sectorId || l.sector_id === filters.sectorId), [catalog.lines, filters.sectorId]);
  const machines = useMemo(
    () =>
      catalog.machines
        .filter((m) => m.active && (!filters.sectorId || m.sector_id === filters.sectorId) && (!filters.lineId || m.line_id === filters.lineId))
        .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true })),
    [catalog.machines, filters.sectorId, filters.lineId],
  );
  const orders = useMemo(() => [...catalog.orders].sort((a, b) => b.order_number.localeCompare(a.order_number, 'pt-BR', { numeric: true })), [catalog.orders]);

  if (!scope) return null;

  const disabledTitle = (k: FilterKey) => (on(k) ? undefined : scope.note ?? 'Não se aplica a esta tela.');
  const commitOrder = (text: string) => {
    const t = text.trim();
    if (!t) return setFilters({ orderId: '', orderNumber: '' });
    const o = orders.find((x) => x.order_number === t);
    setFilters({ orderId: o?.id ?? '', orderNumber: t });
  };
  const activeOutOfScope = (['shift', 'sector', 'line', 'machine', 'product', 'operator', 'order'] as FilterKey[]).filter((k) => {
    const v = { shift: filters.shiftId, sector: filters.sectorId, line: filters.lineId, machine: filters.machineId, product: filters.productId, operator: filters.operatorName, order: filters.orderNumber }[k];
    return !!v && !on(k);
  });

  return (
    <section className="mb-6 bg-white border border-slate-200 rounded-xl p-3 space-y-2.5" aria-label="Filtros globais">
      <div className="flex flex-wrap items-center gap-1.5">
        <CalendarRange className="w-4 h-4 text-slate-500 mr-1" />
        {(Object.keys(PERIOD_LABEL) as PeriodPreset[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => applyPreset(p)}
            className={`px-2.5 py-1 text-xs rounded-lg font-medium cursor-pointer ${preset === p ? 'bg-[#0f2544] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
          >
            {PERIOD_LABEL[p]}
          </button>
        ))}
        <span className="inline-flex items-center gap-1 ml-1">
          <input type="date" value={filters.startDate} max={filters.endDate} onChange={(e) => e.target.value && setFilter('startDate', e.target.value)} className="min-h-[30px] px-2 text-xs font-mono border border-slate-300 rounded-lg" aria-label="Data inicial" />
          <span className="text-xs text-slate-500">a</span>
          <input type="date" value={filters.endDate} min={filters.startDate} onChange={(e) => e.target.value && setFilter('endDate', e.target.value)} className="min-h-[30px] px-2 text-xs font-mono border border-slate-300 rounded-lg" aria-label="Data final" />
        </span>
        <button type="button" onClick={reset} className="ml-auto px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 cursor-pointer">
          <FilterX className="w-3.5 h-3.5" /> Limpar filtros
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
        <label className="block" title={disabledTitle('shift')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.shift}</span>
          <select className={sel} disabled={!on('shift')} value={filters.shiftId} onChange={(e) => setFilter('shiftId', e.target.value)}>
            <option value="">Todos</option>
            {catalog.shifts.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="block" title={disabledTitle('sector')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.sector}</span>
          <select className={sel} disabled={!on('sector')} value={filters.sectorId} onChange={(e) => setFilter('sectorId', e.target.value)}>
            <option value="">Todos</option>
            {catalog.sectors.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="block" title={disabledTitle('line')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.line}</span>
          <select className={sel} disabled={!on('line')} value={filters.lineId} onChange={(e) => setFilter('lineId', e.target.value)}>
            <option value="">Todas</option>
            {lines.map((l) => (
              <option key={l.id} value={l.id}>{l.code}{l.name && l.name !== l.code ? ` — ${l.name}` : ''}</option>
            ))}
          </select>
        </label>
        <label className="block" title={disabledTitle('machine')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.machine}</span>
          <select className={sel} disabled={!on('machine')} value={filters.machineId} onChange={(e) => setFilter('machineId', e.target.value)}>
            <option value="">Todas</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>{m.name || m.code}</option>
            ))}
          </select>
        </label>
        <label className="block" title={disabledTitle('product')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.product}</span>
          <select className={sel} disabled={!on('product')} value={filters.productId} onChange={(e) => setFilter('productId', e.target.value)}>
            <option value="">Todos</option>
            {catalog.products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="block" title={disabledTitle('operator')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.operator}</span>
          <select className={sel} disabled={!on('operator')} value={filters.operatorName} onChange={(e) => setFilter('operatorName', e.target.value)}>
            <option value="">Todos</option>
            {filters.operatorName && !operatorNames.includes(filters.operatorName) && <option value={filters.operatorName}>{filters.operatorName}</option>}
            {operatorNames.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="block" title={disabledTitle('order')}>
          <span className="block text-[11px] font-medium text-slate-600 mb-0.5">{LABEL.order}</span>
          <input
            className={sel}
            disabled={!on('order')}
            list="global-filter-orders"
            placeholder="Nº da OP"
            value={orderText}
            onChange={(e) => setOrderText(e.target.value)}
            onBlur={(e) => commitOrder(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && commitOrder((e.target as HTMLInputElement).value)}
          />
          <datalist id="global-filter-orders">
            {orders.slice(0, 500).map((o) => (
              <option key={o.id} value={o.order_number}>{o.product_name ?? ''}</option>
            ))}
          </datalist>
        </label>
      </div>

      {scope.note && (
        <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
          <Info className="w-3.5 h-3.5 mt-px shrink-0" />
          <span>
            {scope.note}
            {activeOutOfScope.length > 0 && (
              <b className="text-amber-700"> Filtro(s) escolhido(s) em outra tela e ignorado(s) aqui: {activeOutOfScope.map((k) => LABEL[k]).join(', ')}.</b>
            )}
          </span>
        </p>
      )}
    </section>
  );
}

/** Máquinas que atendem setor/linha/máquina escolhidos; null = sem recorte (todas). */
export function resourceIdsFor(catalog: CatalogData, q: { sectorId?: string; lineId?: string; machineId?: string }): string[] | null {
  if (q.machineId) return [q.machineId];
  if (!q.sectorId && !q.lineId) return null;
  return catalog.machines.filter((m) => (!q.sectorId || m.sector_id === q.sectorId) && (!q.lineId || m.line_id === q.lineId)).map((m) => m.id);
}

/** Converte os filtros globais para o formato das consultas, só com o que a tela aceita. */
export function scopedQueryFilters(route: AppRoute, f: ReturnType<typeof useGlobalFilters>['filters']) {
  const keys = FILTER_SCOPE[route]?.keys ?? [];
  const has = (k: FilterKey) => keys.includes(k);
  return {
    startDate: f.startDate,
    endDate: f.endDate,
    shiftId: has('shift') ? f.shiftId : '',
    sectorId: has('sector') ? f.sectorId : '',
    lineId: has('line') ? f.lineId : '',
    machineId: has('machine') ? f.machineId : '',
    productId: has('product') ? f.productId : '',
    orderId: has('order') ? f.orderId : '',
    orderNumber: has('order') ? f.orderNumber : '',
    operatorId: has('operator') ? f.operatorName : '',
  };
}
