import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocateConcurrentMinutes } from './engine';
import { machineShiftWindows, opRateKgPerHour, splitShifts } from './extrusion';
import { analyzeOperators } from './operators';

// Turnos da extrusora aprovados em 02/12/2026 (fim exclusivo), sem intervalo
const SCHED = [
  { resource_id: 'res-101', code: 'T1', start_time: '06:00:00', end_time: '14:21:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
  { resource_id: 'res-101', code: 'T2', start_time: '14:21:00', end_time: '21:31:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
  { resource_id: 'res-101', code: 'T3', start_time: '21:31:00', end_time: '06:00:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
];
const T = (s: string) => Date.parse(`${s}-03:00`);
const iso = (s: string) => new Date(T(s)).toISOString();

test('meta da OP = kg planejado ÷ tempo previsto; valor incoerente ou ausente fica sem meta', () => {
  const ops = [
    { order_number: '11514', resource_id: 'res-101', resource_code: '101', step_code: '10', planned_weight_kg: 705, planned_minutes: 443, planned_quantity: 33732, status: 'F' },
    { order_number: '11402', resource_id: 'res-101', resource_code: '101', step_code: '10', planned_weight_kg: 570, planned_minutes: 3000000, planned_quantity: 1, status: 'E' },
    { order_number: '11543', resource_id: 'res-101', resource_code: '101', step_code: '10', planned_weight_kg: 420, planned_minutes: 0, planned_quantity: 1, status: 'F' },
  ];
  assert.equal(Math.round(opRateKgPerHour(ops, '11514', 'res-101')! * 10) / 10, 95.5);
  assert.equal(opRateKgPerHour(ops, '11402', 'res-101'), null); // ~0 kg/h: suspeito
  assert.equal(opRateKgPerHour(ops, '11543', 'res-101'), null); // sem tempo previsto
  assert.equal(opRateKgPerHour(ops, '11514', 'res-201'), null); // outra máquina
  assert.equal(opRateKgPerHour(ops, null, 'res-101'), null);
});

test('turnos da extrusora somam 24 h e o T3 passa da meia-noite', () => {
  const ws = machineShiftWindows(SCHED, 'res-101', T('2026-11-10T12:00:00'), T('2026-11-10T12:00:00')).filter((w) => w.date === '2026-11-10');
  assert.deepEqual(ws.map((w) => [w.code, w.net]), [['T1', 501], ['T2', 430], ['T3', 509]]);
  assert.equal(ws.reduce((s, w) => s + w.net, 0), 1440);
  const t3 = ws.find((w) => w.code === 'T3')!;
  assert.equal(new Date(t3.b).toISOString(), iso('2026-11-11T06:00:00'));
});

test('turno dividido entre dois operadores é repartido pelo tempo apontado; turno vazio não é de ninguém', () => {
  const ws = machineShiftWindows(SCHED, 'res-101', T('2026-11-10T12:00:00'), T('2026-11-10T12:00:00')).filter((w) => w.date === '2026-11-10');
  const iv = new Map<string, Array<[number, number]>>([
    ['ANA', [[T('2026-11-10T06:00:00'), T('2026-11-10T11:00:00')]]], // 300 min no T1
    ['BIA', [[T('2026-11-10T11:00:00'), T('2026-11-10T14:21:00')]]], // 201 min no T1
  ]);
  const out = splitShifts(ws, iv);
  const ana = out.get('ANA')!;
  const bia = out.get('BIA')!;
  assert.equal(ana.length, 1);
  assert.equal(Math.round(ana[0].credited), 300);
  assert.equal(Math.round(bia[0].credited), 201);
  // a soma nunca passa do turno; T2 e T3 sem apontamento não aparecem para ninguém
  assert.equal(Math.round(ana[0].credited + bia[0].credited), 501);
  assert.ok(![...out.values()].flat().some((c) => c.code !== 'T1'));
});

test('IEO na extrusora: meta da OP, turno repartido e setup dentro da qualidade (mostrado à parte)', () => {
  const ev = (id: string, op: string, a: string, b: string, kg: number, name: string) => ({
    id, resource_id: 'res-101', step_id: null, product_id: 'p1', shift_id: null, operator_id: null, order_id: op,
    production_date: a.slice(0, 10), started_at: iso(a), ended_at: iso(b), worked_minutes: null, quantity: kg * 40, unit: 'mt',
    badgeVerified: true, net_weight_kg: kg, source: 'iniflex_api', operator_name: name,
  });
  const events = [
    // ANA: 5 h com meta de 100 kg/h produzindo 400 kg → desempenho 80%
    ev('e1', 'o1', '2026-11-10T06:00:00', '2026-11-10T11:00:00', 400, 'ANA'),
    // BIA: 3 h21 na OP sem meta (fora do desempenho) — divide o T1 com ANA
    ev('e2', 'o2', '2026-11-10T11:00:00', '2026-11-10T14:21:00', 200, 'BIA'),
  ];
  const losses = [
    { id: 'l1', resource_id: 'res-101', production_date: '2026-11-10', quantity: 0, unit: 'mt', weight_kg: 8, reason_id: 'lr-proc', reason_text: null, source: 'iniflex_api', created_at: '', evidence:'matched', machine_operator_name: 'ANA' },
    { id: 'l2', resource_id: 'res-101', production_date: '2026-11-10', quantity: 0, unit: 'mt', weight_kg: 30, reason_id: 'lr-setup', reason_text: null, source: 'iniflex_api', created_at: '', evidence:'matched', machine_operator_name: 'ANA' },
  ];
  const r = analyzeOperators(events as any, losses as any, {
    standards: [], shifts: [], products: [{ id: 'p1', name: 'Filme' }],
    resources: [{ id: 'res-101', code: '101', name: 'Extrusora', sector_id: 's', line_id: null, active: true }],
    lossReasons: [{ id: 'lr-proc', name: 'PROBLEMAS DURANTE O PROCESSO', category: null, counts_for_operator: true }, { id: 'lr-setup', name: 'SET UP INICIAL OP', category: null, counts_for_operator: false }],
    orders: [{ id: 'o1', order_number: '1' }, { id: 'o2', order_number: '2' }],
    orderOperations: [{ order_number: '1', resource_id: 'res-101', resource_code: '101', step_code: '10', planned_weight_kg: 500, planned_minutes: 300, planned_quantity: 1, status: 'E' }],
    operatorShifts: SCHED,
  });
  const ana = r.ranking.find((x) => x.name === 'ANA')!;
  const bia = r.ranking.find((x) => x.name === 'BIA')!;
  assert.equal(ana.performancePercent, 80); // 400 kg ÷ 100 kg/h = 240 min-meta ÷ 300 min
  assert.equal(ana.shiftMinutes, 300); // parte dela no T1 (não o turno inteiro)
  assert.equal(ana.utilizationPercent, 100);
  assert.equal(ana.lossKg, 38); // processo (8) + setup (30): todas entram na qualidade
  assert.equal(ana.setupLossKg, 30); // setup mostrado à parte
  assert.equal(ana.qualityPercent, 90.5); // (400 − 38) ÷ 400
  assert.equal(ana.efficiencyIndexPercent, 72.4); // 80% × 100% × 90,5%
  assert.equal(ana.targetKgPerHour, 100); // meta da OP dele
  assert.equal(ana.kgPerHour, 80);
  assert.equal(bia.performancePercent, null); // OP sem meta: sem desempenho, sem valor inventado
  assert.equal(bia.shiftMinutes, 201);
  assert.equal(ana.shiftMinutes + bia.shiftMinutes, 501); // a equipe não passa do turno
  const det = r.detail('ANA')!;
  assert.deepEqual(det.losses.map((l) => [l.kg, l.isSetup]).sort(), [[30, true], [8, false]]);
  assert.equal(det.items[0].unit, 'kg');
  assert.equal(det.items[0].targetPerHour, 100);
});

test('máquina sem turnos do operador continua com o método antigo (turno inteiro ≥ 60 min, padrão de ciclo)', () => {
  const events = [{
    id: 'x1', resource_id: 'res-501', step_id: null, product_id: 'p1', shift_id: null, operator_id: null, order_id: null,
    production_date: '2026-11-10', started_at: iso('2026-11-10T06:00:00'), ended_at: iso('2026-11-10T08:00:00'), worked_minutes: 120,
    quantity: 10, unit: 'mil', net_weight_kg: 50, source: 'iniflex_api', operator_name: 'CAIO',
  }];
  const r = analyzeOperators(events as any, [], {
    standards: [{ resource_id: 'res-501', product_id: 'p1', step_id: null, standard_type: 'rate_per_hour', value: 10, unit: 'mil', valid_from: '2026-10-01', valid_to: null, source: 'Engenharia' }],
    shifts: [{ id: 's1', code: 'T1', name: 'T1', start_time: '06:00:00', end_time: '14:00:00', break_minutes: 60 }],
    products: [], resources: [{ id: 'res-501', code: '501', name: 'CS', sector_id: 's', line_id: null, active: true }],
    lossReasons: [], operatorShifts: SCHED,
  });
  const c = r.ranking[0];
  assert.equal(c.shiftMinutes, 420); // turno inteiro líquido, como antes
  assert.equal(c.performancePercent, 50); // 10 mil ÷ 10 mil/h = 60 min-meta ÷ 120 min
});

test('06/10/2026: 2 OPs simultâneas (11391, 11392) em 03:35-05:50 BRT (T3 = 135 min) rateiam tempo sem duplicar', () => {
  const ev = (id: string, op: string, prod: string, kg: number) => ({
    id, resource_id: 'res-101', step_id: null, product_id: prod, shift_id: null, operator_id: null, order_id: op,
    production_date: '2026-10-06', started_at: iso('2026-10-06T03:35:00'), ended_at: iso('2026-10-06T05:50:00'),
    worked_minutes: 135, quantity: kg * 40, unit: 'mt', badgeVerified: true, net_weight_kg: kg, source: 'iniflex_api', operator_name: 'OPERADOR A',
  });
  const events = [ev('e1', 'o1', 'p1', 110), ev('e2', 'o2', 'p2', 73)];
  const r = analyzeOperators(events as any, [], {
    standards: [], shifts: [], products: [{ id: 'p1', name: 'Prod 11391' }, { id: 'p2', name: 'Prod 11392' }],
    resources: [{ id: 'res-101', code: '101', name: 'Extrusora', sector_id: 's', line_id: null, active: true }],
    lossReasons: [],
    orders: [{ id: 'o1', order_number: '11391' }, { id: 'o2', order_number: '11392' }],
    orderOperations: [
      { order_number: '11391', resource_id: 'res-101', resource_code: '101', step_code: '10', planned_weight_kg: 110, planned_minutes: 81, planned_quantity: 1, status: 'E' },
      { order_number: '11392', resource_id: 'res-101', resource_code: '101', step_code: '10', planned_weight_kg: 73, planned_minutes: 54, planned_quantity: 1, status: 'E' },
    ],
    operatorShifts: SCHED,
  });
  const op = r.ranking[0];
  assert.equal(op.workedMinutes, 135);
  assert.equal(op.shiftMinutes, 509); // T3 de 05/10 (21:31-06:00)
  const det = r.detail('OPERADOR A')!;
  assert.equal(det.shifts.length, 1);
  assert.equal(det.shifts[0].date, '2026-10-05');
  assert.equal(det.shifts[0].shiftCode, 'T3');
  assert.equal(det.shifts[0].workedMinutes, 135);
  assert.equal(det.items.reduce((s, i) => s + i.spentMinutes, 0), 135);
});

test('27/10/2026: 4 OPs simultâneas (11452-11455) em 11:00-15:50 BRT (T1 = 201 min, T2 = 89 min, total = 290 min)', () => {
  const ops = [
    { id: 'e1', orderId: 'o1', num: '11452', prod: 'p1', kg: 77.9 },
    { id: 'e2', orderId: 'o2', num: '11453', prod: 'p2', kg: 78.4 },
    { id: 'e3', orderId: 'o3', num: '11454', prod: 'p3', kg: 77.9 },
    { id: 'e4', orderId: 'o4', num: '11455', prod: 'p4', kg: 78.4 },
  ];
  const events = ops.map((o) => ({
    id: o.id, resource_id: 'res-101', step_id: null, product_id: o.prod, shift_id: null, operator_id: null, order_id: o.orderId,
    production_date: '2026-10-27', started_at: iso('2026-10-27T11:00:00'), ended_at: iso('2026-10-27T15:50:00'),
    worked_minutes: 290, quantity: o.kg * 20, unit: 'mt', net_weight_kg: o.kg, source: 'iniflex_api', operator_name: 'OPERADOR B',
  }));
  const r = analyzeOperators(events as any, [], {
    standards: [], shifts: [],
    products: ops.map((o) => ({ id: o.prod, name: `Prod ${o.num}` })),
    resources: [{ id: 'res-101', code: '101', name: 'Extrusora', sector_id: 's', line_id: null, active: true }],
    lossReasons: [],
    orders: ops.map((o) => ({ id: o.orderId, order_number: o.num })),
    orderOperations: ops.map((o) => ({
      order_number: o.num, resource_id: 'res-101', resource_code: '101', step_code: '10',
      planned_weight_kg: o.kg, planned_minutes: 150, planned_quantity: 1, status: 'E',
    })),
    operatorShifts: SCHED,
  });
  const op = r.ranking[0];
  assert.equal(op.workedMinutes, 290);
  const det = r.detail('OPERADOR B')!;
  assert.deepEqual(det.shifts.map((s) => [s.shiftCode, s.workedMinutes]), [['T1', 201], ['T2', 89]]);
  const sumSpent = det.items.reduce((s, i) => s + i.spentMinutes, 0);
  assert.ok(Math.abs(sumSpent - 290) <= 2, `esperado ~290 min, obtido ${sumSpent}`);
});

test('30/11/2026: 4 OPs simultâneas (11536-11539) Lucas Souza Rocha em 14:20-18:50 BRT (T1 = 1 min, T2 = 269 min)', () => {
  const ops = [
    { id: 'e1', orderId: 'o1', num: '11536', prod: 'p1', kg: 80.0 },
    { id: 'e2', orderId: 'o2', num: '11537', prod: 'p2', kg: 79.8 },
    { id: 'e3', orderId: 'o3', num: '11538', prod: 'p3', kg: 80.0 },
    { id: 'e4', orderId: 'o4', num: '11539', prod: 'p4', kg: 80.8 },
  ];
  const events = ops.map((o) => ({
    id: o.id, resource_id: 'res-101', step_id: null, product_id: o.prod, shift_id: null, operator_id: null, order_id: o.orderId,
    production_date: '2026-11-30', started_at: iso('2026-11-30T14:20:00'), ended_at: iso('2026-11-30T18:50:00'),
    worked_minutes: 270, quantity: o.kg, unit: 'kg', net_weight_kg: o.kg, source: 'iniflex_api', operator_name: 'LUCAS SOUZA ROCHA',
  }));
  const r = analyzeOperators(events as any, [], {
    standards: [], shifts: [],
    products: ops.map((o) => ({ id: o.prod, name: `Prod ${o.num}` })),
    resources: [{ id: 'res-101', code: '101', name: 'Extrusora', sector_id: 's', line_id: null, active: true }],
    lossReasons: [],
    orders: ops.map((o) => ({ id: o.orderId, order_number: o.num })),
    orderOperations: ops.map((o) => ({
      order_number: o.num, resource_id: 'res-101', resource_code: '101', step_code: '10',
      planned_weight_kg: 120, planned_minutes: 270, planned_quantity: 120, status: 'E',
    })),
    operatorShifts: SCHED,
  });
  const op = r.ranking[0];
  assert.equal(op.workedMinutes, 270);
  const det = r.detail('LUCAS SOUZA ROCHA')!;
  assert.deepEqual(det.shifts.map((s) => [s.shiftCode, s.workedMinutes]), [['T1', 1], ['T2', 269]]);
  // Sem a correção, somava 1080 min; com rateio, soma ~270 min (tolerância apenas de Math.round por item)
  const sumSpent = det.items.reduce((s, i) => s + i.spentMinutes, 0);
  assert.ok(Math.abs(sumSpent - 270) <= 2, `esperado ~270 min, obtido ${sumSpent}`);
});

test('fallback de rateio: padrão inválido usa peso líquido quando disponível e igualitário quando ausente', () => {
  const a = T('2026-11-30T14:20:00');
  const b = T('2026-11-30T18:50:00'); // 270 min
  const byWeight = allocateConcurrentMinutes([
    { id: 'x1', resourceId: 'res-101', startMs: a, endMs: b, stdMinutes: 100, weightKg: 180 },
    { id: 'x2', resourceId: 'res-101', startMs: a, endMs: b, stdMinutes: null, weightKg: 90 },
  ]);
  assert.equal(byWeight.get('x1')!.allocationMethod, 'weight_proportional');
  assert.equal(Math.round(byWeight.get('x1')!.allocatedMinutes), 180);
  assert.equal(Math.round(byWeight.get('x2')!.allocatedMinutes), 90);

  const byEqual = allocateConcurrentMinutes([
    { id: 'y1', resourceId: 'res-101', startMs: a, endMs: b, stdMinutes: null, weightKg: null },
    { id: 'y2', resourceId: 'res-101', startMs: a, endMs: b, stdMinutes: null, weightKg: 90 },
  ]);
  assert.equal(byEqual.get('y1')!.allocationMethod, 'equal_split');
  assert.equal(byEqual.get('y1')!.allocatedMinutes, 135);
  assert.equal(byEqual.get('y2')!.allocatedMinutes, 135);
});

test('operador em duas máquinas no mesmo turno não duplica workedMinutes nem shiftMinutes', () => {
  const sched2 = [
    ...SCHED,
    { resource_id: 'res-102', code: 'T1', start_time: '06:00:00', end_time: '14:21:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
  ];
  const events = [
    {
      id: 'm1', resource_id: 'res-101', step_id: null, product_id: 'p1', shift_id: null, operator_id: null, order_id: 'o1',
      production_date: '2026-11-30', started_at: iso('2026-11-30T06:00:00'), ended_at: iso('2026-11-30T10:00:00'),
      worked_minutes: 240, quantity: 100, unit: 'kg', net_weight_kg: 100, source: 'iniflex_api', operator_name: 'MARCOS',
    },
    {
      id: 'm2', resource_id: 'res-102', step_id: null, product_id: 'p2', shift_id: null, operator_id: null, order_id: 'o2',
      production_date: '2026-11-30', started_at: iso('2026-11-30T06:00:00'), ended_at: iso('2026-11-30T10:00:00'),
      worked_minutes: 240, quantity: 100, unit: 'kg', net_weight_kg: 100, source: 'iniflex_api', operator_name: 'MARCOS',
    },
  ];
  const r = analyzeOperators(events as any, [], {
    standards: [], shifts: [], products: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }],
    resources: [
      { id: 'res-101', code: '101', name: 'Ext 1', sector_id: 's', line_id: null, active: true },
      { id: 'res-102', code: '102', name: 'Ext 2', sector_id: 's', line_id: null, active: true },
    ],
    lossReasons: [],
    orders: [{ id: 'o1', order_number: '1' }, { id: 'o2', order_number: '2' }],
    orderOperations: [],
    operatorShifts: sched2,
  });
  const op = r.ranking[0];
  assert.equal(op.workedMinutes, 240);
  assert.equal(op.shiftMinutes, 501); // nunca 1002
});
