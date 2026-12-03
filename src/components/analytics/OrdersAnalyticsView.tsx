import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, ClipboardList } from 'lucide-react';
import { api } from '../../lib/api';
import type { CatalogData } from '../../types';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { resourceIdsFor, scopedQueryFilters } from '../GlobalFilterBar';
import { DataStatusBar } from '../irog/DataStatusBar';
import { analyzeOrders, SITUATION_LABEL, type OrderAnalysis, type OrderSituation } from '../../lib/analytics/orders';
import { todayBrt } from '../../lib/periods';

const fmt = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? '—' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v));
const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

const TONE: Record<OrderSituation, string> = {
  encerrada: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  em_producao: 'bg-sky-50 text-sky-800 border-sky-200',
  em_fila: 'bg-slate-50 text-slate-700 border-slate-200',
  sem_roteiro: 'bg-amber-50 text-amber-800 border-amber-200',
};

function Kpi({ label, value, tone = 'text-[#0f2544]', sub }: { label: string; value: string; tone?: string; sub?: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-2xl font-bold font-display ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

function Progress({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-slate-400 text-xs">sem planejado</span>;
  const w = Math.min(100, Math.max(0, pct));
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-20 h-2 bg-slate-100 rounded-full overflow-hidden inline-block">
        <span className={`block h-full ${pct >= 95 ? 'bg-emerald-500' : 'bg-sky-500'}`} style={{ width: `${w}%` }} />
      </span>
      <span className="font-mono text-xs">{fmt(pct, 1)}%</span>
    </span>
  );
}

/** embedded: dentro da página da máquina (sem barra de situação e sem título próprios). */
export function OrdersAnalyticsView({ catalog, embedded = false }: { catalog: CatalogData; embedded?: boolean }) {
  const { filters: global } = useGlobalFilters();
  const q = useMemo(() => scopedQueryFilters(embedded ? 'irog-machines' : 'orders-analytics', global), [global, embedded]);
  const resourceIds = useMemo(() => resourceIdsFor(catalog, q), [catalog, q]);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getOrdersAnalyticsData>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [situation, setSituation] = useState<OrderSituation | 'late' | ''>('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getOrdersAnalyticsData({ startDate: q.startDate, endDate: q.endDate, resourceIds, orderId: q.orderId || undefined, productId: q.productId || undefined }));
      setLoadedAt(Date.now());
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar as OPs.');
    } finally {
      setLoading(false);
    }
  }, [q, resourceIds]);

  useEffect(() => {
    load();
  }, [load]);

  const machineCode = useMemo(() => new Map(catalog.machines.map((m) => [m.id, m.code])), [catalog.machines]);
  const productName = useMemo(() => new Map(catalog.products.map((p) => [p.id, p.name])), [catalog.products]);

  const summary = useMemo(() => {
    if (!data) return null;
    const r = analyzeOrders({ ...data, resourceCode: (id) => (id ? machineCode.get(id) ?? '?' : '?'), period: { startDate: q.startDate, endDate: q.endDate }, today: todayBrt() });
    if (!resourceIds) return r;
    // recorte por máquina: só OPs que passam (ou apontaram) numa das máquinas escolhidas
    const set = new Set(resourceIds);
    const orders = r.orders.filter((o) => o.steps.some((s) => s.resourceId && set.has(s.resourceId)));
    const counts = { encerrada: 0, em_producao: 0, em_fila: 0, sem_roteiro: 0, total: orders.length, late: 0 };
    for (const o of orders) {
      counts[o.situation]++;
      if (o.late) counts.late++;
    }
    return { orders, counts, lossKg: orders.reduce((a, o) => a + o.lossKg, 0) };
  }, [data, machineCode, q.startDate, q.endDate, resourceIds]);

  const visible = useMemo(
    () => (summary?.orders ?? []).filter((o) => !situation || (situation === 'late' ? o.late : o.situation === situation)),
    [summary, situation],
  );

  return (
    <div className="space-y-5">
      {!embedded && <DataStatusBar startDate={q.startDate} endDate={q.endDate} loadedAt={loadedAt} onRefresh={load} />}
      {!embedded && (
        <div>
          <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-teal-700" /> Produção por OP
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Planejado × produzido <b>em cada etapa</b> (máquina) da OP, em kg. As etapas não são somadas: cada uma traz o mesmo kg planejado, e somar contaria o
            material duas vezes. Situação conforme as etapas enviadas pelo Iniflex.
          </p>
        </div>      )}

      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {loading && !summary && <p className="text-sm text-slate-500">Carregando OPs…</p>}

      {summary && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Kpi label="OPs no período" value={fmt(summary.counts.total)} sub="com apontamento ou prazo" />
            <Kpi label="Encerradas" value={fmt(summary.counts.encerrada)} tone="text-emerald-700" />
            <Kpi label="Em produção" value={fmt(summary.counts.em_producao)} tone="text-sky-700" />
            <Kpi label="Em fila" value={fmt(summary.counts.em_fila)} tone="text-slate-700" />
            <Kpi label="Atrasadas" value={fmt(summary.counts.late)} tone="text-red-700" sub="prazo vencido, etapa aberta" />
            <Kpi label="Perda das OPs" value={`${fmt(summary.lossKg)} kg`} tone="text-orange-700" sub="todas as etapas" />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['', 'late', 'em_producao', 'em_fila', 'encerrada', 'sem_roteiro'] as const).map((s) => (
              <button
                key={s || 'all'}
                type="button"
                onClick={() => setSituation(s)}
                className={`px-2.5 py-1 text-xs rounded-lg font-medium cursor-pointer ${situation === s ? 'bg-[#0f2544] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
              >
                {s === '' ? 'Todas' : s === 'late' ? 'Atrasadas' : SITUATION_LABEL[s]}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="p-2 w-6" />
                  <th className="p-2">OP</th>
                  <th className="p-2">Produto</th>
                  <th className="p-2">Situação</th>
                  <th className="p-2">Prazo</th>
                  <th className="p-2">Etapas</th>
                  <th className="p-2">1ª etapa: produzido / planejado</th>
                  <th className="p-2 text-right">No período (kg)</th>
                  <th className="p-2 text-right">Perda (kg)</th>
                  <th className="p-2">Último apont.</th>
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-6 text-center text-slate-500">Nenhuma OP no período com os filtros escolhidos.</td>
                  </tr>
                )}
                {visible.map((o) => (
                  <OrderRows key={o.id} o={o} product={o.productId ? productName.get(o.productId) : undefined} open={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            “No período” soma os apontamentos de todas as etapas da OP dentro das datas escolhidas — serve para ver a movimentação, não para comparar com o planejado.
          </p>
        </>
      )}
    </div>
  );
}

function OrderRows({ o, product, open, onToggle }: { o: OrderAnalysis; product?: string; open: boolean; onToggle: () => void }) {
  const f = o.firstStep;
  return (
    <>
      <tr className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={onToggle}>
        <td className="p-2 text-slate-400">{open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
        <td className="p-2 font-mono font-semibold">{o.orderNumber}</td>
        <td className="p-2 max-w-[260px] truncate" title={product}>{product ?? '—'}</td>
        <td className="p-2">
          <span className={`px-2 py-0.5 text-[11px] rounded border ${TONE[o.situation]}`}>{SITUATION_LABEL[o.situation]}</span>
          {o.late && (
            <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-red-700">
              <AlertTriangle className="w-3 h-3" /> atrasada
            </span>
          )}
        </td>
        <td className="p-2 font-mono text-xs">{fmtDate(o.dueDate)}</td>
        <td className="p-2 text-xs">{o.stepsDone}/{o.stepsTotal}</td>
        <td className="p-2 text-xs">
          {f ? (
            <span className="inline-flex items-center gap-2">
              <span className="font-mono">{f.resourceCode}</span> {fmt(f.producedKg)} / {fmt(f.plannedKg)} kg <Progress pct={f.progressPct} />
            </span>
          ) : (
            '—'
          )}
        </td>
        <td className="p-2 text-right font-mono text-xs">{fmt(o.producedInPeriodKg)}</td>
        <td className="p-2 text-right font-mono text-xs">{fmt(o.lossKg, 1)}</td>
        <td className="p-2 font-mono text-xs">{fmtDate(o.lastActivity)}</td>
      </tr>
      {open && (
        <tr className="bg-slate-50 border-b border-slate-200">
          <td />
          <td colSpan={9} className="p-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-2">Etapa</th>
                  <th className="py-1 pr-2">Máquina</th>
                  <th className="py-1 pr-2">Situação no Iniflex</th>
                  <th className="py-1 pr-2 text-right">Planejado (kg)</th>
                  <th className="py-1 pr-2 text-right">Produzido (kg)</th>
                  <th className="py-1 pr-2">Andamento</th>
                  <th className="py-1 pr-2 text-right">Perda (kg)</th>
                  <th className="py-1 text-right">Tempo apontado</th>
                </tr>
              </thead>
              <tbody>
                {o.steps.map((s) => (
                  <tr key={`${s.resourceId}-${s.seq}`} className="border-t border-slate-200">
                    <td className="py-1 pr-2">{s.offRoute ? <span className="text-amber-700">fora do roteiro</span> : s.stepCode ?? s.seq}</td>
                    <td className="py-1 pr-2 font-mono">{s.resourceCode}</td>
                    <td className="py-1 pr-2">{s.statusLabel ?? s.status ?? '—'}</td>
                    <td className="py-1 pr-2 text-right font-mono">{fmt(s.plannedKg)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{fmt(s.producedKg)}</td>
                    <td className="py-1 pr-2"><Progress pct={s.progressPct} /></td>
                    <td className="py-1 pr-2 text-right font-mono">{fmt(s.lossKg, 1)}</td>
                    <td className="py-1 text-right font-mono">{s.workedMinutes ? `${fmt(s.workedMinutes / 60, 1)} h` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}
