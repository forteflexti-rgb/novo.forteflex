import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIrogOverview, type IrogSourceData } from './overview.ts';

// Cenário fictício, só para o teste: 1 recurso, 1 turno de 480 min de seg a sex, 60 kg/h.
const base = (): IrogSourceData => ({
  sectors: [{ id: 's1', code: 'EXT', name: 'Extrusão' }],
  lines: [{ id: 'l1', code: 'L1', name: 'Linha 1', sector_id: 's1' }],
  shifts: [{ id: 't1', name: '1º Turno' }],
  products: [{ id: 'p1', name: 'Filme' }],
  resources: [{ id: 'r1', code: '101', name: 'Extrusora', sector_id: 's1', line_id: 'l1', active: true }],
  events: [
    {
      badgeVerified:true, id: 'e1', resource_id: 'r1', step_id: null, product_id: 'p1', shift_id: 't1', operator_id: null, order_id: 'op',
      production_date: '2026-10-05', started_at: '2026-10-05T06:00:00-03:00', ended_at: '2026-10-05T10:00:00-03:00',
      worked_minutes: 240, quantity: 240, unit: 'kg', net_weight_kg: 240, source: 'iniflex_api',
    },
  ],
  losses: [],
  downtime: [],
  calendars: [1, 2, 3, 4, 5].map((w) => ({ resource_id: 'r1', weekday: w, shift_id: 't1', planned_minutes: 480, valid_from: '2026-01-01', valid_to: null })),
  exceptions: [],
  standards: [{ resource_id: 'r1', product_id: null, step_id: null, standard_type: 'rate_per_hour', value: 60, unit: 'kg', valid_from: '2026-01-01', valid_to: null }],
  downtimeReasons: [],
  lossReasons: [],
  operatorShifts: [
    { resource_id: 'r1', code: 'T1', start_time: '06:00:00', end_time: '14:00:00', break_minutes: 60, valid_from: '2026-01-01', valid_to: null },
    { resource_id: 'r1', code: 'T3', start_time: '22:00:00', end_time: '06:00:00', break_minutes: 60, valid_from: '2026-01-01', valid_to: null },
  ],
  orders: [{ id: 'op', order_number: '1' }],
  orderOperations: [{ order_number: '1', resource_id: 'r1', resource_code: '101', step_code: '10', planned_weight_kg: 60, planned_minutes: 60, planned_quantity: 60, status: null }],
  goals: [],
});

test('dia programado sem produção conta como tempo programado (disponibilidade zero naquele dia)', () => {
  // 05/10/2026 é segunda; 06/10 terça sem apontamento
  const ov = buildIrogOverview(base(), { startDate: '2026-10-05', endDate: '2026-10-06', includeDemo: true });
  const m = ov.machines[0];
  assert.equal(m.status, 'complete');
  assert.equal(m.plannedTimeMinutes, 960);
  assert.equal(m.operatingTimeMinutes, 240);
  assert.equal(m.availabilityPercent, 25);
  assert.equal(m.performancePercent, 100);
  assert.equal(m.irogPercent, 25);
});

test('fim de semana fora do calendário não entra', () => {
  const ov = buildIrogOverview(base(), { startDate: '2026-10-03', endDate: '2026-10-05', includeDemo: true });
  assert.equal(ov.machines[0].plannedTimeMinutes, 480);
});

test('exceção de um turno só desconta aquele turno, não o dia todo', () => {
  const data = base();
  data.calendars.push({ resource_id: 'r1', weekday: 1, shift_id: 't2', planned_minutes: 480, valid_from: '2026-01-01', valid_to: null });
  data.exceptions.push({ resource_id: 'r1', exception_date: '2026-10-05', shift_id: 't2', kind: 'planned_stop', minutes: null });
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-05', includeDemo: true });
  assert.equal(ov.machines[0].plannedTimeMinutes, 480);
});

test('feriado da fábrica tira o dia do tempo programado', () => {
  const data = base();
  data.exceptions.push({ resource_id: null, exception_date: '2026-10-06', shift_id: null, kind: 'holiday', minutes: null });
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-06', includeDemo: true });
  assert.equal(ov.machines[0].plannedTimeMinutes, 480);
  assert.equal(ov.machines[0].irogPercent, 50);
});

test('sem calendário o IROG fica pendente com o motivo', () => {
  const data = base();
  data.calendars = [];
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-06', includeDemo: true });
  assert.equal(ov.factory.irogPercent, null);
  assert.equal(ov.factory.availabilityPercent, null);
  assert.equal(ov.factory.status, 'partial'); // a qualidade por peso não depende do calendário
  assert.ok(ov.factory.memory.incompleteReasons.some((r) => r.includes('calendário')));
});

test('dados demonstrativos ficam de fora quando includeDemo = false', () => {
  const data = base();
  data.events[0].source = 'demo';
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-05', includeDemo: false });
  assert.equal(ov.factory.producedQuantity, 0);
});

test('ranking por operador: horas sem dupla contagem, desempenho pelo padrão e qualidade só com perda atribuída', () => {
  const data = base();
  data.events = [
    { ...data.events[0], id: 'a1', operator_name: 'ANA', source: 'iniflex_api', started_at: '2026-10-05T06:00:00-03:00', ended_at: '2026-10-05T08:00:00-03:00', worked_minutes: 120, quantity: 120, net_weight_kg: 120 },
    { ...data.events[0], id: 'a2', operator_name: 'ANA', source: 'iniflex_api', started_at: '2026-10-05T07:00:00-03:00', ended_at: '2026-10-05T09:00:00-03:00', worked_minutes: 120, quantity: 60, net_weight_kg: 60 },
    { ...data.events[0], id: 'b1', operator_name: 'BRUNO', source: 'iniflex_report', started_at: '2026-10-05T10:00:00-03:00', ended_at: '2026-10-05T11:00:00-03:00', worked_minutes: 60, quantity: 30, net_weight_kg: 30 },
  ];
  data.losses = [{ evidence:'matched', id: 'l1', resource_id: 'r1', production_date: '2026-10-05', quantity: 9, unit: 'kg', weight_kg: 9, reason_id: null, reason_text: null, source: 'iniflex_api', created_at: '', operator_name: 'QUEM LANÇOU', machine_operator_name: 'ANA' }];
  data.shifts = [{ id: 't1', name: '1º Turno', start_time: '06:00:00', end_time: '14:00:00', break_minutes: 60 }];
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-05', includeDemo: true });
  const [ana, bruno] = ov.operatorRanking!;
  assert.equal(ana.name, 'ANA');
  assert.equal(ana.workedMinutes, 180); // 06–09h, sobreposição 07–08h conta uma vez
  assert.equal(ana.producedKg, 180);
  assert.equal(ana.performancePercent, 100); // 180 kg a 60 kg/h = 180 min padrão / 180 min
  assert.equal(ana.qualityPercent, 95); // (180 − 9) / 180
  assert.equal(bruno, undefined); // relatório excluído do ranking oficial
  // Índice de Eficiência do Operador: 1 turno de 420 min líquidos
  assert.equal(ana.shiftCount, 1);
  assert.equal(ana.utilizationPercent, 42.86); // 180 ÷ 420
  assert.equal(ana.efficiencyIndexPercent, 40.71); // 100% × 42,86% × 95%
});

test('índice do operador: turno da máquina cruza meia-noite e o apontamento seguinte inicia outro turno', () => {
  const data = base();
  data.shifts = [
    { id: 't1', name: 'T1', start_time: '06:00:00', end_time: '14:00:00', break_minutes: 60 },
    { id: 't3', name: 'T3', start_time: '22:00:00', end_time: '06:00:00', break_minutes: 60 },
  ];
  data.events = [
    { ...data.events[0], id: 'n1', operator_name: 'CARLA', source: 'iniflex_api', started_at: '2026-10-05T22:00:00-03:00', ended_at: '2026-10-06T06:00:00-03:00', worked_minutes: 480, quantity: 420, net_weight_kg: 420 },
    { ...data.events[0], id: 'n2', operator_name: 'CARLA', source: 'iniflex_api', production_date: '2026-10-06', started_at: '2026-10-06T06:00:00-03:00', ended_at: '2026-10-06T06:30:00-03:00', worked_minutes: 30, quantity: 0, net_weight_kg: 0 },
  ];
  data.losses = data.events.map(e=>({...e, machine_operator_name:'CARLA', evidence:'matched', weight_kg:0,quantity:0,reason_id:null,reason_text:null,created_at:''}));
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-06', includeDemo: true });
  const carla = ov.operatorRanking![0];
  assert.equal(carla.shiftCount, 2); // escala específica credita todo turno com atividade
  assert.equal(carla.shiftMinutes, 840);
  assert.equal(carla.efficiencyIndexPercent, 50); // 420 min-meta em 840 min de turno
});

test('índice do operador com planilha + API: qualidade vem da parte com perda por operador', () => {
  const data = base();
  data.shifts = [{ id: 't1', name: 'T1', start_time: '06:00:00', end_time: '14:00:00', break_minutes: 60 }];
  data.events = [
    { ...data.events[0], id: 'p1', operator_name: 'DANI', source: 'iniflex_report', production_date: '2026-10-05', started_at: '2026-10-05T06:00:00-03:00', ended_at: '2026-10-05T13:00:00-03:00', worked_minutes: 420, quantity: 420, net_weight_kg: 420 },
    { ...data.events[0], id: 'p2', operator_name: 'DANI', source: 'iniflex_api', production_date: '2026-10-06', started_at: '2026-10-06T06:00:00-03:00', ended_at: '2026-10-06T13:00:00-03:00', worked_minutes: 420, quantity: 420, net_weight_kg: 420 },
  ];
  data.losses = [{ evidence:'matched', id: 'l1', resource_id: 'r1', production_date: '2026-10-06', quantity: 42, unit: 'kg', weight_kg: 42, reason_id: null, reason_text: null, source: 'iniflex_api', created_at: '', operator_name: 'X', machine_operator_name: 'DANI' }];
  const ov = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-06', includeDemo: true });
  const dani = ov.operatorRanking![0];
  assert.equal(dani.qualityPercent, 90); // 42 kg de perda sobre os 420 kg da API
  assert.equal(dani.efficiencyIndexPercent, 90); // desempenho 100% × aproveitamento 100% × qualidade 90%
});

test('painel oficial ignora contingência, relatório e demonstração mesmo com includeDemo', () => {
  const data = base();
  for (const source of ['manual', 'iniflex_report', 'demo']) {
    data.events.push({ ...data.events[0], id: source, source });
  }
  const result = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-05', includeDemo: true });
  assert.equal(result.factory.producedQuantity, 240);
  assert.equal(result.factory.recordsCount, 1);
});

test('sem escala da máquina não há ranking individual', () => {
  const data = base();
  data.operatorShifts = [];
  data.events[0].operator_name = 'ANA';
  const result = buildIrogOverview(data, { startDate: '2026-10-05', endDate: '2026-10-05', includeDemo: false });
  assert.equal(result.factory.producedQuantity, 240);
  assert.deepEqual(result.operatorRanking, []);
});

import { machineReview, reviewTotals } from '../analytics/machineReview';
test('ficha individual valida a meta contra a mediana da máquina, sem carregar as OPs dos colegas', () => {
  const data = base();
  data.resources[0].code = '201';
  const period = (median:number) => reviewTotals(machineReview(data,'r1','2026-10-05','2026-10-11',median).rows);
  assert.equal(period(60).attainment,100);
  assert.equal(period(10).attainment,null);
  assert.equal(period(10).kg,240);
  assert.equal(period(10).pending,1);
});

import { progression } from '../analytics/machineReview';
test('evolução exige mesmo produto e operador com bases completas',()=>{
 const data=base();
 data.events[0].operator_name='Pessoa';
 const row=machineReview(data,'r1','2026-10-05','2026-10-05').rows[0];
 assert.equal(progression([row],[row],false)[0].delta,0);
 assert.equal(progression([row],[{...row,person:'Outra'}],false)[0].delta,null);
 assert.equal(progression([row],[{...row,productId:'p2'}],false)[0].delta,null);
 assert.equal(progression([row],[row],true)[0].delta,null);
 assert.equal(progression([row],[{...row,target:null}],false)[0].delta,null);
});

import {cardValue} from '../personalDashboard';
test('Dashboard usa horas apontadas sem duplicar tempo e avisa se faltar horário',()=>{
  const data=base();
  const factory=()=>buildIrogOverview(data,{startDate:'2026-10-05',endDate:'2026-10-05',includeDemo:true}).factory;
  data.events.push({...data.events[0],id:'e2'});
  assert.equal(factory().observedRunMinutes,240);
  assert.equal(cardValue('PROD_KGH',factory()),'120');
  assert.equal(cardValue('STOP',factory()),'Sem registro');
  data.events[1].ended_at=null;
  assert.equal(cardValue('PROD_KGH',factory()),'Pendente');
});

import {comparisonChecks,machineChecks} from '../analytics/board';
test('diretoria confere paradas e perdas máquina a máquina e não confunde vínculo individual com peso',()=>{
  const ov=buildIrogOverview(base(),{startDate:'2026-10-05',endDate:'2026-10-05',includeDemo:false});
  const m=ov.machines[0];
  assert.ok(machineChecks(m).includes('paradas sem registro'));
  assert.ok(machineChecks(m).includes('perdas a conferir'));
  Object.assign(m.performanceReview!,{stops:1,planned:240,pending:0});
  Object.assign(m.balance!,{loss:5,pending:1,daysWithoutLoss:0});
  assert.deepEqual(comparisonChecks(ov),[]);
  ov.machines.push({...m,code:'201',performanceReview:{...m.performanceReview!,stops:0}});
  assert.deepEqual(comparisonChecks(ov),['201 · paradas sem registro']);
  assert.deepEqual(comparisonChecks(null),['sem produção']);
});
