import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planQueue, type Operation, type PlanningData } from './aps';
const machines = ['101', '201'].map((id) => ({ id, code: id, name: id, active: true }));
const today = '2026-12-14';
const op = (n: string, minutes: number | null, seq = 1, id = '101'): Operation => ({
  order_number: n,
  resource_id: id,
  resource_code: id,
  step_code: String(seq),
  step_seq: seq,
  actual_start: null,
  scheduled_start: null,
  scheduled_end: '2026-12-16T01:00:00Z',
  status: 'F',
  planned_minutes: minutes,
});
function data(...operations: Operation[]): PlanningData {
  return {
    operations,
    exceptions: [],
    calendars: machines.flatMap((m) =>
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        resource_id: m.id,
        weekday,
        shift_id: 'a',
        planned_minutes: 1440,
        valid_from: today,
        valid_to: null,
      })),
    ),
  };
}
test('APS distingue 75% de 150% de carga sem alterar a fila', () => {
  const input = data(op('1', 3600), op('2', 1800));
  const snapshot = structuredClone(input);
  const base = planQueue(input, machines, today, 5).loads[0];
  assert.equal(base.load, 5400);
  assert.equal(base.available, 7200);
  assert.equal(base.percent, 75);
  const sim = planQueue(input, machines, today, 5, 0.5).loads[0];
  assert.equal(sim.percent, 150);
  assert.ok(sim.bottleneck);
  assert.equal(sim.tasks[1].end, null);
  assert.deepEqual(input, snapshot);
});
test('feriado, redução por turno, hora extra e prazo de Brasília', () => {
  const input = data(op('1', 1440));
  input.exceptions.push(
    { exception_date: today, resource_id: null, shift_id: null, minutes: null, kind: 'holiday' },
    { exception_date: '2026-12-15', resource_id: '101', shift_id: 'a', minutes: 120, kind: 'planned_stop' },
    { exception_date: '2026-12-15', resource_id: '101', shift_id: null, minutes: 60, kind: 'extra_shift' },
  );
  const row = planQueue(input, machines, today, 3).rows[0];
  assert.deepEqual(row.allocation, [0, 1380, 60]);
  assert.equal(row.due, '2026-12-15');
  assert.equal(row.end, '2026-12-16');
});
test('prioridade muda a fila preservando precedência entre recursos', () => {
  const input = data(op('1', 1440), op('2', 1440), op('2', 60, 2, '201'));
  const plan = planQueue(input, machines, today, 3, 1, '2');
  assert.equal(plan.rows[0].op.order_number, '2');
  assert.equal(plan.loads[1].tasks[0].end, '2026-12-15');
  assert.equal(plan.loads[0].tasks[1].end, '2026-12-15');
});
test('tempo ausente bloqueia etapa seguinte e impede carga fictícia', () => {
  const plan = planQueue(data(op('1', null), op('1', 30, 2, '201'), op('3', 30, 1, '404')), machines, today, 3);
  assert.equal(plan.loads[0].load, null);
  assert.equal(plan.loads[1].tasks[0].reason, 'Aguarda etapa anterior');
  assert.equal(plan.rows[2].resource, undefined);
});
test('calendário vencido ou duplicado não oferece capacidade', () => {
  const input = data(op('1', 30));
  input.calendars.push(input.calendars[1]);
  assert.equal(planQueue(input, machines, today, 3).loads[0].available, null);
  input.calendars = [];
  assert.equal(planQueue(input, machines, today, 3).rows[0].end, null);
});

test('uma etapa futura não bloqueia a capacidade livre de hoje', () => {
  const input = data(op('1', 60), op('1', 60, 2, '201'), op('2', 1440, 1, '201'));
  const plan = planQueue(input, machines, today, 3);
  assert.equal(plan.loads[1].tasks[0].end, '2026-12-15');
  assert.equal(plan.loads[1].tasks[1].end, today);
});
