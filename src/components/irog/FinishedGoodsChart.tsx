import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import type { IrogFactoryOverview } from '../../types';

/**
 * Material acabado por etapa (RPCP147: OPs apontadas na última etapa do roteiro), em colunas: uma por recurso,
 * kg em cima; embaixo a etapa, o código e a quantidade na unidade do apontamento (m, milheiros).
 * Usado na Visão Geral (cartão) e no Painel do Recurso (faixa de baixo).
 */
export const UNIT_LABEL: Record<string, string> = { mt: 'm', m: 'm', mil: 'milheiros', kg: 'kg', un: 'un', pc: 'pç' };
export const fmtVolumes = (v?: Array<{ unit: string; quantity: number }>) =>
  (v ?? [])
    .filter((x) => x.quantity > 0)
    .map((x) => `${x.quantity.toLocaleString('pt-BR', { maximumFractionDigits: x.unit === 'kg' ? 1 : 0 })} ${UNIT_LABEL[x.unit] ?? x.unit}`)
    .join(' + ');
const fmtKg = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export type FinishedRow = NonNullable<IrogFactoryOverview['finishedGoods']>['byResource'][number] & { label: string; volume: string };

/** Linhas do gráfico: rótulo = etapa da máquina; com 2+ máquinas na etapa, + a última palavra do nome (Lateral/Fundo). */
export function finishedRows(overview: IrogFactoryOverview | null): { rows: FinishedRow[]; totalKg: number; ordersWithoutRoute: number } | null {
  const fg = overview?.finishedGoods;
  if (!fg) return null;
  const sectorOf = new Map((overview?.machines ?? []).map((m) => [m.id, m.sectorName ?? '']));
  const count = new Map<string, number>();
  for (const r of fg.byResource) count.set(sectorOf.get(r.resourceId) ?? '', (count.get(sectorOf.get(r.resourceId) ?? '') ?? 0) + 1);
  const cap = (w: string) => w.toLowerCase().replace(/^\S/, (c) => c.toUpperCase());
  return {
    totalKg: fg.totalKg,
    ordersWithoutRoute: fg.ordersWithoutRoute,
    rows: fg.byResource.map((r) => {
      const sec = sectorOf.get(r.resourceId) || r.name;
      return { ...r, label: (count.get(sec) ?? 0) > 1 ? `${sec} ${cap(r.name.split(/\s+/).pop() ?? '')}` : sec, volume: fmtVolumes(r.volumes.filter((v) => v.unit !== 'kg')) };
    }),
  };
}

export function FinishedGoodsChart({ rows, height = 224, wide = false, onBarClick }: { rows: FinishedRow[]; height?: number; wide?: boolean; onBarClick?: () => void }) {
  const data = rows.map((r) => ({ ...r, short: wide ? r.label : r.label.replace('Corte e Solda', 'C&S').replace('Rebobinadeira', 'Rebobin.') }));
  return (
    <div style={{ height }} role="img" aria-label={`Material acabado por etapa: ${rows.map((r) => `${r.label} ${fmtKg(r.kg)} kg`).join('; ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 22, right: 4, left: 4, bottom: 4 }} barCategoryGap={wide ? '35%' : '22%'}>
          <CartesianGrid vertical={false} stroke="#e2e8f0" />
          <XAxis
            dataKey="short"
            interval={0}
            tickLine={false}
            axisLine={{ stroke: '#cbd5e1' }}
            height={46}
            tick={({ x, y, payload, index }: any) => {
              const r = rows[index];
              return (
                <g transform={`translate(${x},${y})`}>
                  <text y={12} textAnchor="middle" fontSize={wide ? 12 : 10.5} fill="#334155" fontWeight={600}>{payload.value}</text>
                  <text y={25} textAnchor="middle" fontSize={9.5} fill="#64748b">{r?.code}</text>
                  {r?.volume && <text y={38} textAnchor="middle" fontSize={9.5} fill="#64748b" fontFamily="IBM Plex Mono, monospace">{wide ? r.volume : r.volume.replace('milheiros', 'mil')}</text>}
                </g>
              );
            }}
          />
          <YAxis hide domain={[0, 'dataMax']} />
          <Tooltip
            cursor={{ fill: '#f1f5f9' }}
            formatter={(v: any) => [`${fmtKg(Number(v))} kg`, 'Acabado']}
            labelFormatter={(_l: any, p: any) => {
              const r = p?.[0]?.payload;
              return r ? `${r.label} · ${r.code}${r.volume ? ` · ${r.volume}` : ''} · ${r.orders.length} OP(s)` : '';
            }}
          />
          <Bar dataKey="kg" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={wide ? 90 : undefined} isAnimationActive={false} onClick={onBarClick} style={{ cursor: onBarClick ? 'pointer' : 'default' }}>
            <LabelList dataKey="kg" position="top" formatter={(v: any) => fmtKg(Number(v))} style={{ fontSize: 11, fontFamily: 'IBM Plex Mono, monospace', fill: '#0f172a', fontWeight: 600 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
