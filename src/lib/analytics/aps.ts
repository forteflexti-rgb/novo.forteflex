import { todayBrt } from '../periods';
import type { IrogSourceData } from '../irog/overview';

export type Operation = {
  order_number: string;
  step_code: string;
  step_seq: number | null;
  resource_id: string | null;
  resource_code: string;
  actual_start: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  planned_minutes: number | null;
  status: string;
};
export type PlanningData = Pick<IrogSourceData, 'calendars' | 'exceptions'> & { operations: Operation[] };
type Machine = { id: string; name: string; code: string; active: boolean };
const day = (stamp: string | null) =>
  stamp && Number.isFinite(Date.parse(stamp)) ? todayBrt(Date.parse(stamp)) : null;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function capacity(id: string, date: string, data: PlanningData, factor: number) {
  const rules = data.calendars.filter(
    (c) => c.resource_id === id && c.valid_from <= date && (!c.valid_to || c.valid_to >= date),
  );
  if (!rules.length) return null;
  const shifts = new Map<string, number>();
  for (const c of rules.filter((c) => c.weekday === new Date(date).getUTCDay())) {
    if (shifts.has(c.shift_id)) return null;
    shifts.set(c.shift_id, c.planned_minutes);
  }
  let extra = 0,
    reduction = 0;
  for (const x of data.exceptions.filter(
    (x) => x.exception_date === date && (!x.resource_id || x.resource_id === id),
  )) {
    if (x.kind === 'extra_shift') {
      if (x.minutes === null) return null;
      extra += x.minutes;
    } else if (x.shift_id) {
      const base = shifts.get(x.shift_id) ?? 0;
      shifts.set(x.shift_id, Math.max(0, base - (x.minutes ?? base)));
    } else reduction += x.minutes ?? Infinity;
  }
  const minutes = Math.max(0, sum([...shifts.values()]) - reduction) + extra;
  if (minutes > 1440) return null;
  return Math.min(1440, Math.round(minutes * factor));
}

// Horizonte em dias inteiros. A fila usa o tempo integral, sem inferir o saldo já executado.
export function planQueue(
  data: PlanningData,
  machines: Machine[],
  today: string,
  horizon: number,
  factor = 1,
  priority = '',
  restriction?: { resource: string; from: string; until: string },
) {
  const days = Array.from({ length: horizon }, (_, i) =>
    new Date(Date.parse(today) + i * 86400000).toISOString().slice(0, 10),
  );
  const resources = machines
    .filter((m) => m.active)
    .map((machine) => {
      const slots = days.map((d) => {
        const minutes = capacity(machine.id, d, data, factor);
        return minutes !== null &&
          restriction?.resource === machine.id &&
          d >= restriction.from &&
          d <= restriction.until
          ? 0
          : minutes;
      });
      const available = slots.includes(null) ? null : sum(slots as number[]);
      return { machine, available, slots, free: slots.map((n) => n ?? 0) };
    });
  const byId = new Map(resources.map((r) => [r.machine.id, r]));
  const rows = data.operations
    .filter((o) => ['F', 'P'].includes(o.status))
    .map((op) => ({
      op,
      start: day(op.scheduled_start),
      due: day(op.scheduled_end),
      resource: byId.get(op.resource_id ?? ''),
      minutes: Number(op.planned_minutes) > 0 ? Number(op.planned_minutes) : null,
      allocation: days.map(() => 0),
      end: null as string | null,
      reason: '',
      processed: false,
    }));
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = groups.get(row.op.order_number) ?? [];
    group.push(row);
    groups.set(row.op.order_number, group);
  }
  rows.sort(
    (a, b) =>
      Number(!!b.op.actual_start) - Number(!!a.op.actual_start) ||
      Number(b.op.order_number === priority) - Number(a.op.order_number === priority) ||
      (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31') ||
      Number(!a.due) - Number(!b.due) ||
      a.op.order_number.localeCompare(b.op.order_number, 'pt-BR', { numeric: true }),
  );
  const queue = [...rows];
  while (queue.length) {
    const index = queue.findIndex(
      (row) =>
        !groups
          .get(row.op.order_number)!
          .some(
            (other) =>
              !other.processed &&
              other.op.step_seq !== null &&
              row.op.step_seq !== null &&
              other.op.step_seq < row.op.step_seq,
          ),
    );
    const [row] = queue.splice(index, 1);
    row.processed = true;
    const { resource: r, op, minutes } = row;
    const group = groups.get(op.order_number)!;
    const predecessors = group.filter((other) => Number(other.op.step_seq) < Number(op.step_seq));
    if (!r) row.reason = 'Recurso não mapeado ou inativo';
    else if (!minutes) row.reason = 'Tempo previsto pendente';
    else if (r.available === null) row.reason = 'Calendário ausente ou inconsistente';
    else if (group.length > 1 && group.some((other) => other.op.step_seq === null))
      row.reason = 'Sequência incompleta';
    else if (predecessors.some((p) => !p.end)) row.reason = 'Aguarda etapa anterior';
    else {
      // Sem horário intradiário garantido, etapas sucessoras começam no próximo dia.
      const release = predecessors.reduce((i, p) => Math.max(i, days.indexOf(p.end!) + 1), 0);
      let left = minutes;
      for (let i = release; i < horizon && left > 0.000001; i++) {
        if (!r.free[i]) continue;
        const used = Math.min(r.free[i], left);
        row.allocation[i] = used;
        r.free[i] -= used;
        left -= used;
        if (left <= 0.000001) row.end = days[i];
      }
      if (!row.end) row.reason = 'Além do horizonte';
    }
  }
  const loads = resources.map(({ machine, available, slots }) => {
    const tasks = rows.filter((row) => row.resource?.machine.id === machine.id);
    const load = tasks.some((t) => t.minutes === null) ? null : sum(tasks.map((t) => t.minutes!));
    return {
      machine,
      slots,
      available,
      load,
      tasks,
      percent: available && load !== null ? (100 * load) / available : null,
      bottleneck: available !== null && load !== null && load > available,
    };
  });
  return { days, loads, rows };
}
