import { comparable } from './progress';
import type { IrogSourceData } from './overview';
import { analyzeOperators } from './operators';
import { allocateConcurrentMinutes } from './engine';
import { opRateKgPerHour } from './extrusion';

export type Scale = 'dia' | 'semana' | 'mês' | '30' | '60' | '90';
export type Slice = { startDate: string; endDate: string; partial: boolean };
const DAY = 86400000;
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
export function lastClosed(now = Date.now()) {
  return iso(now - 9 * 3600000 - DAY);
}
export function periods(end: string, scale: Scale): Slice[] {
  let cursor = Date.parse(end);
  if (!Number.isFinite(cursor) || iso(cursor) !== end) return [];
  if (+scale > 0)
    return [1, 0].map((i) => ({
      startDate: iso(cursor - ((i + 1) * Number(scale) - 1) * DAY),
      endDate: iso(cursor - i * Number(scale) * DAY),
      partial: false,
    }));
  const ranges: Slice[] = [];
  const count = scale === 'dia' ? 14 : scale === 'semana' ? 8 : 6;
  for (let i = 0; i < count; i++) {
    const d = new Date(cursor);
    const start =
      scale === 'dia'
        ? cursor
        : scale === 'semana'
          ? cursor - ((d.getUTCDay() + 6) % 7) * DAY
          : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const next =
      scale === 'dia'
        ? start + DAY
        : scale === 'semana'
          ? start + 7 * DAY
          : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    ranges.unshift({ startDate: iso(start), endDate: iso(cursor), partial: cursor + DAY !== next });
    cursor = start - DAY;
  }
  return ranges;
}
export function only101(resources: Pick<IrogSourceData['resources'][number], 'code' | 'id' | 'active'>[]) {
  const matches = resources.filter((m) => m.active && m.code.trim() === '101');
  return matches.length === 1 ? matches[0].id : null;
}

export function series101(data: IrogSourceData, ranges: Slice[]) {
  const id = only101(data.resources);
  if (!id) throw new Error('Confira o cadastro e o acesso à extrusora 101.');
  const shifts = data.operatorShifts?.filter((s) => s.resource_id === id) ?? [];
  if (!shifts.length) throw new Error('Turnos da extrusora 101 indisponíveis. Confira o cadastro.');
  return ranges.map((span) => {
    const within = (r: { resource_id: string; production_date: string; source: string }) =>
      r.resource_id === id &&
      r.production_date >= span.startDate &&
      r.production_date <= span.endDate &&
      r.source === 'iniflex_api';
    const events = data.events.filter(within);
    const losses = data.losses.filter(within);
    const result = analyzeOperators(events, losses, { ...data, operatorShifts: shifts });
    const reportOnly = [...data.events, ...data.losses].some(r => r.resource_id === id &&
      r.production_date >= span.startDate && r.production_date <= span.endDate && r.source === 'iniflex_report');
    return { span: reportOnly ? { ...span, partial: true } : span, events, result, losses, reportOnly };
  });
}

export function orderRates(data: IrogSourceData, events: IrogSourceData['events'], name: string) {
  const id = only101(data.resources);
  if (!id) return [];
  const numbers = new Map(data.orders?.map((o) => [o.id, o.order_number]));
  const ops = data.orderOperations?.filter((o) => o.resource_id === id) ?? [];
  const products = new Map(data.products.map((p) => [p.id, p.name]));
  const targetFor = (number?: string) =>
    number && ops.filter((o) => o.order_number === number).length === 1 ? opRateKgPerHour(ops, number, id) : null;
  const own = events.filter(
    (e) => e.resource_id === id && e.source === 'iniflex_api' && e.operator_name?.trim() === name,
  );
  const groups = new Map<string, typeof own>();
  const allocation = allocateConcurrentMinutes(
    own.map((e) => {
      const number = numbers.get(e.order_id ?? '');
      const key = number ?? '';
      const rows = groups.get(key) ?? [];
      rows.push(e);
      groups.set(key, rows);
      const target = targetFor(number);
      return {
        id: e.id,
        resourceId: id,
        startMs: Date.parse(e.started_at ?? ''),
        endMs: Date.parse(e.ended_at ?? ''),
        weightKg: e.net_weight_kg,
        stdMinutes: target && e.net_weight_kg != null ? (e.net_weight_kg * 60) / target : null,
      };
    }),
  );
  return [...groups]
    .map(([number, rows]) => {
      const target = targetFor(number);
      const entries = rows
        .map((r) => {
          const part = allocation.get(r.id);
          const elapsed = (Date.parse(r.ended_at ?? '') - Date.parse(r.started_at ?? '')) / 60000;
          return {
            event: r,
            product: products.get(r.product_id ?? ''),
            elapsed: elapsed > 0 ? elapsed : null,
            credited: part?.allocatedMinutes || null,
            method: part?.allocationMethod,
          };
        })
        .sort((a, b) => Date.parse(a.event.started_at ?? '') - Date.parse(b.event.started_at ?? ''));
      const kg = rows.every((r) => r.net_weight_kg != null && r.net_weight_kg >= 0)
        ? rows.reduce((n, r) => n + Number(r.net_weight_kg), 0)
        : null;
      const parts = rows.map((r) => allocation.get(r.id));
      const minutes = parts.every((p) => p && p.allocatedMinutes > 0)
        ? parts.reduce((n, p) => n + p!.allocatedMinutes, 0)
        : null;
      const estimated = parts.some((p) => (p?.estimatedMinutes ?? 0) > 0);
      const checks: string[] = [];
      if (!number) checks.push('Ordem sem identificação');
      else if (!target)
        checks.push(
          ops.filter((o) => o.order_number === number).length > 1
            ? 'Mais de uma operação para esta OP na 101'
            : ops.some((o) => o.order_number === number && !(Number(o.planned_minutes) > 0))
              ? 'Tempo previsto ausente ou zerado no Iniflex. Conferir a programação da 101.'
              : 'Meta ausente ou inválida',
        );
      if (kg === null) checks.push('Peso ausente ou inválido');
      else if (kg === 0) checks.push('Peso total zerado');
      if (!minutes) checks.push('Conferir horários e duração de até 24 horas');
      if (estimated) checks.push('Tempo estimado por divisão igual entre apontamentos simultâneos');
      const rate = minutes && kg !== null && kg > 0 && !estimated ? (kg * 60) / minutes : null;
      return {
        number,
        kg,
        minutes,
        rate,
        target,
        scheduledTarget: !!target && ops.some(o => o.order_number === number && Number(o.planned_minutes) === 0),
        entries,
        checks,
        difference: target && minutes && kg !== null && !checks.length ? minutes - (kg * 60) / target : null,
        shared: parts.some((p) => p && p.allocationMethod !== 'exclusive'),
        count: rows.length,
      };
    })
    .sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0));
}

// Triagem por data industrial e OP. O horário da perda não vem no resumo da API.
export function reviewLosses101(data: IrogSourceData, period: Pick<IrogSourceData, 'events' | 'losses'>) {
  const id = only101(data.resources);
  if (!id) return [];
  const numbers = new Map(data.orders?.map((o) => [o.id, o.order_number]));
  const key = (date: string, order: string) => JSON.stringify([date, order]);
  const people = new Map<string, Set<string>>();
  for (const e of period.events) {
    const name = e.operator_name?.trim();
    if (e.resource_id !== id || e.source !== 'iniflex_api' || !e.order_id || !name) continue;
    const k = key(e.production_date, e.order_id);
    const names = people.get(k) ?? new Set<string>();
    names.add(name);
    people.set(k, names);
  }
  return period.losses
    .filter((l) => l.resource_id === id && l.source === 'iniflex_api' && !l.machine_operator_name?.trim())
    .map((l) => {
      const count = l.order_id ? (people.get(key(l.production_date, l.order_id))?.size ?? 0) : 0;
      const reason = !l.order_id
        ? 'Perda sem OP'
        : count === 0
          ? 'Sem operador na OP e data'
          : count === 1
            ? 'Um operador na OP e data · confirmar horário'
            : count + ' operadores na OP e data · conferir troca de turno';
      return {
        id: l.id,
        orderId: l.order_id,
        date: l.production_date,
        order: l.order_id ? (numbers.get(l.order_id) ?? 'OP sem número') : 'Sem OP',
        kg: l.weight_kg,
        reason,
        count,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.kg ?? 0) - (a.kg ?? 0));
}

export function compare101(series: ReturnType<typeof series101>, index: number, names: string[]) {
  const current = series[index];
  const previous = series[index - 1];
  return names.map((name) => {
    const detail = current.result.detail(name);
    const before = previous?.result.detail(name);
    const ambiguous = new Set(series.flatMap((s) => s.result.detail(name)?.operatorIds ?? [])).size > 1;
    const summary = ambiguous ? null : detail?.summary;
    const issues = ambiguous ? ['Mais de um cadastro para o mesmo nome'] : (detail?.issues ?? []);
    const ieo = issues.length || summary?.standardCoveragePercent !== 100 ? null : summary.efficiencyIndexPercent;
    const delta =
      ieo != null &&
      !current.span.partial &&
      !previous?.span.partial &&
      detail &&
      before &&
      comparable(detail, before)
        ? Number((ieo - before.summary.efficiencyIndexPercent!).toFixed(2))
        : null;
    return { name, summary, issues, ieo, delta, ambiguous };
  });
}
