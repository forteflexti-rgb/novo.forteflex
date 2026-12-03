import React from 'react';
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from 'recharts';
import { topWithOthers, type ParetoResult } from '../../lib/analytics/pareto';

const fmt = (v: number, d = 1) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);

/** Barras (valor) + linha do acumulado (%), com a classe A em destaque e a tabela logo abaixo. */
export function ParetoChart({ title, result, unit, top = 10, emptyText = 'Dados insuficientes para o Pareto no período.' }: { title: string; result: ParetoResult; unit: string; top?: number; emptyText?: string }) {
  const rows = topWithOthers(result, top);
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4">
      <h3 className="text-sm font-semibold text-[#0f2544] mb-1">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center">{emptyText}</p>
      ) : (
        <>
          <p className="text-[11px] text-slate-500 mb-2">
            Total {fmt(result.total)} {unit} em {result.totalCount} registros · barras escuras = classe A (somam até 80%)
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows.map((r) => ({ ...r, name: r.label }))} margin={{ top: 8, right: 8, bottom: 40, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-25} textAnchor="end" height={60} />
                <YAxis yAxisId="v" tick={{ fontSize: 10 }} />
                <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
                <Tooltip
                  formatter={(v: any, n: any) => (n === 'cumulativePct' ? [`${fmt(Number(v))}%`, 'Acumulado'] : [`${fmt(Number(v))} ${unit}`, 'Valor'])}
                />
                <ReferenceLine yAxisId="p" y={80} stroke="#f97316" strokeDasharray="4 4" />
                <Bar yAxisId="v" dataKey="value" radius={[3, 3, 0, 0]}>
                  {rows.map((r) => (
                    <Cell key={r.key} fill={r.unidentified ? '#cbd5e1' : r.classA ? '#0f2544' : '#5eaaa8'} />
                  ))}
                </Bar>
                <Line yAxisId="p" type="monotone" dataKey="cumulativePct" stroke="#f97316" strokeWidth={2} dot={{ r: 2 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <table className="w-full text-xs mt-2">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-1 pr-2">Causa</th>
                <th className="py-1 pr-2 text-right">{unit}</th>
                <th className="py-1 pr-2 text-right">Registros</th>
                <th className="py-1 pr-2 text-right">%</th>
                <th className="py-1 text-right">Acum.</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={`border-b border-slate-100 ${r.classA ? 'font-medium' : ''}`}>
                  <td className="py-1 pr-2">
                    {r.label}
                    {r.unidentified && <span className="ml-1 text-amber-700">(sem identificação)</span>}
                  </td>
                  <td className="py-1 pr-2 text-right font-mono">{fmt(r.value)}</td>
                  <td className="py-1 pr-2 text-right font-mono">{r.count}</td>
                  <td className="py-1 pr-2 text-right font-mono">{fmt(r.sharePct)}%</td>
                  <td className="py-1 text-right font-mono">{fmt(r.cumulativePct)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
