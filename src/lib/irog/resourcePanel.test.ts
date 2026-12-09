import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildResourcePanel, type PanelOrderDetail } from './resourcePanel.ts';

const close = (a: number | null, b: number, tol = 0.002) => assert.ok(a !== null && Math.abs(a - b) < tol, `${a} ≠ ${b}`);
const iso = (d: string, t: string) => new Date(`${d}T${t}:00-03:00`).toISOString();

// Caso real (sem nomes): extrusora no T1 de 08/12/2026, turnos 06:00–14:21 · 14:21–21:31 · 21:31–06:00
const ev = (id: string, op: string, a: string, b: string, kg: number, who: string, d = '2026-12-08') => ({
  id, resource_id: 'r1', step_id: null, product_id: 'p1', shift_id: null, operator_id: null, order_id: op,
  production_date: d, started_at: iso(d, a), ended_at: iso(b < a ? '2026-12-09' : d, b), worked_minutes: null,
  quantity: kg * 30, unit: 'mt', net_weight_kg: kg, source: 'iniflex_api', operator_name: who,
});
const data: any = {
  sectors: [], lines: [], shifts: [], products: [{ id: 'p1', name: 'Bobina' }],
  resources: [{ id: 'r1', code: '101', name: '101 - EXTRUSORA', sector_id: 's', line_id: null, active: true }],
  events: [
    ev('e1', 'o68', '05:35', '08:10', 166.75, 'A'),
    ev('e2', 'o67', '08:10', '11:00', 189.2, 'A'),
    ev('e3', 'o69', '11:00', '11:50', 62.5, 'A'),
    ev('e4', 'o69', '11:50', '20:15', 500.4, 'B'),
  ],
  losses: [{ id: 'l1', resource_id: 'r1', production_date: '2026-12-08', quantity: null, unit: 'kg', weight_kg: 80.5, reason_id: 'setup', reason_text: null, source: 'iniflex_api', created_at: '', machine_operator_name: null }],
  downtime: [], calendars: [], exceptions: [], standards: [], downtimeReasons: [], goals: [],
  lossReasons: [{ id: 'setup', name: 'SET UP', category: null, counts_for_operator: false }],
  orders: [{ id: 'o67', order_number: '11567' }, { id: 'o68', order_number: '11568' }, { id: 'o69', order_number: '11569' }],
  orderOperations: [
    { order_number: '11567', resource_id: 'r1', resource_code: '101', step_code: '10', planned_weight_kg: 340, planned_minutes: 342, planned_quantity: null, status: 'E' },
    { order_number: '11568', resource_id: 'r1', resource_code: '101', step_code: '10', planned_weight_kg: 340, planned_minutes: 247, planned_quantity: null, status: 'E' },
    { order_number: '11569', resource_id: 'r1', resource_code: '101', step_code: '10', planned_weight_kg: 570, planned_minutes: 302, planned_quantity: null, status: 'P' },
  ],
  operatorShifts: [
    { resource_id: 'r1', code: 'T1', start_time: '06:00', end_time: '14:21', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
    { resource_id: 'r1', code: 'T2', start_time: '14:21', end_time: '21:31', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
    { resource_id: 'r1', code: 'T3', start_time: '21:31', end_time: '06:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
  ],
};
const order: PanelOrderDetail = {
  order_number: '11569', product_name: 'Bobina', due_date: '2026-12-18', planned_quantity: 20502.9, planned_weight_kg: 570, planned_minutes: 302,
  scheduled_start: null, scheduled_end: null, actual_start: iso('2026-12-08', '11:00'), actual_end: iso('2026-12-08', '20:15'), status: 'P', status_label: null,
  produced_quantity: 0, produced_kg: 562.9, loss_kg: 15.9, unit: 'mt',
};
const NOW = Date.parse(iso('2026-12-08', '22:00'));

test('turno encerrado: disponibilidade, desempenho pela meta da OP com kg proporcional ao tempo, qualidade do dia', () => {
  const p = buildResourcePanel(data, [order], 'r1', { shiftKey: 'r1|2026-12-08|T1', nowMs: NOW })!;
  assert.equal(p.shift.code, 'T1');
  assert.equal(p.shift.running, false);
  assert.equal(Math.round(p.workedMinutes), 501);
  close(p.availability, 1);
  // 11568: 166,75 × 130/155 = 139,85 kg a 82,59 kg/h · 11567: 189,2 a 59,65 · 11569: 62,5 + 500,4 × 151/505 a 113,25
  close(p.performance, 0.807);
  close(p.quality, (1 - 80.5 / 918.85));
  assert.equal(p.slices.length, 4);
  assert.deepEqual(p.operators.map((o) => o.name), ['A', 'B']);
  assert.equal(p.order?.detail.order_number, '11569');
  assert.ok(p.warnings.some((w) => w.includes('sem o operador')));
});

test('turno em andamento sem apontamento encerrado: aguarda dados (não vira 0%) e avisa', () => {
  const p = buildResourcePanel(data, [order], 'r1', { nowMs: Date.parse(iso('2026-12-09', '10:00')) })!;
  assert.equal(p.shift.key, 'r1|2026-12-09|T1');
  assert.equal(p.shift.running, true);
  assert.equal(p.shift.waitingData, true);
  assert.equal(p.shift.elapsedMinutes, 0);
  assert.equal(p.availability, null);
  assert.equal(p.performance, null);
  assert.ok(p.warnings.some((w) => w.includes('Nenhum apontamento encerrado')));
});

test('turno em andamento: mede só até o último apontamento encerrado', () => {
  // 08/12 às 13:00: o apontamento de 11:50–20:15 ainda está aberto no Iniflex (não chegou)
  const open = { ...data, events: data.events.slice(0, 3) };
  const p = buildResourcePanel(open, [order], 'r1', { nowMs: Date.parse(iso('2026-12-08', '13:00')) })!;
  assert.equal(p.shift.running, true);
  assert.equal(Math.round(p.shift.elapsedMinutes), 350); // 06:00–11:50
  close(p.availability, 1);
});

test('apontamento aberto no Iniflex (OP com início e sem fim): ativo desde o início, OP em andamento, fora dos indicadores', () => {
  const aberta: PanelOrderDetail = { ...order, order_number: '11515', actual_start: iso('2026-12-09', '11:26'), actual_end: null, produced_kg: 0 };
  const p = buildResourcePanel(data, [order, aberta], 'r1', { nowMs: Date.parse(iso('2026-12-09', '12:00')) })!;
  assert.equal(p.live?.orderNumber, '11515');
  assert.equal(p.live?.sinceMs, Date.parse(iso('2026-12-09', '11:26')));
  assert.equal(p.order?.role, 'running');
  assert.equal(p.order?.detail.order_number, '11515');
  assert.equal(p.availability, null); // ainda sem apontamento encerrado no turno
  assert.ok(p.warnings.some((w) => w.includes('em produção desde 11:26')));
  // aberto há mais de 24 h: não é ao vivo, vira aviso de apontamento esquecido
  const velha = { ...aberta, actual_start: iso('2026-12-08', '05:00') };
  const q = buildResourcePanel(data, [order, velha], 'r1', { nowMs: Date.parse(iso('2026-12-09', '12:00')) })!;
  assert.equal(q.live, null);
  assert.ok(q.warnings.some((w) => w.includes('esquecido')));
  // turno encerrado: nunca ao vivo
  const r = buildResourcePanel(data, [order, aberta], 'r1', { shiftKey: 'r1|2026-12-08|T1', nowMs: Date.parse(iso('2026-12-09', '12:00')) })!;
  assert.equal(r.live, null);
});

test('OP 11515 (09/12): Ativo conta do fim do último apontamento da OP, e a média usa as horas apontadas', () => {
  // Iniflex: início da OP 11:26 e sem fim; apontamentos 06:40–09:50 e 09:50–12:30 (440,1 kg em 5h50)
  const aberta: PanelOrderDetail = {
    ...order, order_number: '11515', actual_start: iso('2026-12-09', '11:26'), actual_end: null,
    produced_kg: 440.1, first_record_at: iso('2026-12-09', '06:40'), last_record_at: iso('2026-12-09', '09:50'), recorded_minutes: 350,
  };
  const p = buildResourcePanel(data, [order, aberta], 'r1', { nowMs: Date.parse(iso('2026-12-09', '11:40')) })!;
  assert.equal(p.live?.sinceMs, Date.parse(iso('2026-12-09', '09:50')));
  close(p.order?.realKgPerHour ?? 0, 440.1 / (350 / 60));
});
