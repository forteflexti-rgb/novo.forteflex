import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertCircle, Gauge as GaugeIcon, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import type { EquipmentEfficiency } from '../../lib/irog/equipment';
import type { CatalogData } from '../../types';
import { OperatorEfficiencyView } from './OperatorEfficiencyView';
import { Gauge } from './Gauge';
import { DataStatusBar } from './DataStatusBar';

/**
 * Eficiência da Produção — por equipamento e por operador (aprovado em 02/12/2026, extrusora 101).
 * Meta de cada OP vinda do Iniflex; turnos da máquina; setup à parte. Só o IEO usa estas regras:
 * o IROG da máquina não muda. Cálculo: src/lib/irog/equipment.ts e src/lib/irog/operators.ts.
 */

const nf = (d: number) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = (n: number | null | undefined) => (n === null || n === undefined ? '—' : nf(0).format(n));
const f1 = (n: number | null | undefined) => (n === null || n === undefined ? '—' : nf(1).format(n));
const pc = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${nf(1).format(n * 100)}%`);
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const first = (name: string) => name.split(' ')[0].replace(/^(.)(.*)$/, (_, a: string, b: string) => a + b.toLowerCase());
const REASON: Record<string, string> = {
  'SET UP INICIAL OP': 'Setup inicial da OP',
  'SET UP TRANSIÇÃO': 'Setup de transição',
  'SET UP PARTIDA': 'Setup de partida',
  'PROBLEMAS DURANTE O PROCESSO': 'Problemas durante o processo',
  MANUTENÇÃO: 'Manutenção',
};

type Period = { startDate: string; endDate: string; label: string };

/** Mês atual (até hoje) e os dois anteriores, no horário de Brasília. */
function monthOptions(): Period[] {
  const now = new Date(Date.now() - 3 * 3600000);
  const out: Period[] = [];
  for (let i = 0; i < 3; i++) {
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth() - i;
    const start = new Date(Date.UTC(y, m, 1));
    const end = i === 0 ? now : new Date(Date.UTC(y, m + 1, 0));
    const label = start.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    out.push({ startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10), label: label[0].toUpperCase() + label.slice(1) + (i === 0 ? ' (até hoje)' : '') });
  }
  return out;
}

function Kpi({ label, value, sub, tone = 'navy' }: { label: string; value: string; sub?: string; tone?: 'navy' | 'teal' | 'orange' }) {
  const color = tone === 'teal' ? 'text-teal-700' : tone === 'orange' ? 'text-orange-800' : 'text-[#0f2544]';
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-display font-bold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500 leading-snug">{sub}</div>}
    </div>
  );
}

function pctBadge(v: number | null) {
  const cls = v === null ? 'bg-slate-100 text-slate-600' : v < 0.7 ? 'bg-orange-100 text-orange-900' : v < 0.9 ? 'bg-slate-100 text-slate-700' : 'bg-blue-100 text-blue-900';
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${cls}`}>{pc(v)}</span>;
}

function EquipmentPanel({ r }: { r: EquipmentEfficiency }) {
  const maxLoss = Math.max(1, ...r.lossByReason.map((x) => x.kg));
  const p100 = (v: number | null) => (v === null ? null : v * 100);
  // escala do ritmo: até 25% acima do maior entre real e meta, em dezenas
  const rateMax = Math.max(10, Math.ceil((Math.max(r.kgPerHour ?? 0, r.targetKgPerHour ?? 0) * 1.25) / 10) * 10);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4">
        <Gauge
          label="IEO da equipe"
          value={p100(r.teamIndex)}
          max={100}
          display={pc(r.teamIndex)}
          sub="Desempenho × Aproveitamento × Qualidade"
          strong
          size="lg"
        />
        <Gauge label="Desempenho" value={p100(r.performance)} max={100} display={pc(r.performance)} sub="Ritmo contra a meta de cada OP" />
        <Gauge label="Aproveitamento" value={p100(r.utilization)} max={100} display={pc(r.utilization)} sub="Horas apontadas ÷ horas de turno com operador" />
        <Gauge label="Qualidade" value={p100(r.quality)} max={100} display={pc(r.quality)} sub="(kg − perdas de processo, manutenção e setup) ÷ kg" />
        <Gauge
          label="Ritmo da máquina"
          value={r.kgPerHour}
          max={rateMax}
          display={`${f1(r.kgPerHour)} kg/h`}
          target={r.targetKgPerHour}
          targetLabel={`Meta das OPs: ${f1(r.targetKgPerHour)} kg/h`}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Kpi label="kg produzidos" value={`${f0(r.producedKg)} kg`} sub={`${r.records} apontamentos · ${r.orders} OPs`} />
        <Kpi label="Horas apontadas" value={`${f0(r.workedHours)} h`} sub={`de ${f0(r.scheduledHours)} h de turno da máquina`} />
        <Kpi label="Máquina sem operador" value={`${f0(r.unmannedHours)} h`} sub="Turnos sem apontamento: contam no IROG (máquina), não no operador" tone="orange" />
        <Kpi
          label="Perdas (entram na qualidade)"
          value={`${f0(r.processLossKg + r.setupLossKg)} kg`}
          sub={`Processo e manutenção: ${f0(r.processLossKg)} kg · Setup: ${f0(r.setupLossKg)} kg`}
        />
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-base font-display font-bold text-[#0f2544]">Ritmo diário da máquina — kg/h real × meta das OPs</h3>
        <p className="text-xs text-slate-500 mt-0.5 mb-3">Meta do dia = média das metas das OPs produzidas, ponderada pelo kg.</p>
        {r.daily.length === 0 ? (
          <div className="h-40 flex items-center justify-center text-sm text-slate-500 bg-slate-50 rounded-lg">Sem apontamentos no período.</div>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={r.daily.map((d) => ({ ...d, label: dm(d.date) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis width={44} tick={{ fontSize: 11, fill: '#475569' }} unit="" />
                <Tooltip formatter={(v: any, n: any) => [`${f1(Number(v))} kg/h`, n]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="kgPerHour" name="kg/h real" fill="#0f766e" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Line dataKey="targetKgPerHour" name="Meta das OPs" stroke="#c2410c" strokeWidth={2.5} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-base font-display font-bold text-[#0f2544]">Perdas por motivo</h3>
            <p className="text-xs text-slate-500">Todas entram na qualidade (processo, manutenção e setup). O setup é mostrado à parte.</p>
          </div>
          {r.lossByReason.length === 0 && <div className="text-sm text-slate-500">Sem perdas no período.</div>}
          {r.lossByReason.map((x) => (
            <div key={x.reason} className="space-y-1">
              <div className="flex justify-between gap-3 text-sm">
                <span className="font-medium text-slate-900">
                  {REASON[x.reason] ?? x.reason}
                  <span className={`ml-2 px-2 py-0.5 rounded-full text-[11px] font-semibold ${x.isSetup ? 'bg-slate-100 text-slate-700' : 'bg-orange-100 text-orange-900'}`}>
                    {x.isSetup ? 'Setup' : 'Processo / manutenção'}
                  </span>
                </span>
                <span className="tabular-nums text-slate-900 whitespace-nowrap">
                  {f0(x.kg)} kg · {x.count}
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full">
                <div className={`h-2.5 rounded-full ${x.isSetup ? 'bg-slate-400' : 'bg-orange-700'}`} style={{ width: `${(x.kg / maxLoss) * 100}%` }} />
              </div>
            </div>
          ))}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-display font-bold text-[#0f2544] mb-2">Turnos da máquina</h3>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] uppercase text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
                <tr>
                  <th className="py-2 pr-3 text-left">Data</th>
                  <th className="py-2 pr-3 text-left">Turno</th>
                  <th className="py-2 pr-3 text-right">Programado</th>
                  <th className="py-2 pr-3 text-right">Apontado</th>
                  <th className="py-2 pr-3 text-right">kg</th>
                  <th className="py-2 text-left">Operadores</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.shifts.map((s) => (
                  <tr key={`${s.date}|${s.code}`} className={s.workedHours === 0 ? 'bg-orange-50' : ''}>
                    <td className="py-1.5 pr-3 tabular-nums">{dm(s.date)}</td>
                    <td className="py-1.5 pr-3 font-semibold">{s.code}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{f1(s.scheduledHours)} h</td>
                    <td className={`py-1.5 pr-3 text-right tabular-nums font-semibold ${s.workedHours === 0 ? 'text-orange-800' : ''}`}>{f1(s.workedHours)} h</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{f0(s.kg)}</td>
                    <td className="py-1.5 text-slate-700">{s.operators.length ? s.operators.map(first).join(' + ') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500 mt-2">Turno sem apontamento = máquina sem operador: vai para a disponibilidade da máquina (IROG), não para o operador.</p>
        </section>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-base font-display font-bold text-[#0f2544]">OPs do período — do ritmo mais distante da meta ao mais próximo</h3>
        <div className="overflow-x-auto max-h-[28rem] overflow-y-auto mt-2">
          <table className="w-full text-sm">
            <thead className="text-[11px] uppercase text-slate-500 border-b border-slate-200 sticky top-0 bg-white">
              <tr>
                <th className="py-2 pr-3 text-left">OP</th>
                <th className="py-2 pr-3 text-left">Produto</th>
                <th className="py-2 pr-3 text-left">Operadores</th>
                <th className="py-2 pr-3 text-right">kg</th>
                <th className="py-2 pr-3 text-right">kg/h real</th>
                <th className="py-2 pr-3 text-right">kg/h meta</th>
                <th className="py-2 pr-3 text-right">% da meta</th>
                <th className="py-2 pr-3 text-right">Perda proc.</th>
                <th className="py-2 text-right">Perda setup</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.ordersTable.map((o) => (
                <tr key={o.orderNumber}>
                  <td className="py-1.5 pr-3 font-semibold tabular-nums">{o.orderNumber}</td>
                  <td className="py-1.5 pr-3 max-w-[260px] truncate" title={o.product}>{o.product}</td>
                  <td className="py-1.5 pr-3 text-slate-700">{o.operators.map(first).join(', ')}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{f0(o.kg)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{f1(o.kgPerHour)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{f1(o.targetKgPerHour)}</td>
                  <td className="py-1.5 pr-3 text-right">{pctBadge(o.targetPercent)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{f0(o.processLossKg)} kg</td>
                  <td className="py-1.5 text-right tabular-nums text-slate-500">{f0(o.setupLossKg)} kg</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500 mt-2">
          {r.ordersWithoutTarget.length
            ? `Sem meta válida no Iniflex (fora do desempenho, sem valor inventado): OP ${r.ordersWithoutTarget.join(', ')}. Corrigir o tempo previsto no Iniflex.`
            : 'Todas as OPs do período têm meta válida no Iniflex.'}
        </p>
      </section>
    </div>
  );
}

export function ProductionEfficiencyView({ catalog }: { catalog: CatalogData }) {
  const months = useMemo(monthOptions, []);
  const [period, setPeriod] = useState<Period>(() => (new Date(Date.now() - 3 * 3600000).getUTCDate() < 7 ? months[1] : months[0]));
  const [tab, setTab] = useState<'equip' | 'oper'>('equip');
  const [resourceId, setResourceId] = useState<string | undefined>(undefined);
  const [machines, setMachines] = useState<Array<{ id: string; name: string }>>([]);
  const [result, setResult] = useState<EquipmentEfficiency | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api.getEquipmentEfficiency({ resourceId, startDate: period.startDate, endDate: period.endDate });
      setMachines(r.machines);
      setResult(r.result);
      setLoadedAt(Date.now());
      if (!resourceId && r.result) setResourceId(r.result.resourceId);
    } catch (err: any) {
      setError(err.message || 'Erro ao calcular a eficiência da produção.');
    } finally {
      setLoading(false);
    }
  }, [resourceId, period]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <DataStatusBar startDate={period.startDate} endDate={period.endDate} loadedAt={loadedAt} onRefresh={load} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
            <GaugeIcon className="w-5 h-5 text-teal-700" /> Eficiência da Produção
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Meta de cada OP vinda do Iniflex (kg planejado ÷ tempo previsto) · turnos da própria máquina · setup à parte. Não altera o IROG da máquina.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 inline-flex items-center gap-2"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Atualizar
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-6 items-center">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Equipamento</span>
          <select
            value={resourceId ?? ''}
            onChange={(e) => setResourceId(e.target.value)}
            className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
            disabled={machines.length === 0}
          >
            {machines.length === 0 && <option value="">—</option>}
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">Outras máquinas: em breve</span>
        </label>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Período</span>
          <div role="group" aria-label="Período" className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
            {months.map((m) => (
              <button
                key={m.startDate}
                type="button"
                aria-pressed={m.startDate === period.startDate}
                onClick={() => setPeriod(m)}
                className={`min-h-[36px] px-3 rounded-md text-sm font-semibold ${m.startDate === period.startDate ? 'bg-white text-[#0f2544] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div role="tablist" aria-label="Visão" className="flex gap-2 border-b border-slate-200">
        {(
          [
            ['equip', 'Por equipamento'],
            ['oper', 'Por operador'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-[44px] px-4 -mb-px border-b-[3px] text-sm font-display font-bold ${tab === id ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {tab === 'equip' &&
        (loading && !result ? (
          <div className="h-40 flex items-center justify-center text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin mr-2" /> Calculando…
          </div>
        ) : !result ? (
          <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
            Nenhuma máquina com turnos do operador cadastrados. Os turnos da extrusora 101 entram com a migração da fase 4a.
          </div>
        ) : (
          <EquipmentPanel r={result} />
        ))}

      {tab === 'oper' && (
        <OperatorEfficiencyView
          key={`${resourceId ?? ''}|${period.startDate}|${period.endDate}`}
          catalog={catalog}
          initialMachineId={resourceId}
          initialPeriod={{ startDate: period.startDate, endDate: period.endDate }}
        />
      )}

      <section className="rounded-xl bg-teal-50 border border-teal-200 p-5 text-sm text-teal-950 space-y-1.5 leading-relaxed">
        <h3 className="font-display font-bold text-[#0f2544]">Como o cálculo é feito</h3>
        <p><strong>Desempenho</strong> = minutos-meta ÷ horas apontadas. Cada apontamento vale kg ÷ (kg planejado da OP ÷ tempo previsto da OP).</p>
        <p><strong>Aproveitamento</strong> = horas apontadas ÷ horas de turno. Turno dividido entre dois operadores é repartido pelo tempo que cada um apontou.</p>
        <p><strong>Qualidade</strong> = (kg − perdas de processo, manutenção e setup) ÷ kg. A perda vai para quem estava na máquina no horário; o setup é mostrado à parte.</p>
        <p><strong>Equipamento × operador:</strong> horas de turno sem nenhum apontamento contam contra a máquina (disponibilidade do IROG), nunca contra o operador.</p>
      </section>
    </div>
  );
}
