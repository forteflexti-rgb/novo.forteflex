import { allocateConcurrentMinutes, MAX_EVENT_MINUTES } from '../irog/engine';
import { opRateKgPerHour } from '../irog/extrusion';
import { buildOpMetaIndex, OP_META_LOW, OP_META_HIGH } from '../irog/opMeta';
import type { IrogSourceData } from '../irog/overview';
import { machineBalance } from './machineBalance';

export function machineReview(
  data: Pick<IrogSourceData, 'resources' | 'events' | 'orders' | 'orderOperations' | 'products' | 'losses'>,
  id: string,
  start: string,
  end: string,
  median?: number,
) {
  const code = data.resources.find((r) => r.id === id)?.code.trim();
  const ops = (data.orderOperations ?? []).filter((o) => o.resource_id === id);
  const index = buildOpMetaIndex(ops);
  if (median && median > 0)
    index.bounds.set(id, { median, min: median * OP_META_LOW, max: median * OP_META_HIGH });
  const numbers = new Map(data.orders?.map((o) => [o.id, o.order_number]));
  const products = new Map(data.products.map((p) => [p.id, p.name]));
  const inside = (e: { resource_id: string; source: string; production_date: string }) =>
    e.resource_id === id &&
    e.production_date >= start &&
    e.production_date <= end &&
    e.source === 'iniflex_api';
  const events = data.events.filter(inside);
  const losses = data.losses.filter(inside);
  const balance = machineBalance(id, events, losses);
  const input = events.map((e) => {
    const number = numbers.get(e.order_id ?? '');
    const matching = number ? ops.filter((o) => o.order_number === number) : [];
    const target =
      matching.length !== 1
        ? null
        : code === '101'
          ? opRateKgPerHour(ops, number, id)
          : index.rate(number, id);
    const plan = matching.length === 1 ? matching[0] : null;
    const reason = target
      ? null
      : !number
        ? 'OP não identificada'
        : !matching.length
          ? 'Etapa não localizada na máquina'
          : !plan
            ? 'Mais de uma etapa na máquina'
            : !(Number(plan.planned_weight_kg) > 0)
              ? 'Peso planejado ausente ou inválido'
              : !(Number(plan.planned_minutes) > 0)
                ? 'Sem tempo previsto ou programação válida'
                : 'Ritmo planejado fora da faixa da máquina';
    const a = Date.parse(e.started_at ?? ''),
      b = Date.parse(e.ended_at ?? '');
    const timed = b > a && (b - a) / 60000 <= MAX_EVENT_MINUTES;
    const kg = e.net_weight_kg != null && Number(e.net_weight_kg) >= 0 ? Number(e.net_weight_kg) : null;
    return {
      id: e.id,
      resourceId: JSON.stringify([id, e.operator_name?.trim()]),
      startMs: timed ? a : null,
      endMs: timed ? b : null,
      weightKg: kg,
      stdMinutes: target && kg != null ? (60 * kg) / target : null,
      reason,
      number,
      target,
      e,
      basis:
        matching.length > 1
          ? 'Etapa ambígua'
          : !target
            ? 'Meta pendente'
            : Number(matching[0].planned_minutes) > 0
              ? 'OP'
              : 'Programação',
    };
  });
  const allocation = allocateConcurrentMinutes(input);
  const rows = input
    .map((x) => {
      const a = allocation.get(x.id);
      const minutes = a && a.allocatedMinutes > 0 && !a.estimatedMinutes ? a.allocatedMinutes : null;
      return {
        id: x.id,
        productId: x.e.product_id || '',
        op: x.number ?? 'Sem OP',
        day: x.e.production_date,
        person: x.e.operator_name?.trim() || 'Sem identificação',
        product: products.get(x.e.product_id ?? '') ?? 'Sem produto',
        kg: x.weightKg,
        minutes,
        target: x.target,
        basis: x.basis,
        issue:
          x.reason ??
          (!minutes
            ? 'Tempo realizado inválido ou estimado'
            : !x.weightKg
              ? 'Peso líquido ausente ou zerado'
              : null),
        expected: minutes && x.target && x.weightKg ? (minutes * x.target) / 60 : null,
        rate: minutes && x.weightKg != null ? (60 * x.weightKg) / minutes : null,
      };
    })
    .sort((a, b) => b.day.localeCompare(a.day) || a.op.localeCompare(b.op));
  const report = [...data.events, ...data.losses].some(
    (e) =>
      e.resource_id === id &&
      e.source === 'iniflex_report' &&
      e.production_date >= start &&
      e.production_date <= end,
  );
  return { rows, balance, report };
}
export function reviewTotals(rows: ReturnType<typeof machineReview>['rows']) {
  const valid = rows.filter((r) => r.minutes && r.target && r.kg != null && r.kg > 0);
  const covered = valid.reduce((s, r) => s + r.kg!, 0);
  const planned = valid.reduce((s, r) => s + (r.minutes! * r.target!) / 60, 0);
  const kg = rows.length && rows.every((r) => r.kg != null) ? rows.reduce((s, r) => s + r.kg!, 0) : null;
  const minutes = rows.every((r) => r.minutes != null) ? rows.reduce((s, r) => s + r.minutes!, 0) : null;
  return {
    kg,
    rate: kg != null && minutes ? (kg * 60) / minutes : null,
    covered: planned ? covered : null,
    planned: planned || null,
    difference: planned ? covered - planned : null,
    coverage: kg ? (covered * 100) / kg : null,
    attainment: planned ? (100 * covered) / planned : null,
    pending: rows.length - valid.length,
  };
}

// Compara apenas o mesmo produto na mesma máquina, com minutos e metas válidos.
export function progression(
  current: ReturnType<typeof machineReview>['rows'],
  previous: typeof current,
  partial: boolean,
) {
  const groups = (rows: typeof current) => {
    const map = new Map<string, typeof current>();
    for (const row of rows) {
      if (!row.productId || row.person === 'Sem identificação') continue;
      const key = JSON.stringify([row.person, row.productId]);
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return map;
  };
  const past = groups(previous);
  return Array.from(groups(current), ([key, list]) => {
    const before = reviewTotals(past.get(key) ?? []),
      now = reviewTotals(list);
    const delta =
      !partial && !before.pending && !now.pending && before.attainment != null && now.attainment != null
        ? now.attainment - before.attainment
        : null;
    const gap = now.difference == null ? null : Math.max(0, -now.difference);
    const advice =
      partial || now.pending
        ? 'Conferir peso, tempo e meta da OP'
        : gap == null
          ? 'Sem base'
          : gap > 0
            ? 'Revisar as OPs abaixo da meta, ajustes e condições da máquina'
            : 'Meta atingida na parcela comparável';
    return {
      person: list[0].person,
      product: list[0].product,
      productId: list[0].productId,
      now,
      before,
      delta,
      gap,
      advice,
    };
  }).sort((a, b) => (b.gap ?? -1) - (a.gap ?? -1) || a.person.localeCompare(b.person, 'pt-BR'));
}
