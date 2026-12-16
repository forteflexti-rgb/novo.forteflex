import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pareto, topWithOthers } from './pareto';
import { analyzeOrders } from './orders';

test('Pareto: ordena, acumula, marca a classe A (até cruzar 80%) e junta causas repetidas', () => {
  const r = pareto([
    { key: 'a', label: 'Setup inicial', value: 50 },
    { key: 'b', label: 'Processo', value: 30 },
    { key: 'a', label: 'Setup inicial', value: 10 },
    { key: 'c', label: 'Manutenção', value: 6 },
    { key: 'x', label: 'Sem motivo informado', value: 4, unidentified: true },
    { key: 'z', label: 'Zero', value: 0 },
  ]);
  assert.equal(r.total, 100);
  assert.deepEqual(r.rows.map((x) => x.key), ['a', 'b', 'c', 'x']);
  assert.equal(r.rows[0].count, 2);
  assert.deepEqual(r.rows.map((x) => x.cumulativePct), [60, 90, 96, 100]);
  assert.deepEqual(r.rows.map((x) => x.classA), [true, true, false, false]); // "b" cruza os 80%
  assert.equal(r.unidentifiedPct, 4);
  const top = topWithOthers(r, 2);
  assert.equal(top.length, 3);
  assert.equal(top[2].value, 10);
  assert.equal(top[2].label, 'Demais (2)');
  assert.deepEqual(pareto([]).rows, []);
});

test('OP com duas etapas (caso real 11431): planejado × produzido por etapa, sem somar etapas', () => {
  const r = analyzeOrders({
    orders: [{ id: 'op1', order_number: '11431', product_id: 'p', iniflex_status: 'P', planned_weight_kg: 1555.092, due_date: '2026-12-01' }],
    operations: [
      { order_number: '11431', step_seq: 1, step_code: '10', resource_id: 'r101', resource_code: '101', planned_weight_kg: 1555.092, planned_minutes: 933, status: 'E', status_label: 'Produção Encerrada', actual_end: '2026-12-01' },
      { order_number: '11431', step_seq: 3, step_code: '50', resource_id: 'r502', resource_code: '502', planned_weight_kg: 1555.092, planned_minutes: 1217, status: 'F', status_label: 'em Fila de Producão', actual_end: null },
    ],
    events: [
      { order_id: 'op1', resource_id: 'r101', production_date: '2026-11-30', net_weight_kg: 1000, worked_minutes: 400 },
      { order_id: 'op1', resource_id: 'r101', production_date: '2026-12-01', net_weight_kg: 570.1, worked_minutes: 260 },
    ],
    losses: [{ order_id: 'op1', resource_id: 'r101', production_date: '2026-12-01', weight_kg: 20 }],
    resourceCode: (id) => (id ?? '?').replace('r', ''),
    period: { startDate: '2026-12-01', endDate: '2026-12-03' },
    today: '2026-12-03',
  });
  const o = r.orders[0];
  assert.equal(o.steps.length, 2);
  assert.equal(o.steps[0].producedKg, 1570.1);
  assert.ok(Math.abs(o.steps[0].progressPct! - 100.963) < 0.01);
  assert.equal(o.steps[1].producedKg, 0);
  assert.equal(o.steps[1].progressPct, 0);
  assert.equal(o.firstStep?.resourceCode, '101');
  assert.equal(o.situation, 'em_producao');
  assert.equal(o.late, true); // prazo 01/12, etapa 502 ainda em fila
  assert.equal(o.stepsDone, 1);
  assert.equal(o.stepsTotal, 2);
  assert.equal(o.producedInPeriodKg, 570.1); // só 01/12 entra no período
  assert.equal(o.lossKg, 20);
  assert.equal(r.counts.late, 1);
  assert.equal(r.counts.em_producao, 1);
});

test('OP: apontamento fora do roteiro vira etapa sinalizada; todas encerradas = encerrada e não atrasa', () => {
  const r = analyzeOrders({
    orders: [{ id: 'op2', order_number: '2', product_id: null, iniflex_status: 'E', planned_weight_kg: 100, due_date: '2026-11-01' }],
    operations: [{ order_number: '2', step_seq: 1, step_code: '10', resource_id: 'a', resource_code: 'A', planned_weight_kg: 100, planned_minutes: 60, status: 'E', status_label: null, actual_end: null }],
    events: [
      { order_id: 'op2', resource_id: 'a', production_date: '2026-10-30', net_weight_kg: 90 },
      { order_id: 'op2', resource_id: 'b', production_date: '2026-10-31', net_weight_kg: 50 },
    ],
    losses: [],
    resourceCode: (id) => String(id).toUpperCase(),
    period: { startDate: '2026-10-01', endDate: '2026-10-31' },
    today: '2026-12-03',
  });
  const o = r.orders[0];
  assert.equal(o.situation, 'encerrada');
  assert.equal(o.late, false);
  assert.equal(o.steps[1].offRoute, true);
  assert.equal(o.steps[1].progressPct, null); // sem planejado: não inventa percentual
  assert.equal(o.stepsTotal, 1);
});

import { compareMetric, planAdherence, previousPeriod, queueLoad, weakestComponent } from './board';

test('Diretoria: período anterior de mesmo tamanho e variação', () => {
  assert.deepEqual(previousPeriod({ startDate: '2026-11-01', endDate: '2026-11-15' }), { startDate: '2026-10-17', endDate: '2026-10-31' });
  assert.deepEqual(previousPeriod({ startDate: '2026-11-01', endDate: '2026-11-30' }), { startDate: '2026-10-02', endDate: '2026-10-31' });
  assert.deepEqual(compareMetric(60, 50), { current: 60, previous: 50, diff: 10, relPct: 20 });
  assert.equal(compareMetric(60, null).diff, null);
  assert.equal(compareMetric(5, 0).relPct, null); // não divide por zero
});

test('Diretoria: aderência ao programado (término no período) e carga em fila', () => {
  const ops = [
    { order_number: '1', resource_id: 'a', resource_code: '101', planned_weight_kg: 100, planned_minutes: 60, status: 'E', scheduled_end: '2026-11-10T20:00:00Z', actual_end: '2026-11-10T18:00:00Z' }, // no prazo
    { order_number: '2', resource_id: 'a', resource_code: '101', planned_weight_kg: 50, planned_minutes: 120, status: 'E', scheduled_end: '2026-11-10T20:00:00Z', actual_end: '2026-11-12T10:00:00Z' }, // atrasou
    { order_number: '3', resource_id: 'a', resource_code: '101', planned_weight_kg: 70, planned_minutes: 90, status: 'F', scheduled_end: '2026-11-20T20:00:00Z', actual_end: null }, // não terminou
    { order_number: '4', resource_id: 'b', resource_code: '502', planned_weight_kg: 10, planned_minutes: 0, status: 'P', scheduled_end: '2026-12-20T20:00:00Z', actual_end: null }, // fora do período
  ];
  const r = planAdherence(ops, { startDate: '2026-11-01', endDate: '2026-11-30' });
  assert.equal(r.total.scheduled, 3);
  assert.equal(r.total.done, 2);
  assert.equal(r.total.onTime, 1);
  assert.equal(r.total.late, 2);
  assert.ok(Math.abs(r.total.onTimePct! - 33.333) < 0.01);
  assert.equal(r.rows.length, 1);
  const q = queueLoad(ops);
  assert.deepEqual(q.map((x) => [x.resourceCode, x.operations, x.hours, x.withoutTime]), [['101', 1, 1.5, 0], ['502', 1, 0, 1]]);
  assert.equal(weakestComponent({ availabilityPercent: 80, performancePercent: 60, qualityPercent: null }), 'Desempenho');
  assert.equal(weakestComponent({ availabilityPercent: null, performancePercent: null, qualityPercent: null }), null);
});

import {portfolio} from './board';
test('carteira conta cada OP uma vez e exige encerramento de todas as etapas',()=>{
 const base={order_number:'1',customer_name:null,due_date:'2026-12-10'};
 const ops=[{order_number:'1',status:'E',actual_end:'2026-12-11T02:00:00Z'},{order_number:'1',status:'P',actual_end:null}];
 const check=()=>portfolio([base],ops,'2026-12-11');
 assert.equal(check().length,1);
 assert.equal(check()[0].late,true);
 ops[1].status='E';
 assert.equal(check()[0].timing,'Conferir encerramento');
 ops[1].actual_end='2026-12-11T02:30:00Z';
 assert.equal(check()[0].timing,'Produção no prazo');
 assert.equal(portfolio([base],[],'2026-12-11')[0].late,false);
});
