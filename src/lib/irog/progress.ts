import { unionMinutes } from './engine';
import type { OperatorDetail } from './operators';
import type { IrogSourceData } from './overview';

export function priorPeriod(start: string, end: string) {
  const a = Date.parse(start),
    b = Date.parse(end),
    day = 86400000;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) return null;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { startDate: iso(a - (b - a + day)), endDate: iso(a - day) };
}

export function shiftContext(
  stops: IrogSourceData['downtime'],
  resource: string,
  windows: { a: number; b: number }[],
) {
  const ids = new Map<string, Set<string>>();
  const reasons = new Map<string, Array<[number, number]>>();
  for (const stop of stops) {
    if (
      stop.resource_id !== resource ||
      stop.source === 'demo' ||
      stop.source?.endsWith('_substituido') ||
      stop.status === 'open' ||
      !stop.started_at ||
      !stop.ended_at
    )
      continue;
    const start = Date.parse(stop.started_at),
      end = Date.parse(stop.ended_at);
    const name = stop.reason?.trim() || 'Sem motivo';
    for (const w of windows) {
      const a = Math.max(start, w.a),
        b = Math.min(end, w.b);
      if (!(b > a)) continue;
      const intervals = reasons.get(name) ?? [];
      const unique = ids.get(name) ?? new Set<string>();
      unique.add(stop.id);
      ids.set(name, unique);
      intervals.push([a, b]);
      reasons.set(name, intervals);
    }
  }
  return [...reasons]
    .map(([name, iv]) => ({ name, count: ids.get(name)!.size, minutes: unionMinutes(iv, -Infinity, Infinity) }))
    .sort((a, b) => b.minutes - a.minutes);
}

export function opportunities(detail: OperatorDetail) {
  const loss = new Map<string, number>();
  for (const row of detail.losses) if (row.kg > 0) loss.set(row.reason, (loss.get(row.reason) ?? 0) + row.kg);
  const items = detail.items
    .filter(
      (i) =>
        !i.timeIsEstimated &&
        i.productId &&
        i.standardMinutes !== null &&
        i.targetPercent !== null &&
        i.targetPercent < 100,
    )
    .map((i) => ({ ...i, gap: i.spentMinutes * (1 - i.targetPercent! / 100) }))
    .sort((a, b) => b.gap - a.gap);
  return { items, losses: [...loss].sort((a, b) => b[1] - a[1]) };
}

export function comparable(current: OperatorDetail, previous: OperatorDetail) {
  if (
    new Set([...(current.operatorIds ?? []), ...(previous.operatorIds ?? [])]).size > 1 ||
    current.summary.name !== previous.summary.name ||
    current.resourceIds?.length !== 1 ||
    previous.resourceIds?.length !== 1 ||
    current.resourceIds[0] !== previous.resourceIds[0]
  )
    return false;
  return [current, previous].every(
    (d) =>
      d.summary.efficiencyIndexPercent !== null &&
      d.summary.standardCoveragePercent === 100 &&
      d.issues?.length === 0,
  );
}

export function recurringSignals(periods: Array<{ span: { partial: boolean }; detail: OperatorDetail | null }>) {
  const groups = new Map<string, { kind: string; name: string; count: number; total: number; unit: string }>();
  let samples = 0;
  for (const { span, detail } of periods) {
    if (span.partial || !detail) continue;
    samples++;
    const seen = new Set<string>();
    function add(kind: string, id: string, name: string, amount: number, unit: string) {
      if (!(amount > 0) || !Number.isFinite(amount)) return;
      const key = JSON.stringify([kind, id]);
      const row = groups.get(key) ?? { kind, name, count: 0, total: 0, unit };
      if (!seen.has(key)) row.count++;
      seen.add(key);
      row.total += amount;
      groups.set(key, row);
    }
    const { items, losses } = opportunities(detail);
    if (!detail.issues?.length)
      for (const item of items) add('Ritmo abaixo da meta', item.productId!, item.productName, item.gap, 'min');
    for (const [reason, kg] of losses) add('Perda', reason, reason, kg, 'kg');
    for (const stop of detail.shiftStops ?? []) add('Parada no turno', stop.name, stop.name, stop.minutes, 'min');
  }
  return {
    samples,
    signals: [...groups.values()]
      .filter((r) => r.count >= 2)
      .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind) || b.total - a.total),
  };
}

export function action101(detail: OperatorDetail, partial: boolean) {
  const shared = (detail.shiftCredits ?? []).filter((c) => c.share < 1);
  const { items, losses } = opportunities(detail);
  const stop = detail.shiftStops?.[0];
  const issue = detail.issues?.join(' · ');
  const focus =
    issue || partial
      ? [
          'Conferir a base',
          issue || 'Período ainda incompleto',
          'Revisar os apontamentos e fechar o período antes de avaliar o resultado.',
        ]
      : items.length
        ? [
            'Ritmo por produto',
            items[0].productName,
            'Conferir a meta com a engenharia e acompanhar o percentual atingido no próximo lote do mesmo produto.',
          ]
        : losses.length
          ? [
              'Perdas por motivo',
              losses[0][0],
              'Separar perdas de partida e de produção. Comparar os quilos perdidos por tonelada em lotes equivalentes.',
            ]
          : stop
            ? [
                'Paradas do turno',
                stop.name,
                'Revisar o motivo com manutenção e produção e acompanhar minutos por turno.',
              ]
            : [
                'Acompanhamento',
                'Sem prioridade identificada nos registros',
                'Comparar ritmo e perdas no próximo período completo com produto semelhante.',
              ];
  return { shared, focus };
}
