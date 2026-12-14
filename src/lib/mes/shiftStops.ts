import { unionMinutes } from '../irog/engine';
import type { Shift } from '../../types';
import type { Entry } from './iniflex';

export function shiftWindow(date: string, shift: Pick<Shift, 'start_time' | 'end_time'>) {
  const start = Date.parse(date + 'T' + shift.start_time + '-03:00');
  let end = Date.parse(date + 'T' + shift.end_time + '-03:00');
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end)
    throw new Error('Horário de turno inválido');
  if (end < start) end += 86400000;
  return { start, end };
}

export function shiftStops(rows: Entry[], start: number, end: number, now: number) {
  const intervals = new Map<string, Array<[number, number]>>();
  const seen = new Set<string>();
  const events = rows.flatMap((row) => {
    const key = row.source_ref || row.id;
    if (row.source !== 'iniflex_api' || !row.resource_id || seen.has(key)) return [];
    const a = Date.parse(row.started_at ?? '');
    const b = row.ended_at ? Date.parse(row.ended_at) : row.status === 'open' ? now : NaN;
    const from = Math.max(a, start),
      to = Math.min(b, end, now);
    if (!(to > from)) return [];
    seen.add(key);
    const list = intervals.get(row.resource_id) ?? [];
    list.push([from, to]);
    intervals.set(row.resource_id, list);
    return [
      { key, from, to, reason: row.reason, machine: row.resource_id, carried: a < start, open: !row.ended_at },
    ];
  });
  const minutes = Array.from(intervals.values()).reduce((sum, list) => sum + unionMinutes(list, start, end), 0);
  return { minutes, events };
}
