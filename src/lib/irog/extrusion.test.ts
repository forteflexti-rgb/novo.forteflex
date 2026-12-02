import { test } from 'node:test';
import assert from 'node:assert/strict';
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
    net_weight_kg: kg, source: 'iniflex_api', operator_name: name,
  });
  const events = [
    // ANA: 5 h com meta de 100 kg/h produzindo 400 kg → desempenho 80%
    ev('e1', 'o1', '2026-11-10T06:00:00', '2026-11-10T11:00:00', 400, 'ANA'),
    // BIA: 3 h21 na OP sem meta (fora do desempenho) — divide o T1 com ANA
    ev('e2', 'o2', '2026-11-10T11:00:00', '2026-11-10T14:21:00', 200, 'BIA'),
  ];
  const losses = [
    { id: 'l1', resource_id: 'res-101', production_date: '2026-11-10', quantity: 0, unit: 'mt', weight_kg: 8, reason_id: 'lr-proc', reason_text: null, source: 'iniflex_api', created_at: '', machine_operator_name: 'ANA' },
    { id: 'l2', resource_id: 'res-101', production_date: '2026-11-10', quantity: 0, unit: 'mt', weight_kg: 30, reason_id: 'lr-setup', reason_text: null, source: 'iniflex_api', created_at: '', machine_operator_name: 'ANA' },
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
