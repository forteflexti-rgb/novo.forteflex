import { MAX_EVENT_MINUTES, unionMinutes } from '../irog/engine';
import { summarizeFeed, type Feed } from './iniflex';
import type { Machine } from '../../types';

export function dayClosed(date: string, now: number) {
  return now >= Date.parse(date + 'T06:00:00-03:00') + 86400000;
}

export function monitorMachines(
  feed: Feed,
  date: string,
  machines: Pick<Machine, 'id' | 'name' | 'code' | 'active'>[],
  machine = '',
  query = '',
) {
  const rows = summarizeFeed(feed, date, '', query).rows;
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!row.resource_id) continue;
    const list = groups.get(row.resource_id) ?? [];
    list.push(row);
    groups.set(row.resource_id, list);
  }
  return machines
    .flatMap((m) => {
      const events = groups.get(m.id) ?? [];
      if ((machine && machine !== m.id) || (!events.length && (!m.active || query.trim()))) return [];
      const production = events.filter((r) => r.kind === 'Produção' && !r.pending);
      const stops = events.filter((r) => r.kind === 'Parada' && r.pending);
      const running = events.filter((r) => r.kind === 'Produção' && r.pending);
      const intervals = production.map((r): [number, number] => [
        Date.parse(r.started_at ?? ''),
        Date.parse(r.ended_at ?? ''),
      ]);
      const valid = intervals.every(([a, b]) => b > a && b - a <= MAX_EVENT_MINUTES * 60000);
      const minutes = valid ? unionMinutes(intervals, -Infinity, Infinity) : 0;
      const kg =
        production.length && production.every((r) => r.kg !== null)
          ? production.reduce((n, r) => n + r.kg!, 0)
          : null;
      const state =
        stops.length && running.length
          ? 'Conferir simultaneidade'
          : stops.length
            ? 'Parada em aberto'
            : running.length
              ? 'Produção em aberto'
              : production.length
                ? 'Produção registrada'
                : events.length
                  ? 'Outros registros'
                  : 'Sem apontamento';
      const timed = events
        .filter((e) => e.kind !== 'Perda')
        .map((e) => ({ event: e, time: Date.parse((e.pending ? e.started_at : e.ended_at) ?? '') }))
        .filter((e) => Number.isFinite(e.time))
        .sort((a, b) => b.time - a.time);
      const latest = timed[0];
      const focus = stops.length
        ? stops
        : running.length
          ? running
          : latest
            ? timed.filter((e) => e.time === latest.time).map((e) => e.event)
            : [];
      const orders = [...new Set(focus.map((e) => e.order).filter(Boolean))];
      return [
        {
          machine: m,
          state,
          kg,
          rate: kg !== null && minutes > 0 ? (kg * 60) / minutes : null,
          minutes: minutes || null,
          reason: stops.find((s) => s.reason)?.reason,
          openStops: stops.length,
          openProduction: running.length,
          orders,
          count: events.length,
          last: latest?.time ?? null,
        },
      ];
    })
    .sort(
      (a, b) =>
        b.openStops - a.openStops ||
        b.openProduction - a.openProduction ||
        a.machine.code.localeCompare(b.machine.code, 'pt-BR', { numeric: true }),
    );
}
