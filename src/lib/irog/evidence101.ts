import type { IrogSourceData } from './overview';
import { opRateKgPerHour } from './extrusion';

export const reviewLabels = {
  matched: 'Compatível',
  weight: 'Conferir peso',
  missing: 'Operador ausente',
  order: 'OP ausente',
  time: 'Horário de origem ausente',
  multiple: 'Vários apontamentos no horário',
  person: 'Operador diferente na OP',
  interval: 'Sem apontamento da OP no horário',
  unavailable: 'Conferência indisponível',
};
export type LossEvidence = keyof typeof reviewLabels;
export type Evidence = { events: Record<string, boolean>; losses: Record<string, LossEvidence> };

export function applyEvidence101(data: IrogSourceData, id: string, evidence: Evidence | null) {
  for (const e of data.events) {
    if (e.resource_id === id && e.source === 'iniflex_api')
      e.badgeVerified = evidence?.events?.[e.id] === true;
  }
  for (const l of data.losses) {
    if (l.resource_id === id && l.source === 'iniflex_api')
      l.evidence = evidence?.losses?.[l.id] ?? 'unavailable';
  }
}

export function audit101(data: IrogSourceData, period: Pick<IrogSourceData, 'events' | 'losses'>) {
  const numbers = new Map(data.orders?.map(o => [o.id, o.order_number]));
  const order = (id?: string | null) => id && numbers.get(id) || 'Sem OP';
  const days = new Set(period.events.map(e => e.production_date));
  const lossDays = new Set(period.losses.map(l => l.production_date));
  const missingDays = [...days].filter(day => !lossDays.has(day)).sort();
  const review = period.losses.filter(l => l.evidence !== 'matched').map(l => ({
    id: l.id, day: l.production_date, order: order(l.order_id), kg: l.weight_kg,
    issue: reviewLabels[l.evidence ?? 'unavailable'],
  })).sort((a,b) => a.day.localeCompare(b.day));
  const noTarget = period.events.filter(e =>
    opRateKgPerHour(data.orderOperations ?? [], numbers.get(e.order_id ?? ''), e.resource_id) == null);
  const concurrent = new Map<string,Set<string>>();
  const sorted = period.events.filter(e => e.started_at && e.ended_at)
    .sort((a,b) => Date.parse(a.started_at!) - Date.parse(b.started_at!));
  for (let i=0; i<sorted.length; i++) {
    const a = sorted[i];
    if (!a.order_id || !(Date.parse(a.ended_at!) > Date.parse(a.started_at!))) continue;
    for (let j=i+1; j<sorted.length; j++) {
      const b = sorted[j];
      if (Date.parse(b.started_at!) >= Date.parse(a.ended_at!)) break;
      if (!b.order_id || a.order_id === b.order_id || !(Date.parse(b.ended_at!) > Date.parse(b.started_at!))) continue;
      const group = concurrent.get(b.production_date) ?? new Set<string>();
      group.add(order(a.order_id)).add(order(b.order_id));
      concurrent.set(b.production_date, group);
    }
  }
  return {
    verified: period.events.filter(e=>e.badgeVerified).length,
    matched: period.losses.length-review.length,
    review, missingDays, concurrent,
    reviewKg: review.every(r=>r.kg!=null && r.kg>=0) ? review.reduce((s,r)=>s+Number(r.kg),0) : null,
    noTarget: [...new Set(noTarget.map(e=>order(e.order_id)))],
  };
}
