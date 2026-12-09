import React from 'react';
import { fmtMin, fmtNum, type ResourcePanel } from '../../lib/irog/resourcePanel';

/**
 * Cartão da máquina (formato do monitor de produção usado no mesmo equipamento em outra fábrica):
 * máquina + IROG do turno, situação, OP, produto, cliente, velocímetro do ritmo contra a meta da OP,
 * média e último apontamento, programado × produzido, operador, etapa e o andamento da OP.
 *
 * "Ativo há hh:mm:ss": quando o operador inicia o apontamento no começo, a OP aparece no Iniflex com início e
 * sem fim (o agente traz a cada execução) e o relógio corre a partir daí. Quando ele só lança no fim, não há
 * dado ao vivo e o cartão mostra o ÚLTIMO apontamento encerrado e há quanto tempo ele terminou.
 * As faixas de cor do velocímetro são relativas à meta da OP (dado real do Iniflex), em 25/50/75/100%.
 */
const W = 260;
const CX = W / 2;
const CY = 128;
const R = 100;
const pt = (frac: number, r = R): [number, number] => {
  const a = Math.PI * (1 - Math.max(0, Math.min(1, frac)));
  return [CX + r * Math.cos(a), CY - r * Math.sin(a)];
};
const arc = (from: number, to: number) => {
  const [x1, y1] = pt(from);
  const [x2, y2] = pt(to);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};

function Speedometer({ value, target }: { value: number | null; target: number | null }) {
  const has = value !== null && target !== null && target > 0;
  const frac = has ? (value as number) / (target as number) : 0;
  const [nx, ny] = pt(frac, R - 26);
  return (
    <svg viewBox={`0 -4 ${W} 160`} className="w-full max-w-[260px] mx-auto" role="img" aria-label={has ? `Média ${fmtNum(value as number)} kg/h contra meta de ${fmtNum(target as number)} kg/h` : 'Sem ritmo apontado'}>
      <path d={arc(0, 1)} stroke="#e2e8f0" strokeWidth={18} fill="none" />
      {target ? (
        <>
          <path d={arc(0, 0.5)} stroke="#f43f5e" strokeWidth={18} fill="none" />
          <path d={arc(0.5, 0.75)} stroke="#f59e0b" strokeWidth={18} fill="none" />
          <path d={arc(0.75, 1)} stroke="#10b981" strokeWidth={18} fill="none" />
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            // pontas embaixo do arco; marcas intermediárias por fora dele
            const [x, y] = f === 0 || f === 1 ? pt(f, R) : pt(f, R + 22);
            return (
              <text key={f} x={x} y={f === 0 || f === 1 ? y + 22 : y + 4} textAnchor="middle" fontSize="11" fill="#475569" fontFamily="IBM Plex Mono, monospace">
                {fmtNum((target as number) * f, f === 0 ? 0 : 1)}
              </text>
            );
          })}
        </>
      ) : null}
      {has && (
        <>
          <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="#0f2544" strokeWidth={5} strokeLinecap="round" style={{ transition: 'all .9s ease' }} />
          <circle cx={CX} cy={CY} r={9} fill="#0f2544" />
        </>
      )}
      {frac > 1 && <text x={W - 4} y={CY + 18} textAnchor="end" fontSize="11" fill="#047857" fontWeight={700}>acima da meta</text>}
    </svg>
  );
}

const titleCase = (n: string) => n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

const clock = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':');
};

export function MachineCard({ panel }: { panel: ResourcePanel }) {
  const o = panel.order;
  const d = o?.detail;
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), panel.live ? 1000 : 30000);
    return () => window.clearInterval(t);
  }, [panel.live]);
  const live = panel.live;
  const since = panel.lastRecordEndMs ? (now - panel.lastRecordEndMs) / 60000 : null;
  const fresh = !!live || (panel.shift.running && since !== null && since <= 60);
  const progress = d && d.planned_quantity ? d.produced_quantity / d.planned_quantity : d && d.planned_weight_kg ? d.produced_kg / d.planned_weight_kg : null;
  const qUnit = d?.unit === 'mt' || !d?.unit ? 'm' : d.unit;
  const code = panel.resourceName.split(' ')[0];

  return (
    <section className="rounded-3xl overflow-hidden border border-slate-200 bg-white shadow-xl flex flex-col">
      <div className="flex items-stretch">
        <div className="flex-1 bg-teal-600 text-white px-4 py-3 font-display font-extrabold text-lg truncate">{panel.resourceName.replace(/^(\d+)\s*-\s*/, '$1 · ')}</div>
        <div className="bg-[#0f2544] text-white px-3 py-1.5 text-center leading-tight">
          <div className="text-[10px] uppercase tracking-wide text-teal-200">IROG turno</div>
          <div className="font-mono font-semibold text-lg">{panel.irog === null ? '—' : `${fmtNum(panel.irog * 100, 1)}%`}</div>
        </div>
      </div>
      <div className={`px-4 py-2 text-sm font-bold flex items-center gap-2 ${fresh ? 'bg-emerald-500 text-white' : panel.shift.running ? 'bg-amber-400 text-amber-950' : 'bg-slate-200 text-slate-700'}`}>
        {fresh && <span className="relative flex w-2.5 h-2.5"><span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-75 animate-ping" /><span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-white" /></span>}
        {live
          ? <span>Ativo <span className="font-mono tabular-nums">{clock(now - live.sinceMs)}</span> · OP {live.orderNumber} aberta no Iniflex</span>
          : panel.shift.running
          ? since === null
            ? 'Sem apontamento encerrado'
            : `${fresh ? 'Produzindo' : 'Sem apontamento'} · último há ${fmtMin(since)}`
          : `Turno ${panel.shift.code} encerrado`}
      </div>

      {d ? (
        <div className="px-4 pt-3 text-center">
          <div className="font-mono font-semibold text-2xl text-[#0f2544]">{d.order_number}</div>
          <div className="text-sm font-semibold text-slate-700 leading-snug line-clamp-2" title={d.product_name ?? ''}>{d.product_name ?? 'Produto não identificado'}</div>
          <div className="text-sm text-slate-500 truncate" title={d.customer_name ?? ''}>
            {d.customer_name ? `${d.customer_code ?? ''} · ${titleCase(d.customer_name)}` : 'Cliente não informado'}
          </div>
          {o?.role === 'next' && <div className="mt-1 inline-block rounded-full bg-sky-100 text-sky-800 px-2.5 py-0.5 text-xs font-bold">próxima da fila</div>}
        </div>
      ) : (
        <p className="px-4 pt-4 text-sm text-slate-500 text-center">Sem OP no turno.</p>
      )}

      <div className="px-3 pt-1">
        <Speedometer value={o?.realKgPerHour ?? null} target={o?.targetKgPerHour ?? null} />
        <div className="text-center text-[11px] text-slate-500 -mt-1">kg/h · meta da OP {o?.targetKgPerHour ? fmtNum(o.targetKgPerHour) : '—'}</div>
      </div>

      <div className="mt-3 grid grid-cols-2 border-t border-slate-200 text-center">
        {[
          ['Média da OP', o?.realKgPerHour ? `${fmtNum(o.realKgPerHour)} kg/h` : '—'],
          ['Último apontamento', o?.lastKgPerHour ? `${fmtNum(o.lastKgPerHour)} kg/h` : '—'],
          ['Programado', d?.planned_quantity ? `${fmtNum(d.planned_quantity, 0)} ${qUnit}` : d?.planned_weight_kg ? `${fmtNum(d.planned_weight_kg, 0)} kg` : '—'],
          ['Produzido', d ? (d.planned_quantity ? `${fmtNum(d.produced_quantity, 0)} ${qUnit}` : `${fmtNum(d.produced_kg, 0)} kg`) : '—'],
          // apontamento aberto não traz o operador: não mostrar o do turno anterior como se fosse o atual
          ['Operador', o?.lastOperator ? titleCase(o.lastOperator) : !live && panel.operators.at(-1)?.name ? titleCase(panel.operators.at(-1)!.name) : '—'],
          ['Etapa', d?.step_label ? titleCase(d.step_label) : '—'],
        ].map(([label, value], i) => (
          <div key={label} className={`px-2 py-2.5 border-b border-slate-200 ${i % 2 === 0 ? 'border-r' : ''}`}>
            <div className="text-xs font-semibold text-teal-700">{label}</div>
            <div className="font-semibold text-[#0f2544] truncate" title={value}>{value}</div>
          </div>
        ))}
      </div>

      <div className="p-3 mt-auto">
        <div className="relative h-7 rounded-full bg-slate-100 overflow-hidden">
          <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#0f2544] to-teal-600" style={{ width: `${Math.min(100, (progress ?? 0) * 100)}%`, transition: 'width .9s ease' }} />
          <div className="absolute inset-0 flex items-center justify-end pr-3 font-mono font-semibold text-sm text-[#0f2544] mix-blend-normal">
            <span className="rounded bg-white/85 px-1.5">{progress === null ? '—' : `${fmtNum(progress * 100, 1)}%`}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
