import { previewText, previewNote } from '../../lib/irog/preview';
import { OperatorCalculation } from '../CalculationHelp';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertCircle, ChevronRight, Info, Loader2, RefreshCw, UserCheck, X } from 'lucide-react';
import { api } from '../../lib/api';
import type { OperatorDetail, OperatorEfficiencyResult, OperatorItemRow } from '../../lib/irog/operators';
import type { CatalogData, DashboardFilters, OperatorRankingRow } from '../../types';
import { OperatorProgress } from './OperatorProgress';
import { Gauge } from './Gauge';
import { DataStatusBar } from './DataStatusBar';
import { IeoMethodology } from './IeoMethodology';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { scopedQueryFilters } from '../GlobalFilterBar';

/**
 * Índice de Eficiência do Operador (IEO) = Desempenho × Aproveitamento do turno × Qualidade.
 * Sem meta cadastrada para o índice: as barras usam cor neutra; o fator mais baixo de cada
 * operador é destacado ("onde ele perde"). Cálculo: src/lib/irog/operators.ts.
 */

const fmt1 = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(n);
const fmt0 = (n: number | null | undefined) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(n));
const fmtPct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${fmt1(n)}%`);
const fmtH = (min: number) => `${fmt1(min / 60)} h`;
/** Minutos inteiros como "1h05": linhas já arredondadas mantendo a soma, então Σ linhas = total. */
const fmtHM = (min: number) => {
  const m = Math.round(min);
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
};
const ALLOCATION_LABEL: Record<OperatorItemRow['allocationMethod'], string> = {
  exclusive: 'Tempo medido pelos horários do apontamento.',
  std_proportional: 'OPs simultâneas: trecho medido, repartido pela meta de cada OP.',
  weight_proportional: 'OPs simultâneas: trecho medido, repartido pelo peso de cada OP.',
  equal_split: 'Tempo ESTIMADO: OPs simultâneas sem meta nem peso, divididas em partes iguais. Não é medição real.',
};
const fmtDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (m) => m.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E)\b/g, (m) => m.toLowerCase());

const FACTORS = [
  { key: 'performancePercent', short: 'D', label: 'Desempenho', hint: 'ritmo contra a meta de cada item' },
  { key: 'utilizationPercent', short: 'A', label: 'Aproveitamento', hint: 'horas apontadas ÷ horas de turno' },
  { key: 'qualityPercent', short: 'Q', label: 'Qualidade', hint: '(kg − perdas de processo, manutenção e setup) ÷ kg' },
] as const;
type FactorKey = (typeof FACTORS)[number]['key'];

/** Fator mais baixo do operador (onde ele perde mais). */
function weakest(r: OperatorRankingRow): FactorKey | null {
  let best: { k: FactorKey; v: number } | null = null;
  for (const f of FACTORS) {
    const v = r[f.key];
    if (v === null) continue;
    if (!best || v < best.v) best = { k: f.key, v };
  }
  return best?.k ?? null;
}

function Bar({ value, max, strong }: { value: number | null; max: number; strong?: boolean }) {
  const w = value === null ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
      <div className={`h-full rounded-full ${strong ? 'bg-[#0f2544]' : 'bg-blue-500'}`} style={{ width: `${w}%` }} />
    </div>
  );
}

function FactorChip({ label, value, weak }: { label: string; value: number | null; weak: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] tabular-nums ${
        weak ? 'bg-amber-100 text-amber-900 font-semibold' : 'bg-slate-100 text-slate-600'
      }`}
      title={weak ? 'Menor fator do período. Confira o contexto do turno.' : undefined}
    >
      {label} {value === null ? '—' : fmt0(value)}
      {weak && <span aria-hidden>▼</span>}
    </span>
  );
}

function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-display font-bold text-[#0f2544] tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

interface Props {
  catalog: CatalogData;
  /** Abre a ficha deste operador ao carregar (ex.: link direto). */
  initialOperator?: string;
  /** Abre filtrado nesta máquina (ex.: aba "Por operador" da Eficiência da Produção). */
  initialMachineId?: string;
  /** Período inicial (para acompanhar o período escolhido em outra aba). */
  initialPeriod?: { startDate: string; endDate: string };
}

export function OperatorEfficiencyView({ catalog, initialOperator, initialMachineId, initialPeriod }: Props) {
  // Filtros globais (barra no topo). Embutida na Eficiência da Extrusora, usa o período e a máquina de lá.
  const { filters: global } = useGlobalFilters();
  const filters: Partial<DashboardFilters> = useMemo(() => {
    const q = scopedQueryFilters('irog-operators', global);
    return {
      startDate: initialPeriod?.startDate ?? q.startDate,
      endDate: initialPeriod?.endDate ?? q.endDate,
      sectorId: initialMachineId ? '' : q.sectorId,
      machineId: initialMachineId ?? q.machineId,
    };
  }, [global, initialPeriod?.startDate, initialPeriod?.endDate, initialMachineId]);
  const globalOperator = initialPeriod ? '' : global.operatorName;
  const [result, setResult] = useState<OperatorEfficiencyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(initialOperator ?? null);
  const [showHow, setShowHow] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  const requestId = useRef(0);
  const load = useCallback(async (f: Partial<DashboardFilters>) => {
    const id = ++requestId.current;
    setResult(null);
    setLoading(true);
    setError(null);
    try {
      const fresh = await api.getOperatorEfficiency(f);
      if (requestId.current !== id) return;
      setResult(fresh);
      setLoadedAt(Date.now());
    } catch (err: any) {
      if (requestId.current !== id) return;
      setError(err.message || 'Erro ao calcular o índice dos operadores.');
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filters);
  }, [filters, load]);

  useEffect(() => {
    if (globalOperator) setSelected(globalOperator);
  }, [globalOperator]);

  const detail: OperatorDetail | null = useMemo(() => (selected && result ? result.detail(selected) : null), [selected, result]);

  useEffect(() => {
    if (detail) detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [detail]);

  const ranking = result?.ranking ?? [];
  const withIndex = ranking.filter((r) => r.efficiencyIndexPercent !== null);
  const previews = ranking.filter((r) => r.preview).sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
  const withoutIndex = ranking.filter((r) => r.efficiencyIndexPercent === null && !r.preview);
  const fallback = withIndex.length ? undefined : result?.teamPreview;
  const teamRate = result?.teamAvgKgPerShiftHour ?? fallback?.rate;
  const maxIdx = Math.max(100, ...withIndex.map((r) => r.efficiencyIndexPercent ?? 0));

  return (
    <div className="space-y-6">
      <DataStatusBar startDate={filters.startDate} endDate={filters.endDate} loadedAt={loadedAt} onRefresh={() => load(filters)} />

      {/* Cabeçalho e filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-blue-600" />
              Índice de Eficiência do Operador
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Extrusora 101: tudo o que o operador produziu contra a meta de cada OP, sobre as horas dos turnos que ele trabalhou — descontadas as perdas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHow((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium text-[#0f2544] bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
              {showHow ? 'Fechar explicação' : 'Como o IEO é calculado'}
            </button>
            <button
              type="button"
              onClick={() => load(filters)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>
        </div>

        {showHow && <IeoMethodology />}

      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !result ? (
        <div className="h-48 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-sm text-slate-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Calculando…
        </div>
      ) : result ? (
        <>
          {fallback && <p className="text-sm font-semibold text-amber-900">Prévia da equipe · {fallback.count} de {ranking.length} operadores com dados suficientes</p>}
          {/* Cartões da equipe */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Card
              label={fallback ? 'IEO da equipe · Parcial' : 'IEO da equipe'}
              value={fmtPct(result.teamIndexPercent ?? fallback?.efficiencyIndexPercent ?? null)}
              sub={fallback ? `${fallback.count} operadores · perdas em conferência` : `${withIndex.length} operadores · ${result.totalShifts} turnos`}
            />
            <Card label="Desempenho" value={fmtPct(result.teamPerformancePercent ?? fallback?.performance ?? null)} sub="ritmo contra a meta dos itens" />
            <Card label="Aproveitamento do turno" value={fmtPct(result.teamUtilizationPercent ?? fallback?.utilization ?? null)} sub="horas apontadas ÷ horas de turno" />
            <Card label={fallback ? "Qualidade · Parcial" : "Qualidade"} value={fmtPct(result.teamQualityPercent ?? fallback?.qualityPercent ?? null)} sub="kg sem perda ÷ kg produzido" />
            <Card
              label="Média real kg/h"
              value={teamRate == null ? '—' : `${fmt1(teamRate)} kg/h`}
              sub="kg produzido ÷ horas de turno"
            />
          </div>

          {previews.length > 0 && (
            <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <h3 className="font-bold">Resultados parciais · perdas em conferência</h3>
              {!fallback && result.teamPreview && <p>Prévia da equipe · {result.teamPreview.count} de {ranking.length} operadores com base calculável · IEO <b>{fmtPct(result.teamPreview.efficiencyIndexPercent)}</b> · Qualidade <b>{fmtPct(result.teamPreview.qualityPercent)}</b></p>}
              <p className="text-xs">{previewNote} {!fallback && 'Os cartões acima usam apenas operadores com IEO confirmado.'}</p>
              {previews.map(r => (
                <button type="button" key={r.name} onClick={() => setSelected(r.name)} className="grid w-full gap-1 rounded-lg border border-amber-200 bg-white px-3 py-2 text-left hover:bg-amber-100 sm:grid-cols-3">
                  <b>{titleCase(r.name)}</b>
                  <span>IEO · {previewText(r,'efficiencyIndexPercent')}</span>
                  <span>Qualidade · {previewText(r,'qualityPercent')}</span>
                </button>
              ))}
            </section>
          )}
          {/* Ranking */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="mb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-bold text-[#0f2544]">Ranking por IEO confirmado</h3>
                <p className="text-xs text-slate-500">
                  Clique no operador para ver sua evolução na máquina. <span className="px-1 rounded bg-amber-100 text-amber-900">▼</span> marca o fator mais
                  baixo para investigação.
                </p>
              </div>
              {loading && (
                <span className="text-xs text-slate-400 inline-flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> atualizando
                </span>
              )}
            </div>

            {withIndex.length === 0 ? (
              <div className="h-24 flex items-center justify-center rounded-lg bg-slate-50 text-xs text-slate-500 text-center px-4">
                {ranking.length === 0
                  ? 'Nenhum apontamento com operador no período.'
                  : 'Sem IEO confirmado para o ranking no período.'}
              </div>
            ) : (
              <ol className="divide-y divide-slate-100">
                {withIndex.map((r, i) => {
                  const weak = weakest(r);
                  return (
                    <li key={r.name}>
                      <button
                        type="button"
                        onClick={() => setSelected(r.name)}
                        className={`w-full text-left py-3 px-2 -mx-2 rounded-lg grid grid-cols-[28px_1fr] sm:grid-cols-[28px_minmax(0,300px)_1fr_auto] items-center gap-x-3 gap-y-1.5 hover:bg-slate-50 cursor-pointer ${
                          selected === r.name ? 'bg-blue-50/60' : ''
                        }`}
                      >
                        <span className="text-sm font-semibold text-slate-400 tabular-nums">{i + 1}</span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-[#0f2544] truncate">{titleCase(r.name)}</span>
                          <span className="block text-[11px] text-slate-500">
                            Máq. {r.machines.join(', ')} · {fmt1(r.shiftCount)} turnos · {fmt0(r.producedKg)} kg
                            {r.avgKgPerShiftHour != null && <> · média real {fmt1(r.avgKgPerShiftHour)} kg/h</>}
                          </span>
                        </span>
                        <span className="col-start-2 sm:col-start-auto flex items-center gap-3">
                          <Bar value={r.efficiencyIndexPercent} max={maxIdx} strong />
                          <span className="w-16 text-right text-sm font-bold text-[#0f2544] tabular-nums">{fmtPct(r.efficiencyIndexPercent)}</span>
                        </span>
                        <span className="col-start-2 sm:col-start-auto flex items-center gap-1.5">
                          {FACTORS.map((f) => (
                            <FactorChip key={f.key} label={f.short} value={r[f.key]} weak={weak === f.key} />
                          ))}
                          <ChevronRight className="w-4 h-4 text-slate-300 hidden sm:block" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            {withoutIndex.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500">
                <span className="font-medium text-slate-600">Sem índice no período: </span>
                {withoutIndex.map((r, i) => (
                  <React.Fragment key={r.name}>
                    {i > 0 && ', '}
                    <button type="button" onClick={() => setSelected(r.name)} className="underline decoration-dotted hover:text-slate-800 cursor-pointer">
                      {titleCase(r.name)}
                    </button>
                  </React.Fragment>
                ))}
                <span> — Abra a ficha para conferir turnos, metas e perdas atribuídas ao operador.</span>
              </div>
            )}
          </div>

          {detail && <OperatorDetailPanel ref={detailRef} detail={detail} filters={filters} onClose={() => setSelected(null)} />}
        </>
      ) : null}
    </div>
  );
}

const OperatorDetailPanel = React.forwardRef<HTMLDivElement, { detail: OperatorDetail; filters: Partial<DashboardFilters>; onClose: () => void }>(function OperatorDetailPanel(
  { detail, filters, onClose },
  ref,
) {
  const s = detail.summary;
  const weak = weakest(s);
  const shiftHours = s.shiftMinutes / 60;
  // escala do ritmo: até 25% acima do maior entre ritmo, média real e meta, em dezenas
  const rateMax = Math.max(10, Math.ceil((Math.max(s.kgPerHour ?? 0, s.avgKgPerShiftHour ?? 0, s.targetKgPerHour ?? 0) * 1.25) / 10) * 10);
  return (
    <div ref={ref} className="bg-white border border-slate-200 rounded-xl p-5 space-y-6 scroll-mt-4">
      <OperatorCalculation detail={detail} title={s.name} />
      {/* Cabeçalho da ficha */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Ficha do operador</div>
          <h3 className="text-lg font-display font-bold text-[#0f2544]">{titleCase(s.name)}</h3>
          <div className="text-xs text-slate-500 mt-0.5">
            Máquinas {s.machines.join(', ')} · {s.records} apontamentos · {fmt1(s.shiftCount)} turnos ({fmt1(shiftHours)} h) · {fmt0(s.producedKg)} kg
          </div>
        </div>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" aria-label="Fechar ficha">
          <X className="w-4 h-4" />
        </button>
      </div>

      <OperatorProgress key={JSON.stringify([s.name,filters.startDate,filters.endDate,detail.resourceIds])} detail={detail} start={filters.startDate ?? ''} end={filters.endDate ?? ''} />
      {/* Índice e fatores */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        <Gauge
          label={s.preview?.efficiencyIndexPercent != null ? "IEO · Parcial" : "Índice de Eficiência (IEO)"}
          value={s.efficiencyIndexPercent ?? s.preview?.efficiencyIndexPercent ?? null}
          max={100}
          display={fmtPct(s.efficiencyIndexPercent ?? s.preview?.efficiencyIndexPercent ?? null)}
          sub={`${fmt0(s.standardMinutes)} min-meta em ${fmt0(s.shiftMinutes)} min de turno`}
          strong
          size="lg"
        />
        {FACTORS.map((f) => (
          <div key={f.key} className={`rounded-xl ${weak === f.key ? 'ring-2 ring-amber-400' : ''}`}>
            <Gauge
              label={f.key === 'qualityPercent' && s.preview ? 'Qualidade · Parcial' : weak === f.key ? `${f.label} ▼ conferir` : f.label}
              value={f.key === 'qualityPercent' && s.preview ? s.preview.qualityPercent : s[f.key]}
              max={100}
              display={fmtPct(f.key === 'qualityPercent' && s.preview ? s.preview.qualityPercent : s[f.key])}
              sub={
                f.key === 'performancePercent'
                  ? `${fmt0(s.standardMinutes)} min-meta ÷ ${fmt0(s.workedMinutes)} min apontados`
                  : f.key === 'utilizationPercent'
                    ? `${fmtH(s.workedMinutes)} apontadas ÷ ${fmtH(s.shiftMinutes)} de turno`
                    : s.lossKg === null
                      ? 'sem perda por operador no período'
                      : `${fmt1(s.lossKg)} kg de perda em ${fmt0(s.producedKg)} kg${s.setupLossKg ? ` (setup: ${fmt1(s.setupLossKg)} kg)` : ''}`
              }
            />
          </div>
        ))}
        <Gauge
          label="Ritmo"
          value={s.kgPerHour}
          max={rateMax}
          display={`${fmt1(s.kgPerHour)} kg/h`}
          target={s.targetKgPerHour ?? null}
          targetLabel={s.targetKgPerHour ? `Meta das OPs: ${fmt1(s.targetKgPerHour)} kg/h` : undefined}
          sub={`${fmt0(s.producedKg)} kg em ${fmtH(s.workedMinutes)} apontadas`}
        />
        <Gauge
          label="Média real kg/h"
          value={s.avgKgPerShiftHour ?? null}
          max={rateMax}
          display={`${fmt1(s.avgKgPerShiftHour)} kg/h`}
          target={s.targetKgPerHour ?? null}
          targetLabel={s.targetKgPerHour ? `Meta das OPs: ${fmt1(s.targetKgPerHour)} kg/h` : undefined}
          sub={`${fmt0(s.producedKg)} kg ÷ ${fmtH(s.shiftMinutes)} de turno (inclui paradas no turno)`}
        />
      </div>

      {/* Evolução */}
      {detail.daily.length > 1 && (
        <div>
          <h4 className="text-sm font-display font-bold text-[#0f2544] mb-1">Evolução dia a dia</h4>
          <p className="text-xs text-slate-500 mb-2">Por data do turno (o 3º turno conta no dia em que começou).</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={detail.daily}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={12} />
                <YAxis unit="%" width={44} tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, (max: number) => Math.max(100, Math.ceil(max / 25) * 25)]} />
                <Tooltip formatter={(v: any) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(1)}%`)} labelFormatter={(l: any) => fmtDay(String(l))} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {s.preview && <Line dataKey="previewIEO" name="IEO parcial" stroke="#b45309" strokeWidth={0} dot={{ r: 4, fill: '#b45309' }} connectNulls={false} isAnimationActive={false} />}
                <Line type="monotone" dataKey="efficiencyIndexPercent" name="Índice" stroke="#0f2544" strokeWidth={2.5} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="performancePercent" name="Desempenho" stroke="#3b82f6" strokeWidth={1.2} dot={false} connectNulls={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="utilizationPercent" name="Aproveitamento" stroke="#f59e0b" strokeWidth={1.2} dot={false} connectNulls={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Item a item */}
      <div>
        <h4 className="text-sm font-display font-bold text-[#0f2544] mb-1">Item a item — produção contra a meta</h4>
        <p className="text-xs text-slate-500 mb-2">
          % da meta = minutos-meta ÷ tempo gasto no item. A participação no tempo mostra quanto cada item pesa no resultado.
          {detail.items.some((i) => i.allocationMethod !== 'exclusive') && (
            <> OPs simultâneas na mesma máquina dividem o tempo (passe o mouse no tempo para ver como).</>
          )}
          {detail.items.some((i) => i.timeIsEstimated) && (
            <span className="text-amber-700"> ≈ = tempo estimado (divisão igual, sem meta nem peso): não é medição real.</span>
          )}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 pr-3 text-left font-semibold">Máq.</th>
                <th className="py-2 pr-3 text-left font-semibold">Produto</th>
                <th className="py-2 pr-3 text-right font-semibold">Quantidade</th>
                <th className="py-2 pr-3 text-right font-semibold">Tempo gasto</th>
                <th className="py-2 pr-3 text-right font-semibold">Meta/h</th>
                <th className="py-2 pr-3 text-right font-semibold">Real/h</th>
                <th className="py-2 pr-3 text-right font-semibold">% da meta</th>
                <th className="py-2 text-right font-semibold">% do tempo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {detail.items.map((it) => (
                <tr key={`${it.machine}|${it.productId}|${it.unit}`} className="text-slate-700">
                  <td className="py-1.5 pr-3 tabular-nums">{it.machine}</td>
                  <td className="py-1.5 pr-3 max-w-[320px] truncate" title={it.productName}>
                    {it.productName}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {fmt1(it.quantity)} {it.unit}
                  </td>
                  <td
                    className={`py-1.5 pr-3 text-right tabular-nums ${it.timeIsEstimated ? 'text-amber-700 italic' : ''}`}
                    title={ALLOCATION_LABEL[it.allocationMethod]}
                  >
                    {it.timeIsEstimated ? '≈ ' : ''}
                    {fmtHM(it.spentMinutesDisplay)}
                    {it.timeIsEstimated && <span className="ml-1 text-[10px] not-italic font-semibold uppercase">estimado</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{fmt1(it.targetPerHour)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{fmt1(it.actualPerHour)}</td>
                  <td className={`py-1.5 pr-3 text-right tabular-nums font-semibold ${it.targetPercent !== null && it.targetPercent < 80 ? 'text-amber-700' : 'text-[#0f2544]'}`}>
                    {fmtPct(it.targetPercent)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{fmt1(it.timeSharePercentDisplay)}%</td>
                </tr>
              ))}
            </tbody>
            {detail.items.length > 1 && (
              <tfoot className="border-t border-slate-200 text-slate-700 font-semibold">
                <tr>
                  <td className="py-1.5 pr-3" colSpan={3}>
                    Total dos itens
                  </td>
                  <td
                    className={`py-1.5 pr-3 text-right tabular-nums ${detail.items.some((i) => i.timeIsEstimated) ? 'text-amber-700' : ''}`}
                    title={detail.items.some((i) => i.timeIsEstimated) ? 'Inclui tempo estimado (divisão igual).' : undefined}
                  >
                    {detail.items.some((i) => i.timeIsEstimated) ? '≈ ' : ''}
                    {fmtHM(detail.itemsSpentMinutesDisplay)}
                  </td>
                  <td colSpan={3} />
                  <td className="py-1.5 text-right tabular-nums">100,0%</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Turnos */}
        <div>
          <h4 className="text-sm font-display font-bold text-[#0f2544] mb-2">Turnos trabalhados</h4>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                <tr>
                  <th className="py-2 pr-3 text-left font-semibold">Data</th>
                  <th className="py-2 pr-3 text-left font-semibold">Turno</th>
                  <th className="py-2 pr-3 text-left font-semibold">Máq.</th>
                  <th className="py-2 pr-3 text-right font-semibold">Apontado</th>
                  <th className="py-2 pr-3 text-right font-semibold">Aproveit.</th>
                  <th className="py-2 text-right font-semibold">Desemp.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.shifts.map((t) => (
                  <tr key={`${t.date}|${t.shiftCode}`} className="text-slate-700">
                    <td className="py-1.5 pr-3 tabular-nums">{fmtDay(t.date)}</td>
                    <td className="py-1.5 pr-3">{t.shiftCode}</td>
                    <td className="py-1.5 pr-3">{t.machines.join(', ')}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmtHM(t.workedMinutes)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmtPct(t.utilizationPercent)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtPct(t.performancePercent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Perdas */}
        <div>
          <h4 className="text-sm font-display font-bold text-[#0f2544] mb-2">Perdas atribuídas</h4>
          {detail.losses.length === 0 ? (
            <div className="h-20 flex items-center justify-center rounded-lg bg-slate-50 text-xs text-slate-500">
              {s.lossKg === null ? 'Sem perda por operador no período (planilha de outubro).' : 'Nenhuma perda atribuída no período.'}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                  <tr>
                    <th className="py-2 pr-3 text-left font-semibold">Data</th>
                    <th className="py-2 pr-3 text-left font-semibold">Máq.</th>
                    <th className="py-2 pr-3 text-left font-semibold">Motivo</th>
                    <th className="py-2 pr-3 text-right font-semibold">kg</th>
                    <th className="py-2 pr-3 text-left font-semibold">Tipo</th>
                    <th className="py-2 text-left font-semibold">Lançada por</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.losses.map((l, i) => (
                    <tr key={i} className="text-slate-700">
                      <td className="py-1.5 pr-3 tabular-nums">{fmtDay(l.date)}</td>
                      <td className="py-1.5 pr-3">{l.machine}</td>
                      <td className="py-1.5 pr-3">{l.reason}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt1(l.kg)}</td>
                      <td className="py-1.5 pr-3">
                        {l.isSetup ? (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700" title="Perda de setup: entra na qualidade e é mostrada à parte">setup</span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 font-semibold">processo / manutenção</span>
                        )}
                      </td>
                      <td className="py-1.5 text-slate-500">{l.loggedBy ? titleCase(l.loggedBy) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
