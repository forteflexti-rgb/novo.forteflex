import { compare101, only101, orderRates, series101 } from './extruderHistory';
import { unionMinutes } from './engine';
import type { IrogSourceData } from './overview';

export function executive101(
  data: IrogSourceData,
  series: ReturnType<typeof series101>,
  index: number,
  names: string[],
) {
  const { events, losses, span } = series[index];
  const rows = compare101(series, index, names);
  const kg = events.reduce((s, e) => s + Number(e.net_weight_kg ?? 0), 0);
  const waste = losses.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0);
  const products = new Map<
    string,
    Map<
      string,
      { person: string; title: string; kg: number; minutes: number; standard: number; orders: Set<string> }
    >
  >();
  let shortfall = 0,
    covered = 0,
    expected = 0;
  const checks: string[] = [];
  for (const row of rows) {
    if (!row.summary) continue;
    for (const op of orderRates(data, events, row.name)) {
      if (op.checks.length || !op.target || !op.minutes || !op.kg) {
        checks.push(row.name + ' · ' + (op.number || 'Sem OP') + ' · ' + op.checks.join(' / '));
        continue;
      }
      const planned = (op.minutes * op.target) / 60;
      expected += planned;
      shortfall += Math.max(0, planned - op.kg);
      covered += op.kg;
      for (const { event, credited, product } of op.entries) {
        const id = event.product_id;
        if (!id || !credited || !event.net_weight_kg) continue;
        const group = products.get(id) ?? new Map();
        const p = group.get(row.name) ?? {
          person: row.name,
          title: product || 'Produto sem descrição',
          kg: 0,
          minutes: 0,
          standard: 0,
          orders: new Set<string>(),
        };
        p.kg += Number(event.net_weight_kg);
        p.minutes += credited;
        p.standard += (Number(event.net_weight_kg) * 60) / op.target;
        p.orders.add(op.number);
        group.set(row.name, p);
        products.set(id, group);
      }
    }
  }
  const items = [...products.entries()]
    .flatMap(([id, g]) =>
      [...g.values()].map((p) => ({
        ...p,
        id,
        people: g.size,
        real: (60 * p.kg) / p.minutes,
        target: (60 * p.kg) / p.standard,
        attainment: (100 * p.standard) / p.minutes,
      })),
    )
    .sort((a, b) => b.people - a.people || a.title.localeCompare(b.title));
  const start = Date.parse(span.startDate + 'T06:00:00-03:00'),
    end = Date.parse(span.endDate + 'T06:00:00-03:00') + 86400000;
  const reasons = new Map(data.downtimeReasons?.map((r) => [r.id, r]));
  const machine = only101(data.resources);
  const stops = (data.downtime ?? []).filter(
    (s) =>
      s.resource_id === machine &&
      s.source === 'iniflex_api' &&
      s.status !== 'open' &&
      s.started_at &&
      s.ended_at &&
      Date.parse(s.ended_at) > start &&
      Date.parse(s.started_at) < end &&
      Date.parse(s.ended_at) > Date.parse(s.started_at),
  );
  const intervals = stops
    .filter((s) => reasons.get(s.reason_id ?? '')?.is_planned === false)
    .map((s) => [Date.parse(s.started_at!), Date.parse(s.ended_at!)] as [number, number]);
  const minutes = unionMinutes(intervals, start, end);
  const diagnoses = rows
    .filter((r) => r.summary)
    .map((r) => {
      const slow = items
        .filter((p) => p.person === r.name && p.attainment < 100)
        .sort((a, b) => b.minutes - b.standard - (a.minutes - a.standard))[0];
      const change =
        r.delta == null
          ? 'Evolução do IEO sem base comparável'
          : 'IEO ' + (r.delta > 0 ? '+' : '') + r.delta.toLocaleString('pt-BR') + ' p.p.';
      return {
        name: r.name,
        change,
        advice: slow
          ? slow.title +
            ' · ' +
            slow.attainment.toFixed(1).replace('.', ',') +
            '% da meta · OP ' +
            [...slow.orders].join(', ') +
            '. Conferir padrão, material e regulagem no próximo lote.'
          : 'Sem produto abaixo da meta na base comparável. Acompanhar o próximo lote.',
        issues: r.issues.join(' · '),
      };
    });
  return {
    rows,
    kg,
    waste,
    shortfall,
    expected,
    covered,
    checks,
    items,
    minutes: stops.length && stops.some((s) => reasons.get(s.reason_id ?? '')?.is_planned != null) ? minutes : null,
    diagnoses,
    unclassified: stops.filter((s) => !reasons.has(s.reason_id ?? '')).length,
    missingWeight: events.some((e) => e.net_weight_kg == null) || losses.some((l) => l.weight_kg == null),
  };
}

export function operatingIndicators(d: ReturnType<typeof executive101>) {
  const hasWeight = !d.missingWeight && d.kg > 0;
  return {
    attainment: d.expected > 0 ? (100 * d.covered) / d.expected : null,
    coverage: hasWeight ? (100 * d.covered) / d.kg : null,
    lossPerTon: hasWeight ? (1000 * d.waste) / d.kg : null,
    below: d.expected > 0 ? d.shortfall : null,
  };
}
