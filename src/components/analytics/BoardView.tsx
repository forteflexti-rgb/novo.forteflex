import {comparisonChecks,machineChecks} from '../../lib/analytics/board';
import { ExecutiveReview } from './ExecutiveReview';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Briefcase, Minus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import type { CatalogData, IrogFactoryOverview } from '../../types';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { resourceIdsFor, scopedQueryFilters } from '../GlobalFilterBar';
import { DataStatusBar } from '../irog/DataStatusBar';
import { compareMetric, planAdherence, previousPeriod, queueLoad, weakestComponent, type BoardOperation, type Delta } from '../../lib/analytics/board';

const n = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d }));
const fmtDate = (d: string) => d.split('-').reverse().join('/');
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function DeltaCard({ label, d, unit, pp, higherIsBetter = true, paused=false }: { paused?:boolean; label: string; d: Delta; unit: string; pp?: boolean; higherIsBetter?: boolean }) {
  const good = d.diff === null || d.diff === 0 ? null : d.diff > 0 === higherIsBetter;
  const Icon = d.diff === null || d.diff === 0 ? Minus : d.diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-xl font-bold font-display text-[#0f2544]">{paused ? 'Em conferência' : d.current === null ? 'Não calculável' : `${n(d.current, pp ? 1 : 0)}${unit}`}</div>
      <div className={`text-xs inline-flex items-center gap-0.5 ${good === null ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-red-700'}`}>
        <Icon className="w-3.5 h-3.5" />
        {d.diff === null ? 'sem base de comparação' : pp ? `${d.diff > 0 ? '+' : ''}${n(d.diff)} p.p.` : `${d.relPct !== null ? `${d.relPct > 0 ? '+' : ''}${n(d.relPct)}%` : '—'}`}
        <span className="text-slate-400 ml-1">antes: {d.previous === null ? '—' : `${n(d.previous, pp ? 1 : 0)}${unit}`}</span>
      </div>
    </div>
  );
}

export function BoardView({ catalog }: { catalog: CatalogData }) {
  const { filters: global } = useGlobalFilters();
  const q = useMemo(() => scopedQueryFilters('board', global), [global]);
  const resourceIds = useMemo(() => resourceIdsFor(catalog, q), [catalog, q]);
  const prev = useMemo(() => previousPeriod(q), [q]);
  const yearStart = `${q.endDate.slice(0, 4)}-01-01`;
  const [cur, setCur] = useState<IrogFactoryOverview | null>(null);
  const [before, setBefore] = useState<IrogFactoryOverview | null>(null);
  const [year, setYear] = useState<IrogFactoryOverview | null>(null);
  const [ops, setOps] = useState<BoardOperation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);

  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    setCur(null); setBefore(null); setYear(null); setOps([]);
    setLoading(true);
    setError(null);
    try {
      const base = { sectorId: q.sectorId, lineId: q.lineId, machineId: q.machineId, includeDemo: false };
      const [c, b, y, o] = await Promise.all([
        api.getIrogOverview({ ...base, startDate: q.startDate, endDate: q.endDate }),
        api.getIrogOverview({ ...base, ...prev }),
        api.getIrogOverview({ ...base, startDate: yearStart, endDate: q.endDate }),
        api.getBoardOperations(),
      ]);
      if (current !== request.current) return;
      setCur(c);
      setBefore(b);
      setYear(y);
      setOps(o);
      setLoadedAt(Date.now());
    } catch (err: any) {
      if (current !== request.current) return;
      setError(err.message || 'Erro ao carregar a visão da Diretoria.');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [q, prev, yearStart]);

  useEffect(() => {
    load();
  }, [load]);

  const scopedOps = useMemo(() => (resourceIds ? ops.filter((o) => o.resource_id && resourceIds.includes(o.resource_id)) : ops), [ops, resourceIds]);
  const adherence = useMemo(() => planAdherence(scopedOps, q), [scopedOps, q]);
  const queue = useMemo(() => queueLoad(scopedOps).slice(0, 10), [scopedOps]);
  const machineName = useMemo(() => new Map(catalog.machines.map((m) => [m.id, `${m.code} — ${m.name}`])), [catalog.machines]);

  const f = cur?.factory;
  const pf = before?.factory;
  const currentIssues=comparisonChecks(cur);
  const previousIssues=comparisonChecks(before);
  const comparable=!currentIssues.length && !previousIssues.length;
  const lossPct = (overview: IrogFactoryOverview | null) => {
    const x = overview?.factory;
    return x && x.producedQuantity > 0 && overview.machines.every(m => !m.balance?.days || (m.balance.kg != null && m.balance.loss != null && !m.balance.daysWithoutLoss))
      ? (x.lossQuantity / x.producedQuantity) * 100 : null;
  };

  const goals = useMemo(
    () =>
      (cur?.machines ?? [])
        .filter((m) => m.irogPercent !== null || m.targetIrogPercent !== null)
        .map((m) => ({ ...m, gap: !machineChecks(m).length && m.irogPercent !== null && m.targetIrogPercent !== null ? m.irogPercent - m.targetIrogPercent : null, weak: !machineChecks(m).length ? weakestComponent(m) : null }))
        .sort((a, b) => (a.gap ?? 999) - (b.gap ?? 999)),
    [cur],
  );

  const monthly = useMemo(() => {
    const byMonth = new Map((year?.charts.monthlyIrog ?? []).map((r) => [r.period.slice(0, 7), r]));
    const out = [];
    const last = Number(q.endDate.slice(5, 7));
    for (let i = 1; i <= last; i++) {
      const key = `${q.endDate.slice(0, 4)}-${String(i).padStart(2, '0')}`;
      const r = byMonth.get(key);
      out.push({
        month: MONTHS[i - 1],
        irog: r?.irog ?? null,
        availability: r?.availability ?? null,
        performance: r?.performance ?? null,
        quality: r?.quality ?? null,
        kg: r?.realized ?? 0,
        lossKg: r?.lossKg ?? 0,
        opBasisPct: r?.opBasisPct ?? null,
        pendingDays: r?.pendingDays ?? 0,
        hasData: !!r && (r.realized ?? 0) > 0,
      });
    }
    return out;
  }, [year, q.endDate]);
  const monthsWithData = monthly.filter((m) => m.irog !== null).length;

  return (
    <div className="space-y-5">
      <DataStatusBar startDate={q.startDate} endDate={q.endDate} loadedAt={loadedAt} onRefresh={load} />
      <div>
        <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
          <Briefcase className="w-5 h-5 text-teal-700" /> Visão da Diretoria
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          {fmtDate(q.startDate)} a {fmtDate(q.endDate)}, comparado com o período anterior de mesmo tamanho ({fmtDate(prev.startDate)} a {fmtDate(prev.endDate)}). Somente dados
          reais.
        </p>
      </div>
      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {loading && !cur && <p className="text-sm text-slate-500">Calculando…</p>}

      {f && (
        <>
          {cur && <ExecutiveReview current={cur} previous={before} start={q.startDate} end={q.endDate}/>}
          <section>
            <h3 className="text-sm font-semibold text-[#0f2544] mb-2">1. Período atual × anterior</h3>
            {!comparable && <details className="mb-3 p-3 bg-amber-50 text-amber-950 rounded-lg text-sm">
              <summary className="font-semibold cursor-pointer">Comparação de IROG, disponibilidade e desempenho suspensa · conferir dados</summary>
              {!!currentIssues.length && <p>Período atual · {currentIssues.join(' / ')}</p>}
              {!!previousIssues.length && <p>Período anterior · {previousIssues.join(' / ')}</p>}
              <p>Confira paradas e perdas no Iniflex, inclusive os dias sem ocorrências. Os valores da tabela por máquina são para conferência.</p>
            </details>}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              <DeltaCard paused={!comparable} label="IROG" d={compareMetric(comparable?f.irogPercent:null, comparable?pf?.irogPercent:null)} unit="%" pp />
              <DeltaCard paused={!comparable} label="Disponibilidade" d={compareMetric(comparable?f.availabilityPercent:null, comparable?pf?.availabilityPercent:null)} unit="%" pp />
              <DeltaCard paused={!comparable} label="Desempenho" d={compareMetric(comparable?f.performancePercent:null, comparable?pf?.performancePercent:null)} unit="%" pp />
              <DeltaCard label="Qualidade" d={compareMetric(lossPct(cur)==null?null:f.qualityPercent,lossPct(before)==null?null:pf?.qualityPercent)} unit="%" pp />
              <DeltaCard label="Produzido" d={compareMetric(f.producedQuantity, pf?.producedQuantity)} unit=" kg" />
              <DeltaCard label="Perda sobre produzido" d={compareMetric(lossPct(cur), lossPct(before))} unit="%" pp higherIsBetter={false} />
            </div>
            {pf && pf.recordsCount === 0 && <p className="text-[11px] text-amber-700 mt-1">O período anterior não tem apontamentos no sistema — sem base de comparação.</p>}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="font-bold text-sm text-slate-900">Produção e perdas por máquina</h3>
            <p className="text-xs text-slate-600 mt-1">Peso processado em cada etapa. Não some as etapas para obter produto acabado.</p>
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-xs text-right whitespace-nowrap">
                <thead className="text-slate-600 bg-slate-50"><tr>
                  {['Máquina','Dias com produção','Produção (kg)','Variação (kg)','Perda (kg)','Perda (kg/t)','Vínculo pendente'].map(x=><th key={x} className="p-2">{x}</th>)}
                </tr></thead>
                <tbody>{cur?.machines.map(m=>{
                  const b=m.balance;
                  const old=before?.machines.find(p=>p.id===m.id)?.balance;
                  if(!b) return null;
                  const delta=b.kg!=null && old?.kg!=null ? b.kg-old.kg : null;
                  return <tr key={m.id} className="border-t tabular-nums">
                    <td className="p-2 font-semibold">{m.code || m.name}{b.report?' *':''}</td>
                    <td className="p-2">{b.days}</td><td className="p-2">{n(b.kg,2)}</td>
                    <td className="p-2">{delta!=null && delta>0?'+':''}{n(delta,2)}</td>
                    <td className="p-2">{b.records?n(b.loss,2):'Sem registro'}</td>
                    <td className="p-2">{n(b.lossPerTon,2)}</td>
                    <td className={b.pending?'p-2 text-amber-800 font-semibold':'p-2'}>{b.pending?b.pending+' lanç. · '+(b.pendingKg==null?'peso pendente':n(b.pendingKg,2)+' kg'):'—'}</td>
                  </tr>
                })}</tbody>
              </table>
            </div>
            <p className="text-xs text-slate-600 mt-2">A variação usa o período anterior. Somente API Iniflex. Na 101, a conferência inclui operador, OP, data, horário e peso. Nas demais máquinas, indica perdas sem nome de operador.</p>
            {cur?.machines.some(m=>m.balance?.days && (m.balance.loss==null || m.balance.daysWithoutLoss>0)) &&
              <p className="text-xs bg-amber-50 text-amber-900 p-2 mt-2">Há dias de produção sem registro de perda ou sem peso confirmado. O percentual geral de perdas está indisponível. Confira a origem antes de interpretar a qualidade e o IROG.</p>}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-semibold text-[#0f2544] mb-1">2. Meta × realizado do IROG por máquina</h3>
            <p className="text-[11px] text-slate-500 mb-2">Desvio e ponto fraco ficam em aberto se faltarem registros de perdas, paradas ou dados de cálculo. Ordenado pelo maior desvio negativo. “Ponto fraco” = o menor entre disponibilidade, desempenho e qualidade.</p>
            {goals.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">Dados insuficientes.</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-200">
                    <th className="py-1 pr-2">Máquina</th>
                    <th className="py-1 pr-2 text-right">IROG</th>
                    <th className="py-1 pr-2 text-right">Meta</th>
                    <th className="py-1 pr-2 text-right">Desvio</th>
                    <th className="py-1 pr-2">Ponto fraco</th>
                    <th className="py-1 text-right">Produzido (kg)</th>
                  </tr>
                </thead>
                <tbody>
                  {goals.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100">
                      <td className="py-1 pr-2">{m.code ? `${m.code} — ${m.name}` : m.name}</td>
                      <td className="py-1 pr-2 text-right font-mono">{m.irogPercent === null ? 'Não calculável' : `${n(m.irogPercent)}%${machineChecks(m).length?" · provisório":""}`}</td>
                      <td className="py-1 pr-2 text-right font-mono">{m.targetIrogPercent === null ? 'sem meta' : `${n(m.targetIrogPercent)}%`}</td>
                      <td className={`py-1 pr-2 text-right font-mono ${m.gap === null ? '' : m.gap < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{m.gap === null ? '—' : `${m.gap > 0 ? '+' : ''}${n(m.gap)} p.p.`}</td>
                      <td className="py-1 pr-2">{m.weak ?? '—'}</td>
                      <td className="py-1 text-right font-mono">{n(m.producedQuantity, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <section className="bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-[#0f2544] mb-1">3. Programado × realizado pelas OPs</h3>
              <p className="text-[11px] text-slate-500 mb-2">
                Etapas de OP com término programado no período (Iniflex). “No prazo” = encerrada até a data programada.
              </p>
              {adherence.total.scheduled === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">Dados insuficientes: nenhuma etapa programada para terminar no período.</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 mb-3 text-center">
                    <div className="rounded-lg bg-slate-50 p-2"><div className="text-[11px] text-slate-500">Programadas</div><div className="text-lg font-bold">{adherence.total.scheduled}</div></div>
                    <div className="rounded-lg bg-slate-50 p-2"><div className="text-[11px] text-slate-500">Encerradas</div><div className="text-lg font-bold">{adherence.total.done}</div></div>
                    <div className="rounded-lg bg-slate-50 p-2"><div className="text-[11px] text-slate-500">No prazo</div><div className="text-lg font-bold text-[#0f2544]">{n(adherence.total.onTimePct)}%</div></div>
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-500 border-b border-slate-200">
                        <th className="py-1 pr-2">Máquina</th>
                        <th className="py-1 pr-2 text-right">Programadas</th>
                        <th className="py-1 pr-2 text-right">Encerradas</th>
                        <th className="py-1 pr-2 text-right">No prazo</th>
                        <th className="py-1 text-right">kg programado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adherence.rows.map((r) => (
                        <tr key={r.resourceId ?? r.resourceCode} className="border-b border-slate-100">
                          <td className="py-1 pr-2">{(r.resourceId && machineName.get(r.resourceId)) || r.resourceCode}</td>
                          <td className="py-1 pr-2 text-right font-mono">{r.scheduled}</td>
                          <td className="py-1 pr-2 text-right font-mono">{r.done}</td>
                          <td className="py-1 pr-2 text-right font-mono">{n(r.onTimePct)}%</td>
                          <td className="py-1 text-right font-mono">{n(r.plannedKg, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-[#0f2544] mb-1">4. Gargalos — carga em fila por máquina</h3>
              <p className="text-[11px] text-slate-500 mb-2">Horas previstas das etapas ainda não encerradas (em fila ou em produção), hoje. Onde o trabalho está esperando.</p>
              {queue.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">Nenhuma etapa em fila.</p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={queue.map((r) => ({ name: r.resourceCode, horas: Number(r.hours.toFixed(1)), etapas: r.operations }))} layout="vertical" margin={{ left: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 10 }} unit=" h" />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={50} />
                      <Tooltip formatter={(v: any, k: any) => (k === 'horas' ? [`${n(Number(v))} h`, 'Carga em fila'] : [v, k])} />
                      <Bar dataKey="horas" fill="#0f2544" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {queue.some((r) => r.withoutTime > 0) && (
                <p className="text-[11px] text-amber-700 mt-1">{queue.reduce((s, r) => s + r.withoutTime, 0)} etapa(s) sem tempo previsto no Iniflex não entram nas horas.</p>
              )}
            </section>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-semibold text-[#0f2544] mb-1">5. Visão mensal {q.endDate.slice(0, 4)}</h3>
            <p className="text-[11px] text-slate-500 mb-2">
              {monthsWithData} mês(es) com dados.
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={monthly}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 10 }} unit="%" domain={[0, (max: number) => Math.max(100, Math.ceil(max / 25) * 25)]} />
                  <Tooltip formatter={(v: any, k: any) => [v === null ? 'sem dados' : `${n(Number(v))}%`, k]} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="irog" name="IROG" fill="#0f2544" radius={[3, 3, 0, 0]} />
                  <Line dataKey="availability" name="Disponibilidade" stroke="#0d9488" />
                  <Line dataKey="performance" name="Desempenho" stroke="#f97316" />
                  <Line dataKey="quality" name="Qualidade" stroke="#64748b" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <table className="w-full text-xs mt-4">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-1 pr-2">Mês</th>
                  <th className="py-1 pr-2 text-right">Disponibilidade</th>
                  <th className="py-1 pr-2 text-right">Desempenho</th>
                  <th className="py-1 pr-2 text-right">Qualidade</th>
                  <th className="py-1 pr-2 text-right">IROG</th>
                  <th className="py-1 pr-2 text-right">Produzido (kg)</th>
                  <th className="py-1 pr-2 text-right">Perda (kg)</th>
                  <th className="py-1 text-right" title="Parte do kg cujo desempenho foi medido pela meta da OP do Iniflex; o resto, pelo padrão provisório">
                    Medido pela meta da OP
                  </th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((m) => (
                  <tr key={m.month} className="border-b border-slate-100">
                    <td className="py-1 pr-2 capitalize">{m.month}</td>
                    {m.hasData ? (
                      <>
                        <td className="py-1 pr-2 text-right font-mono">{m.availability === null ? '—' : `${n(m.availability)}%`}</td>
                        <td className="py-1 pr-2 text-right font-mono">{m.performance === null ? '—' : `${n(m.performance)}%`}</td>
                        <td className="py-1 pr-2 text-right font-mono">{m.quality === null ? '—' : `${n(m.quality)}%`}</td>
                        <td className="py-1 pr-2 text-right font-mono font-semibold" title={m.irog === null && m.pendingDays ? `${m.pendingDays} dia(s)-máquina com dado pendente` : undefined}>
                          {m.irog === null ? 'Não calculável' : `${n(m.irog)}%`}
                        </td>
                        <td className="py-1 pr-2 text-right font-mono">{n(m.kg, 0)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{n(m.lossKg, 0)}</td>
                        <td className="py-1 text-right font-mono">{m.opBasisPct === null ? '—' : `${n(m.opBasisPct, 0)}%`}</td>
                      </>
                    ) : (
                      <td colSpan={7} className="py-1 text-slate-400">sem dados no sistema</td>
                    )}
                  </tr>
                ))}
                {year && (
                  <tr className="border-t-2 border-slate-300 font-semibold bg-slate-50">
                    <td className="py-1.5 pr-2">Total {q.endDate.slice(0, 4)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{year.factory.availabilityPercent === null ? '—' : `${n(year.factory.availabilityPercent)}%`}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{year.factory.performancePercent === null ? '—' : `${n(year.factory.performancePercent)}%`}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{year.factory.qualityPercent === null ? '—' : `${n(year.factory.qualityPercent)}%`}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{year.factory.irogPercent === null ? 'Não calculável' : `${n(year.factory.irogPercent)}%`}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{n(year.factory.producedQuantity, 0)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{n(year.factory.lossQuantity, 0)}</td>
                    <td className="py-1.5 text-right font-mono">
                      {(() => {
                        const kg = monthly.reduce((s, m) => s + (m.opBasisPct !== null ? m.kg : 0), 0);
                        const op = monthly.reduce((s, m) => s + (m.opBasisPct !== null ? (m.kg * m.opBasisPct) / 100 : 0), 0);
                        return kg > 0 ? `${n((op / kg) * 100, 0)}%` : '—';
                      })()}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="text-[11px] text-slate-500 mt-2">
              Cada mês é calculado só com os dados dele. O total do ano soma tempos e quantidades de todos os meses (não é a média dos percentuais). Desempenho medido pela meta
              de cada OP no Iniflex (kg planejado ÷ tempo previsto); OP sem meta válida usa o padrão provisório.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
