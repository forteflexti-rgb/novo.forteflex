import type { IrogSourceData } from '../irog/overview';

function weight(values: (number | null)[]) {
  return values.length && values.every((v) => v != null && Number.isFinite(Number(v)) && Number(v) >= 0)
    ? values.reduce<number>((sum, v) => sum + Number(v), 0)
    : null;
}

// Recebe somente os fatos do período já filtrados pelo motor industrial.
export function machineBalance(
  id: string,
  events: Pick<
    IrogSourceData['events'][number],
    'resource_id' | 'production_date' | 'net_weight_kg' | 'source'
  >[],
  losses: Pick<
    IrogSourceData['losses'][number],
    'resource_id' | 'weight_kg' | 'source' | 'machine_operator_name' | 'evidence' | 'production_date'
  >[],
) {
  const active = (row: { resource_id: string; source: string }) =>
    row.resource_id === id && row.source !== 'demo' && !row.source?.endsWith('_substituido');
  const production = events.filter(active);
  const scrap = losses.filter(active);
  const kg = weight(production.map((e) => e.net_weight_kg));
  const loss = weight(scrap.map((l) => l.weight_kg));
  const pending = scrap.filter((l) => l.source === 'iniflex_api' &&
    (!l.machine_operator_name?.trim() || (l.evidence !== undefined && l.evidence !== 'matched')));
  const days = new Set(production.map(e=>e.production_date));
  const lossDays = new Set(scrap.map(l=>l.production_date));
  return {
    days: days.size,
    daysWithoutLoss: [...days].filter(d=>!lossDays.has(d)).length,
    kg,
    loss,
    records: scrap.length,
    lossPerTon: kg && loss != null ? (1000 * loss) / kg : null,
    pending: pending.length,
    pendingKg: weight(pending.map((l) => l.weight_kg)),
    report: [...production, ...scrap].some((e) => e.source === 'iniflex_report'),
  };
}
