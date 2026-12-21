/**
 * Cálculos da visão da Diretoria (puros, sem acesso a banco).
 *
 * - previousPeriod: período anterior de mesmo tamanho (01–15/11 → 17–31/10).
 * - compareMetric: variação absoluta (pontos percentuais para índices) e relativa.
 * - planAdherence: etapas de OP com TÉRMINO PROGRAMADO no período (scheduled_end) — quantas o
 *   Iniflex já deu como encerradas e quantas terminaram até a data programada (actual_end).
 * - queueLoad: carga em fila = horas previstas (planned_minutes) das etapas ainda não encerradas
 *   (F = em fila, P = em produção), por máquina. É o gargalo de capacidade: onde o trabalho espera.
 */

export function previousPeriod(p: { startDate: string; endDate: string }): {
  startDate: string;
  endDate: string;
} {
  const day = 86400000;
  const s = Date.parse(`${p.startDate}T12:00:00Z`);
  const e = Date.parse(`${p.endDate}T12:00:00Z`);
  const len = Math.round((e - s) / day) + 1;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { startDate: iso(s - len * day), endDate: iso(s - day) };
}

export interface Delta {
  current: number | null;
  previous: number | null;
  /** current − previous (pontos percentuais quando a métrica é %). */
  diff: number | null;
  /** variação relativa (%). */
  relPct: number | null;
}

export function compareMetric(
  current: number | null | undefined,
  previous: number | null | undefined,
): Delta {
  const c = current ?? null;
  const p = previous ?? null;
  return {
    current: c,
    previous: p,
    diff: c !== null && p !== null ? c - p : null,
    relPct: c !== null && p !== null && p !== 0 ? ((c - p) / Math.abs(p)) * 100 : null,
  };
}

export interface BoardOperation {
  order_number: string;
  resource_id: string | null;
  resource_code: string | null;
  planned_weight_kg: number | null;
  planned_minutes: number | null;
  status: string | null;
  scheduled_end: string | null;
  actual_end: string | null;
}

const dateOf = (ts: string | null) =>
  ts ? new Date(Date.parse(ts) - 3 * 3600000).toISOString().slice(0, 10) : null;

export interface AdherenceRow {
  resourceId: string | null;
  resourceCode: string;
  scheduled: number;
  done: number;
  onTime: number;
  late: number;
  plannedKg: number;
  /** encerradas no prazo ÷ programadas (%). */
  onTimePct: number | null;
}

export function planAdherence(
  ops: BoardOperation[],
  period: { startDate: string; endDate: string },
): { rows: AdherenceRow[]; total: AdherenceRow } {
  const by = new Map<string, AdherenceRow>();
  const blank = (rid: string | null, code: string): AdherenceRow => ({
    resourceId: rid,
    resourceCode: code,
    scheduled: 0,
    done: 0,
    onTime: 0,
    late: 0,
    plannedKg: 0,
    onTimePct: null,
  });
  const total = blank(null, 'Total');
  for (const op of ops) {
    const due = dateOf(op.scheduled_end);
    if (!due || due < period.startDate || due > period.endDate) continue;
    const k = op.resource_id ?? '?';
    const row = by.get(k) ?? blank(op.resource_id, op.resource_code ?? '?');
    by.set(k, row);
    const end = dateOf(op.actual_end);
    const done = op.status === 'E';
    for (const r of [row, total]) {
      r.scheduled++;
      r.plannedKg += Number(op.planned_weight_kg ?? 0);
      if (done) r.done++;
      if (done && end && end <= due) r.onTime++;
      if (!done || (end && end > due)) r.late++;
    }
  }
  const rows = [...by.values()];
  for (const r of [...rows, total]) r.onTimePct = r.scheduled > 0 ? (r.onTime / r.scheduled) * 100 : null;
  rows.sort(
    (a, b) =>
      b.scheduled - a.scheduled || a.resourceCode.localeCompare(b.resourceCode, 'pt-BR', { numeric: true }),
  );
  return { rows, total };
}

export interface QueueRow {
  resourceId: string | null;
  resourceCode: string;
  operations: number;
  hours: number;
  plannedKg: number;
  /** Etapas sem tempo previsto (não entram nas horas). */
  withoutTime: number;
}

export function queueLoad(ops: BoardOperation[]): QueueRow[] {
  const by = new Map<string, QueueRow>();
  for (const op of ops) {
    if (op.status !== 'F' && op.status !== 'P') continue;
    const k = op.resource_id ?? '?';
    const row = by.get(k) ?? {
      resourceId: op.resource_id,
      resourceCode: op.resource_code ?? '?',
      operations: 0,
      hours: 0,
      plannedKg: 0,
      withoutTime: 0,
    };
    by.set(k, row);
    row.operations++;
    row.plannedKg += Number(op.planned_weight_kg ?? 0);
    const min = Number(op.planned_minutes ?? 0);
    if (min > 0) row.hours += min / 60;
    else row.withoutTime++;
  }
  return [...by.values()].sort((a, b) => b.hours - a.hours);
}

/** Qual componente do IROG mais puxa para baixo (o menor entre D, P e Q). */
export function weakestComponent(m: {
  availabilityPercent: number | null;
  performancePercent: number | null;
  qualityPercent: number | null;
}): 'Disponibilidade' | 'Desempenho' | 'Qualidade' | null {
  const c = (
    [
      ['Disponibilidade', m.availabilityPercent],
      ['Desempenho', m.performancePercent],
      ['Qualidade', m.qualityPercent],
    ] as const
  ).filter(([, v]) => v !== null) as Array<readonly ['Disponibilidade' | 'Desempenho' | 'Qualidade', number]>;
  if (c.length === 0) return null;
  return [...c].sort((a, b) => a[1] - b[1])[0][0];
}

export type PortfolioOrder = { order_number: string; customer_name: string | null; due_date: string | null };
export function portfolio(
  orders: PortfolioOrder[],
  operations: Pick<BoardOperation, 'order_number' | 'status' | 'actual_end'>[],
  today: string,
) {
  const groups = new Map<string, typeof operations>();
  for (const op of operations) {
    const list = groups.get(op.order_number) ?? [];
    list.push(op);
    groups.set(op.order_number, list);
  }
  return orders
    .map((order) => {
      const steps = groups.get(order.order_number) ?? [];
      const closed = steps.filter((s) => s.status === 'E');
      const complete = steps.length > 0 && closed.length === steps.length;
      const finished =
        complete && closed.every((s) => s.actual_end && Number.isFinite(Date.parse(s.actual_end)))
          ? closed
              .map((s) => dateOf(s.actual_end)!)
              .sort()
              .at(-1)
          : null;
      const open = steps.some((s) => s.status === 'P' || s.status === 'F');
      const late = !!(order.due_date && open && order.due_date < today);
      const stage = complete
        ? 'Etapas encerradas'
        : steps.some((s) => s.status === 'P')
          ? 'Em produção'
          : open
            ? 'Em fila'
            : 'Conferir etapas';
      const timing = !order.due_date
        ? 'Sem prazo'
        : finished
          ? finished > order.due_date
            ? 'Produção após o prazo'
            : 'Produção no prazo'
          : late
            ? 'Prazo vencido'
            : open
              ? 'Prazo em aberto'
              : 'Conferir encerramento';
      return { ...order, stage, late, open, finished, timing, steps: steps.length, closed: closed.length };
    })
    .sort(
      (a, b) =>
        Number(b.late) - Number(a.late) ||
        Number(b.open) - Number(a.open) ||
        (a.due_date || '9999').localeCompare(b.due_date || '9999') ||
        a.order_number.localeCompare(b.order_number),
    );
}

import type { IrogFactoryOverview } from '../../types';

export function machineChecks(m:IrogFactoryOverview['machines'][number]) {
  if (!m.recordsCount) return ['sem produção'];
  const reasons:string[]=[];
  if(!m.performanceReview?.stops) reasons.push('paradas sem registro');
  if(m.balance?.loss==null || m.balance.daysWithoutLoss) reasons.push('perdas a conferir');
  if(m.performanceReview?.pending || !m.performanceReview?.planned) reasons.push('metas ou horários pendentes');
  if(m.incompleteCount || m.irogPercent==null) reasons.push('IROG incompleto');
  return reasons;
}

export function comparisonChecks(data:IrogFactoryOverview|null) {
  if(!data?.factory.recordsCount) return ['sem produção'];
  const issues=data.machines.filter(m=>m.recordsCount || m.plannedTimeMinutes>0)
    .map(m=>({m, reasons:machineChecks(m)}))
    .filter(x=>x.reasons.length)
    .map(({m,reasons})=>(m.code||m.name)+' · '+reasons.join(', '));
  if(!issues.length && (data.factory.incompleteCount || data.factory.irogPercent==null)) issues.push('IROG incompleto');
  return issues;
}
