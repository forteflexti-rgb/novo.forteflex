import type { SyncRunRow } from '../irog/dataStatus';
export const kinds = ['Produção', 'Perda', 'Parada'] as const;
export type Kind = (typeof kinds)[number];
export interface Entry {
  id: string;
  source: string;
  source_ref: string | null;
  production_date: string;
  resource_id: string | null;
  order_id: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  quantity?: number | null;
  unit?: string | null;
  net_weight_kg?: number | null;
  weight_kg?: number | null;
  reason?: string | null;
  reason_text?: string | null;
  duration_minutes?: number | null;
  status?: string | null;
  step_id?: string | null;
}
export type Feed = Record<Kind, Entry[]> & { runs: SyncRunRow[] | null; orders: Map<string, string> };
export function summarizeFeed(feed: Feed, date: string, machine = '', query = '') {
  const seen = new Set<string>();
  const rows = kinds
    .flatMap((kind) =>
      feed[kind].flatMap((e) => {
        if (e.source !== 'iniflex_api' || e.production_date !== date || (machine && machine !== e.resource_id))
          return [];
        const order = feed.orders.get(e.order_id ?? '') ?? '';
        if (!order.toLowerCase().includes(query.trim().toLowerCase())) return [];
        const key = JSON.stringify([kind, e.source_ref || e.id]);
        if (seen.has(key)) return [];
        seen.add(key);
        const kg = kind === 'Produção' ? e.net_weight_kg : kind === 'Perda' ? e.weight_kg : null;
        const pending =
          kind === 'Parada' ? e.status === 'open' || !e.ended_at : kind === 'Produção' && !e.ended_at;
        return [{ ...e, kind, order, key, pending, kg: kg != null && Number.isFinite(kg) && kg >= 0 ? kg : null }];
      }),
    )
    .sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''));
  function weight(kind: Kind) {
    const group = rows.filter((r) => r.kind === kind && !r.pending);
    return !group.length || group.some((r) => r.kg === null) ? null : group.reduce((n, r) => n + r.kg!, 0);
  }
  return {
    rows,
    production: weight('Produção'),
    loss: weight('Perda'),
    unknown: rows.filter((r) => !r.order).length,
    stops: rows.filter((r) => r.kind === 'Parada').length,
    open: rows.filter((r) => r.kind === 'Parada' && r.pending).length,
  };
}
