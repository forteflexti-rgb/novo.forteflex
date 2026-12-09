import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, Clock, Layers, PackageCheck, PauseCircle, RefreshCw, Timer, Users } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { fmtMin, fmtNum, type ResourcePanel } from '../../lib/irog/resourcePanel';
import { MachineCard } from './MachineCard';
import { FinishedGoodsChart, finishedRows } from './FinishedGoodsChart';
import type { IrogFactoryOverview } from '../../types';

/** Material acabado por etapa (RPCP147) da fábrica: dia do turno escolhido ou mês até esse dia. */
function FinishedGoodsSection({ date }: { date: string }) {
  const [period, setPeriod] = useState<'day' | 'month'>('day');
  const [ov, setOv] = useState<IrogFactoryOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const startDate = period === 'day' ? date : `${date.slice(0, 8)}01`;
  useEffect(() => {
    let alive = true;
    setFailed(false);
    api
      .getIrogOverview({ startDate, endDate: date, shiftId: '', sectorId: '', lineId: '', productId: '', operatorId: '', includeDemo: false })
      .then((o) => alive && setOv(o))
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [startDate, date]);
  const f = finishedRows(ov);
  const ddmmLocal = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  return (
    <section className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-[#0f2544]">Material acabado por etapa</h3>
          <p className="text-xs text-slate-500">Toda a fábrica · OPs apontadas na última etapa do roteiro (como o RPCP147) · peso líquido</p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 p-1 bg-slate-50" role="tablist" aria-label="Período do material acabado">
          {([['day', `Dia ${ddmmLocal(date)}`], ['month', `Mês até ${ddmmLocal(date)}`]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${period === k ? 'bg-[#0f2544] text-white' : 'text-slate-600 hover:text-slate-900'}`}>{l}</button>
          ))}
        </div>
      </div>
      {failed ? (
        <p className="mt-4 text-sm text-rose-700">Não foi possível carregar o material acabado.</p>
      ) : !f ? (
        <p className="mt-4 text-sm text-slate-500">Carregando…</p>
      ) : f.rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Nenhuma OP apontada na última etapa no período.</p>
      ) : (
        <div className="mt-3 grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)] items-center">
          <div>
            <div className="font-mono tabular-nums text-3xl font-semibold text-emerald-700">{fmtNum(f.totalKg)}</div>
            <div className="text-sm text-slate-500">kg acabados · {f.rows.reduce((acc, r) => acc + r.orders.length, 0)} OP(s)</div>
            {f.ordersWithoutRoute > 0 && <div className="mt-1 text-xs text-amber-700">{f.ordersWithoutRoute} OP(s) sem roteiro do Iniflex ficaram de fora.</div>}
          </div>
          <FinishedGoodsChart rows={f.rows} height={250} wide />
        </div>
      )}
    </section>
  );
}

/**
 * Painel do Recurso — modelo de tela inspirado no Autoflex, com as regras e os nomes do IROG ForteFlex.
 * Turno atual (ou escolhido) da máquina, OP em andamento, ritmo × meta e a conta de cada indicador.
 * ITO = Disponibilidade · IPO = Desempenho · IAP = Qualidade · OEE = IROG.
 */
type Day = { availability: number | null; performance: number | null; quality: number | null; irog: number | null; target: number | null } | null;

const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : `${fmtNum(v * 100, d)}%`);
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const ddmm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const dt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).replace(',', '') : '—';
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('');
const titleCase = (n: string) => n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** Anel de indicador. Sem meta cadastrada, a cor é a do sistema (sem verde/amarelo/vermelho inventados). */
function Ring({ value, size, stroke, color, children }: { value: number | null; size: number; stroke: number; color: string; children: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.10)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${c * v} ${c}`} style={{ transition: 'stroke-dasharray .9s ease', filter: `drop-shadow(0 0 6px ${color}88)` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

const colorFor = (v: number | null, target: number | null, base: string) => {
  if (v === null || target === null) return base;
  return v >= target ? '#34d399' : v >= target * 0.9 ? '#fbbf24' : '#fb7185';
};

export function ResourcePanelView() {
  const [machines, setMachines] = useState<Array<{ id: string; name: string }>>([]);
  const [resourceId, setResourceId] = useState<string>('');
  const [shiftKey, setShiftKey] = useState<string | null>(null);
  const [panel, setPanel] = useState<ResourcePanel | null>(null);
  const [day, setDay] = useState<Day>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api.getResourcePanel({ resourceId: resourceId || undefined, shiftKey });
      setMachines(r.machines);
      setPanel(r.panel);
      setDay(r.day);
      if (!resourceId && r.panel) setResourceId(r.panel.resourceId);
      setLoadedAt(Date.now());
    } catch (e: any) {
      setError(e.message || 'Erro ao carregar o painel.');
    } finally {
      setLoading(false);
    }
  }, [resourceId, shiftKey]);

  useEffect(() => {
    load();
  }, [load]);
  // turno atual: atualiza a cada 5 min (o agente do Iniflex sincroniza a cada 20 min)
  useEffect(() => {
    if (shiftKey) return;
    const t = setInterval(load, 5 * 60000);
    return () => clearInterval(t);
  }, [shiftKey, load]);

  const chart = useMemo(() => {
    if (!panel) return [];
    const pts: Array<{ t: number; real: number | null; meta: number | null }> = [];
    let last = panel.shift.a;
    for (const s of panel.slices) {
      if (s.a > last + 60000) pts.push({ t: last + 1, real: null, meta: null });
      pts.push({ t: s.a, real: s.kgPerHour, meta: s.targetKgPerHour }, { t: s.b, real: s.kgPerHour, meta: s.targetKgPerHour });
      last = Math.max(last, s.b);
    }
    return pts;
  }, [panel]);

  if (!panel && !loading && !error) {
    return <p className="p-6 bg-white border border-slate-200 rounded-2xl text-sm text-slate-500">Nenhuma máquina com turnos cadastrados. O painel usa os turnos da máquina (hoje, a extrusora 101).</p>;
  }

  const p = panel;
  const target = day?.target ?? null;
  const o = p?.order ?? null;
  const od = o?.detail;
  const progress = od && od.planned_weight_kg ? od.produced_kg / od.planned_weight_kg : null;
  const todayBrt = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const late = !!od?.due_date && od.due_date < todayBrt && (od.planned_weight_kg ?? 0) > od.produced_kg;
  const roleLabel = o?.role === 'running' ? 'OP em andamento' : o?.role === 'last' ? 'Última OP do turno' : 'Próxima OP na fila';

  // memória de cálculo do desempenho, agrupada por OP
  const perfByOrder = p
    ? [...p.slices.reduce((m, s) => {
        if (s.targetMinutes === null) return m;
        const k = s.orderNumber ?? '—';
        const x = m.get(k) ?? { kg: 0, min: 0, rate: s.targetKgPerHour as number };
        x.kg += s.kg;
        x.min += s.targetMinutes;
        m.set(k, x);
        return m;
      }, new Map<string, { kg: number; min: number; rate: number }>())]
    : [];

  return (
    <div className="space-y-5">
      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

      {/* ---------- cartão da máquina + faixa principal (turno e indicadores) ---------- */}
      {p && <MachineCard panel={p} layout="horizontal" />}
      <section className="relative overflow-hidden rounded-3xl bg-[#08162b] text-white p-5 md:p-7 shadow-xl">
        <div className="pointer-events-none absolute inset-0 opacity-40" style={{ backgroundImage: 'radial-gradient(circle at 85% 0%, rgba(45,212,191,.25), transparent 45%), radial-gradient(circle at 0% 100%, rgba(56,189,248,.18), transparent 40%)' }} />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="grid place-items-center w-16 h-16 rounded-2xl bg-teal-400 text-[#08162b] font-display font-extrabold text-2xl shadow-[0_0_30px_rgba(45,212,191,.45)]">
              {p?.resourceName.split(' ')[0] ?? '—'}
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-2xl md:text-3xl leading-tight truncate">{p?.resourceName.replace(/^\d+\s*-\s*/, '') ?? 'Painel do recurso'}</h2>
              {p && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  {p.shift.running ? (
                    <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/15 text-emerald-300 px-3 py-1 font-semibold">
                      <span className="relative flex w-2.5 h-2.5"><span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" /><span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-emerald-400" /></span>
                      Turno {p.shift.code} em andamento
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/10 px-3 py-1 font-semibold text-slate-200">Turno {p.shift.code} encerrado</span>
                  )}
                  <span className="text-slate-300">
                    {weekday(p.shift.date)} {ddmm(p.shift.date)} · {hhmm(p.shift.a)}–{hhmm(p.shift.b)} · {p.shift.running ? `${p.live ? `OP ${p.live.orderNumber} em produção desde ${hhmm(p.live.sinceMs)} · ` : ''}${p.shift.waitingData ? 'aguardando o 1º apontamento encerrado' : `medido até ${hhmm(p.shift.measuredUntil)} (${fmtMin(p.shift.elapsedMinutes)})`}` : `${fmtMin(p.shift.elapsedMinutes)} de turno`}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {machines.length > 1 && (
              <select value={resourceId} onChange={(e) => { setResourceId(e.target.value); setShiftKey(null); }} className="min-h-[40px] rounded-xl bg-white/10 border border-white/20 px-3 text-sm">
                {machines.map((m) => <option key={m.id} value={m.id} className="text-slate-900">{m.name}</option>)}
              </select>
            )}
            <button type="button" onClick={load} className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-3 text-sm font-medium cursor-pointer">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Atualizar
            </button>
          </div>
        </div>

        {p && (
          <div className="relative mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Turnos">
            {p.shiftOptions.map((s, i) => {
              const active = s.key === p.shift.key;
              return (
                <button key={s.key} type="button" role="tab" aria-selected={active} onClick={() => setShiftKey(i === 0 && s.running ? null : s.key)}
                  className={`shrink-0 rounded-xl px-3 py-2 text-left text-xs border cursor-pointer transition ${active ? 'bg-teal-400 text-[#08162b] border-teal-300 font-bold' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'}`}>
                  <div className="font-semibold">{s.running ? 'Agora' : `${weekday(s.date)} ${ddmm(s.date)}`} · {s.code}</div>
                  <div className="opacity-80">{hhmm(s.a)}–{hhmm(s.b)}</div>
                </button>
              );
            })}
          </div>
        )}

        {p && (
          <div className="relative mt-6 grid gap-6 2xl:grid-cols-[auto_minmax(0,1fr)] items-center">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-5">
              <Ring value={p.irog} size={196} stroke={16} color={colorFor(p.irog, target, '#2dd4bf')}>
                <div className="text-[11px] uppercase tracking-wide text-teal-200 font-semibold">IROG do turno</div>
                <div className="font-mono font-semibold text-5xl leading-none mt-1">{p.irog === null ? '—' : fmtNum(p.irog * 100, 1)}<span className="text-2xl">{p.irog === null ? '' : '%'}</span></div>
                <div className="text-[11px] text-slate-300 mt-1">{p.shift.running && !p.shift.waitingData ? `até ${hhmm(p.shift.measuredUntil)}` : 'OEE no Autoflex'}</div>
              </Ring>
              <div className="grid grid-cols-2 gap-2 text-sm flex-1 min-w-0">
                {[
                  [`IROG do dia ${ddmm(p.shift.date)}`, day ? pct(day.irog) : 'dia em aberto'],
                  ['Meta da máquina', target === null ? 'sem meta' : pct(target)],
                  ['Produzido no turno', `${fmtNum(p.shiftKg, 0)} kg`],
                  ['Ritmo do turno', p.workedMinutes > 0 ? `${fmtNum(p.shiftKg / (p.workedMinutes / 60))} kg/h` : '—'],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-white/5 border border-white/10 px-3 py-2 min-w-0"><div className="text-slate-300 text-xs truncate">{l}</div><div className="font-mono text-xl font-semibold truncate">{v}</div></div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: 'Disponibilidade', alias: 'ITO', v: p.availability, d: day?.availability, how: `${fmtMin(p.workedMinutes)} apontados de ${fmtMin(p.shift.availableMinutes)}`, color: '#38bdf8' },
                { label: 'Desempenho', alias: 'IPO', v: p.performance, d: day?.performance, how: `${fmtMin(p.targetMinutes)} de meta em ${fmtMin(p.workedWithTargetMinutes)}`, color: '#a78bfa' },
                { label: 'Qualidade', alias: 'IAP', v: p.quality, d: day?.quality, how: `${fmtNum(p.dayLossKg)} kg de perda em ${fmtNum(p.dayKg, 0)} kg`, color: '#f472b6' },
              ].map((k) => (
                <div key={k.label} className="rounded-2xl bg-white/[.06] border border-white/10 p-4 flex items-center gap-4">
                  <Ring value={k.v} size={92} stroke={9} color={k.color}>
                    <div className="font-mono font-semibold text-lg">{k.v === null ? '—' : fmtNum(k.v * 100, 1)}</div>
                    <div className="text-[10px] text-slate-300">%</div>
                  </Ring>
                  <div className="min-w-0">
                    <div className="font-semibold">{k.label} <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">{k.alias}</span></div>
                    <div className="text-xs text-slate-300 mt-1">{k.how}</div>
                    <div className="text-xs text-slate-400 mt-1">Dia: <span className="font-mono text-slate-200">{pct(k.d ?? null)}</span></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="relative mt-4 text-xs text-slate-400">
          Dados do Iniflex: só entram apontamentos encerrados. {p?.lastRecordEndMs ? `Último apontamento encerrado: ${dt(new Date(p.lastRecordEndMs).toISOString())}.` : ''} {loadedAt ? `Atualizado às ${hhmm(loadedAt)}.` : ''}
          {target === null ? ' Sem meta cadastrada para a máquina: as cores não indicam bom ou ruim.' : ''}
        </p>
      </section>

      {p && p.warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-1.5">
          {p.warnings.map((w) => (
            <p key={w} className="flex gap-2 text-sm text-amber-900"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />{w}</p>
          ))}
        </div>
      )}

      {p && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {/* ---------- OP ---------- */}
          <section className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
            {od ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${o?.role === 'running' ? 'bg-teal-100 text-teal-800' : o?.role === 'next' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700'}`}>{roleLabel}</span>
                    <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
                      <span className="font-mono font-semibold text-3xl text-[#0f2544]">OP {od.order_number}</span>
                      {od.due_date && (late ? <span className="rounded-full bg-rose-100 text-rose-700 px-2.5 py-0.5 text-sm font-bold">prazo {ddmm(od.due_date)} · atrasada</span> : <span className="text-sm text-slate-500">prazo {ddmm(od.due_date)}</span>)}
                    </div>
                    <div className="mt-1 font-display font-bold text-lg text-[#0f2544] leading-snug">{od.product_name ?? 'Produto não identificado'}</div>
                  </div>
                  {progress !== null && (
                    <div className="text-right">
                      <div className="font-mono font-semibold text-4xl text-teal-700">{fmtNum(progress * 100, 0)}%</div>
                      <div className="text-xs text-slate-500">da OP produzida</div>
                    </div>
                  )}
                </div>
                {progress !== null && (
                  <div className="mt-4">
                    <div className="h-3 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-teal-500 to-sky-500" style={{ width: `${Math.min(100, progress * 100)}%`, transition: 'width .9s ease' }} /></div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
                      <div><div className="text-xs text-slate-500">Programado</div><div className="font-mono font-semibold">{fmtNum(od.planned_weight_kg ?? 0, 1)} kg</div>{od.planned_quantity ? <div className="text-xs text-slate-500">{fmtNum(od.planned_quantity, 0)} m</div> : null}</div>
                      <div><div className="text-xs text-slate-500">Produzido</div><div className="font-mono font-semibold">{fmtNum(od.produced_kg, 1)} kg</div>{od.produced_quantity ? <div className="text-xs text-slate-500">{fmtNum(od.produced_quantity, 0)} {od.unit === 'mt' ? 'm' : od.unit ?? ''}</div> : null}</div>
                      <div><div className="text-xs text-slate-500">Restante</div><div className="font-mono font-semibold">{fmtNum(Math.max(0, (od.planned_weight_kg ?? 0) - od.produced_kg), 1)} kg</div><div className="text-xs text-slate-500">perda da OP {od.produced_kg > 0 ? pct(od.loss_kg / od.produced_kg) : '—'}</div></div>
                    </div>
                  </div>
                )}
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
                    <div className="text-xs font-semibold text-slate-500">Ritmo da OP</div>
                    <div className="mt-2 flex items-end justify-between gap-3">
                      <div><div className="font-mono font-semibold text-2xl text-[#0f2544]">{o?.targetKgPerHour ? fmtNum(o.targetKgPerHour) : '—'}</div><div className="text-xs text-slate-500">meta kg/h (Iniflex)</div></div>
                      <div className="text-right"><div className="font-mono font-semibold text-2xl text-teal-700">{o?.realKgPerHour ? fmtNum(o.realKgPerHour) : '—'}</div><div className="text-xs text-slate-500">real kg/h</div></div>
                    </div>
                    {o?.targetKgPerHour && o.realKgPerHour ? (
                      <div className="mt-3 h-2 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-teal-500" style={{ width: `${Math.min(100, (o.realKgPerHour / o.targetKgPerHour) * 100)}%` }} /></div>
                    ) : null}
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-sm">
                    <div className="text-xs font-semibold text-slate-500 mb-1">Tempo da OP</div>
                    <table className="w-full">
                      <thead><tr className="text-xs text-slate-500"><th className="text-left font-medium" /><th className="text-left font-medium">Previsto</th><th className="text-left font-medium">Real</th></tr></thead>
                      <tbody className="font-mono text-[13px]">
                        {/* real = apontamentos da OP nesta máquina (o início/fim da OP no Iniflex não é a hora da máquina) */}
                        <tr><td className="font-sans text-slate-600 pr-2">Início</td><td>{dt(od.scheduled_start)}</td><td>{dt(od.first_record_at ?? null)}</td></tr>
                        <tr>
                          <td className="font-sans text-slate-600 pr-2">{od.status === 'E' ? 'Término' : 'Último apont.'}</td>
                          <td>{dt(od.scheduled_end)}</td>
                          <td>{od.last_record_at ? dt(od.last_record_at) : p.live?.orderNumber === od.order_number ? 'rodando' : '—'}</td>
                        </tr>
                        <tr><td className="font-sans text-slate-600 pr-2">Duração</td><td>{od.planned_minutes ? fmtMin(od.planned_minutes) : '—'}</td><td>{od.recorded_minutes ? `${fmtMin(od.recorded_minutes)} apontadas` : '—'}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">Sem OP apontada neste turno.</p>
            )}
          </section>

          {/* ---------- contadores e operadores ---------- */}
          <section className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              {[
                { icon: PackageCheck, label: 'Produzido no turno', value: `${fmtNum(p.shiftKg, 1)} kg`, sub: `${fmtNum(p.slices.reduce((s, x) => s + (x.unit === 'mt' ? x.quantity : 0), 0), 0)} m` },
                { icon: Layers, label: 'Apontamentos', value: String(p.slices.length), sub: `${new Set(p.slices.map((s) => s.orderNumber)).size} OP(s)` },
                { icon: PauseCircle, label: 'Paradas lançadas', value: String(p.downtimeCount), sub: p.downtimeMinutes > 0 ? fmtMin(p.downtimeMinutes) : 'nenhuma no Iniflex' },
                { icon: Timer, label: 'Sem apontamento', value: fmtMin(p.unrecordedMinutes), sub: 'nem parada lançada' },
              ].map((c) => (
                <div key={c.label} className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
                  <c.icon className="w-5 h-5 text-teal-600" />
                  <div className="mt-2 font-mono font-semibold text-2xl text-[#0f2544]">{c.value}</div>
                  <div className="text-sm font-semibold text-slate-700">{c.label}</div>
                  <div className="text-xs text-slate-500">{c.sub}</div>
                </div>
              ))}
            </div>
            <div className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
              <h3 className="flex items-center gap-2 font-display font-bold text-[#0f2544]"><Users className="w-4 h-4 text-teal-600" /> Operadores no turno</h3>
              {p.operators.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Nenhum apontamento encerrado ainda.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {p.operators.map((op) => (
                    <li key={op.name} className="flex items-center gap-3">
                      <span className="grid place-items-center w-10 h-10 rounded-full bg-[#0f2544] text-white text-sm font-bold">{initials(op.name)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-800 truncate">{titleCase(op.name)}</div>
                        <div className="text-xs text-slate-500">{hhmm(op.from)}–{hhmm(op.to)} · {fmtMin(op.minutes)} · {fmtNum(op.kg)} kg</div>
                      </div>
                      <div className="text-right font-mono text-sm font-semibold text-teal-700">{op.kgPerHour ? `${fmtNum(op.kgPerHour)} kg/h` : '—'}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ---------- ritmo ao longo do turno ---------- */}
      {p && (
        <section className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-display font-bold text-[#0f2544]"><Clock className="w-4 h-4 text-teal-600" /> Ritmo ao longo do turno: real × meta da OP (kg/h)</h3>
          {chart.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">Sem apontamento encerrado no turno.</p>
          ) : (
            <div className="h-64 mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chart} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="t" type="number" domain={[p.shift.a, p.shift.running ? Date.now() : p.shift.b]} tickFormatter={(v) => hhmm(v)} tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={44} />
                  <Tooltip labelFormatter={(v) => hhmm(Number(v))} formatter={(v: any, n: any) => [v === null ? '—' : `${fmtNum(Number(v))} kg/h`, n]} />
                  {p.shift.running && <ReferenceLine x={Date.now()} stroke="#0d9488" strokeDasharray="4 4" label={{ value: 'agora', fontSize: 11, fill: '#0d9488' }} />}
                  <Line dataKey="meta" name="Meta da OP" stroke="#f97316" strokeDasharray="6 4" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line dataKey="real" name="Real" stroke="#0d9488" strokeWidth={3} dot={false} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}

      {/* ---------- como foi calculado ---------- */}
      {p && (
        <section className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-display font-bold text-[#0f2544]"><Calculator className="w-4 h-4 text-teal-600" /> Como cada número do turno foi calculado</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200"><th className="py-2 pr-3 font-semibold">Indicador</th><th className="py-2 pr-3 font-semibold">Regra</th><th className="py-2 font-semibold">Conta com os dados deste turno</th></tr></thead>
              <tbody className="align-top">
                <tr className="border-b border-slate-100"><th scope="row" className="py-3 pr-3 text-left">Disponibilidade (ITO)</th><td className="py-3 pr-3 text-slate-600">tempo apontado ÷ tempo {p.shift.running ? 'decorrido ' : ''}do turno{p.shift.availableMinutes < p.shift.elapsedMinutes - 0.5 ? ' sem o intervalo do calendário' : ' (a máquina roda sem parar)'}</td><td className="py-3 font-mono text-[13px]">{fmtMin(p.workedMinutes)} ÷ {fmtMin(p.shift.availableMinutes)} = <strong>{pct(p.availability)}</strong></td></tr>
                <tr className="border-b border-slate-100"><th scope="row" className="py-3 pr-3 text-left">Desempenho (IPO)</th><td className="py-3 pr-3 text-slate-600">minutos-meta ÷ tempo apontado. Cada kg vale kg ÷ meta da OP (kg planejado ÷ tempo previsto no Iniflex)</td><td className="py-3 font-mono text-[13px]">{perfByOrder.map(([n, x]) => `OP ${n}: ${fmtNum(x.kg)} kg ÷ ${fmtNum(x.rate)} kg/h = ${fmtNum(x.min)} min`).join(' · ') || 'sem OP com meta'}{perfByOrder.length > 0 && <> → {fmtNum(p.targetMinutes)} ÷ {fmtNum(p.workedWithTargetMinutes)} = <strong>{pct(p.performance)}</strong></>}</td></tr>
                <tr className="border-b border-slate-100"><th scope="row" className="py-3 pr-3 text-left">Qualidade (IAP)</th><td className="py-3 pr-3 text-slate-600">(kg − perdas) ÷ kg do dia. As perdas do Iniflex vêm por dia, sem horário</td><td className="py-3 font-mono text-[13px]">({fmtNum(p.dayKg)} − {fmtNum(p.dayLossKg)}) ÷ {fmtNum(p.dayKg)} = <strong>{pct(p.quality)}</strong>{p.daySetupLossKg > 0 ? ` (setup ${fmtNum(p.daySetupLossKg)} kg)` : ''}</td></tr>
                <tr><th scope="row" className="py-3 pr-3 text-left">IROG (OEE)</th><td className="py-3 pr-3 text-slate-600">Disponibilidade × Desempenho × Qualidade</td><td className="py-3 font-mono text-[13px]">{pct(p.availability)} × {pct(p.performance)} × {pct(p.quality)} = <strong>{pct(p.irog)}</strong></td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">Apontamento que passa de um turno para o outro entra em cada turno pela parte do tempo que caiu nele, com o kg proporcional. O IROG do dia segue a metodologia completa (dia de 00h a 24h).</p>
        </section>
      )}

      {/* ---------- apontamentos ---------- */}
      {p && p.slices.length > 0 && (
        <section className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
          <h3 className="font-display font-bold text-[#0f2544]">Apontamentos do turno</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200"><th className="py-2 pr-3">Horário no turno</th><th className="py-2 pr-3">OP</th><th className="py-2 pr-3">Produto</th><th className="py-2 pr-3">Operador</th><th className="py-2 pr-3 text-right">kg</th><th className="py-2 pr-3 text-right">kg/h</th><th className="py-2 text-right">Meta</th></tr></thead>
              <tbody>
                {p.slices.map((s) => (
                  <tr key={`${s.a}-${s.orderNumber}-${s.operator}`} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">{hhmm(s.a)}–{hhmm(s.b)}</td>
                    <td className="py-2 pr-3 font-mono">{s.orderNumber ?? '—'}</td>
                    <td className="py-2 pr-3 max-w-[280px] truncate" title={s.product}>{s.product}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{titleCase(s.operator)}</td>
                    <td className="py-2 pr-3 text-right font-mono">{fmtNum(s.kg)}</td>
                    <td className="py-2 pr-3 text-right font-mono">{s.kgPerHour ? fmtNum(s.kgPerHour) : '—'}</td>
                    <td className="py-2 text-right font-mono">{s.targetKgPerHour ? fmtNum(s.targetKgPerHour) : 'sem meta'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* material acabado da fábrica (também na Visão Geral) */}
      {p && <FinishedGoodsSection date={p.shift.date} />}
    </div>
  );
}
