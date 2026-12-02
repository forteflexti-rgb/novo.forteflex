import React from 'react';

/**
 * Gauge (velocímetro) em SVG: semicírculo de 0 a `max`, preenchido até o valor, com ponteiro.
 * `target` desenha a marca da meta (laranja). Sem meta cadastrada não há faixas de cor
 * (regra do projeto: nunca inventar metas). Valor null = "—" (dado pendente, nunca zero).
 */
interface GaugeProps {
  label: string;
  value: number | null;
  max: number;
  /** Texto do valor no centro (ex.: "69,8%", "68,4 kg/h"). */
  display: string;
  sub?: string;
  target?: number | null;
  targetLabel?: string;
  /** Destaque (gauge principal) usa a cor escura do sistema. */
  strong?: boolean;
  size?: 'md' | 'lg';
}

const W = 220;
const H = 128;
const CX = W / 2;
const CY = 112;
const R = 92;
const STROKE = 18;

const point = (deg: number, r = R): [number, number] => {
  const rad = (deg * Math.PI) / 180;
  return [CX + r * Math.cos(rad), CY - r * Math.sin(rad)];
};
// arco de 180° (esquerda) até `deg` passando por cima
const arc = (toDeg: number) => {
  const [x1, y1] = point(180);
  const [x2, y2] = point(toDeg);
  return `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`;
};
const angleOf = (v: number, max: number) => 180 - Math.max(0, Math.min(1, v / max)) * 180;

export function Gauge({ label, value, max, display, sub, target, targetLabel, strong, size = 'md' }: GaugeProps) {
  const has = value !== null && Number.isFinite(value);
  const deg = has ? angleOf(value as number, max) : 180;
  const color = strong ? '#0f766e' : '#14b8a6';
  const [nx, ny] = point(deg, R - STROKE / 2 - 10);
  const tDeg = target !== null && target !== undefined ? angleOf(target, max) : null;
  const t1 = tDeg !== null ? point(tDeg, R - STROKE / 2 - 4) : null;
  const t2 = tDeg !== null ? point(tDeg, R + STROKE / 2 + 4) : null;
  const aria = `${label}: ${has ? display : 'sem dado'}${target !== null && target !== undefined && targetLabel ? ` · ${targetLabel}` : ''}`;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col items-center">
      <div className="self-stretch text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className={size === 'lg' ? 'w-full max-w-[260px]' : 'w-full max-w-[220px]'} role="img" aria-label={aria}>
        {/* trilho */}
        <path d={arc(0.0001)} fill="none" stroke="#e2e8f0" strokeWidth={STROKE} strokeLinecap="butt" />
        {/* valor */}
        {has && deg < 179.9 && <path d={arc(deg)} fill="none" stroke={color} strokeWidth={STROKE} strokeLinecap="butt" />}
        {/* meta */}
        {t1 && t2 && <line x1={t1[0]} y1={t1[1]} x2={t2[0]} y2={t2[1]} stroke="#c2410c" strokeWidth={3.5} strokeLinecap="round" />}
        {/* ponteiro */}
        {has && (
          <>
            <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="#0f2544" strokeWidth={3} strokeLinecap="round" />
            <circle cx={CX} cy={CY} r={6} fill="#0f2544" />
          </>
        )}
        {/* escala */}
        <text x={point(180)[0]} y={CY + 14} textAnchor="middle" fontSize="10" fill="#64748b">0</text>
        <text x={point(0)[0]} y={CY + 14} textAnchor="middle" fontSize="10" fill="#64748b">
          {Math.round(max)}
        </text>
      </svg>
      <div className={`-mt-3 font-display font-bold tabular-nums ${strong ? 'text-teal-700' : 'text-[#0f2544]'} ${size === 'lg' ? 'text-3xl' : 'text-2xl'}`}>{has ? display : '—'}</div>
      {target !== null && target !== undefined && targetLabel && (
        <div className="text-xs font-semibold text-orange-800 mt-0.5 flex items-center gap-1">
          <span className="inline-block w-3 h-[3px] bg-orange-700 rounded" aria-hidden="true" /> {targetLabel}
        </div>
      )}
      {sub && <div className="text-xs text-slate-500 mt-1 text-center leading-snug">{sub}</div>}
    </div>
  );
}
