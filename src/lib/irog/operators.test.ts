import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocateConcurrentMinutes } from './engine';
import { analyzeOperators, ieoScope, roundToTarget, type OperatorDetail } from './operators';

// Turnos da extrusora aprovados em 02/12/2026, repetidos numa 2ª máquina de teste (102)
const SCHED = ['res-101', 'res-102'].flatMap((r) => [
  { resource_id: r, code: 'T1', start_time: '06:00:00', end_time: '14:21:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
  { resource_id: r, code: 'T2', start_time: '14:21:00', end_time: '21:31:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
  { resource_id: r, code: 'T3', start_time: '21:31:00', end_time: '06:00:00', break_minutes: 0, valid_from: '2026-10-01', valid_to: null },
]);
const T = (s: string) => Date.parse(`${s}-03:00`);
const iso = (s: string) => new Date(T(s)).toISOString();
const RESOURCES = [
  { id: 'res-101', code: '101', name: 'Ext 1', sector_id: 's', line_id: null, active: true },
  { id: 'res-102', code: '102', name: 'Ext 2', sector_id: 's', line_id: null, active: true },
];

type Ev = { id: string; res: string; a: string; b: string; kg: number | null; meta?: boolean };
/** Cada apontamento numa OP própria; `meta` (padrão true) = OP com meta de 100 kg/h. */
function run(list: Ev[], name = 'MARCOS') {
  const events = list.map((e) => ({
    badgeVerified: true, id: e.id, resource_id: e.res, step_id: null, product_id: `p-${e.id}`, shift_id: null, operator_id: null, order_id: `o-${e.id}`,
    production_date: e.a.slice(0, 10), started_at: iso(e.a), ended_at: iso(e.b), worked_minutes: null,
    quantity: e.kg ?? 0, unit: 'kg', net_weight_kg: e.kg, source: 'iniflex_api', operator_name: name,
  }));
  const confirmed = events.map(e=>({...e,weight_kg:0,machine_operator_name:name,evidence:'matched'}));
  const r = analyzeOperators(events as any, confirmed as any, {
    standards: [], shifts: [], products: [], resources: RESOURCES, lossReasons: [],
    orders: events.map((e) => ({ id: e.order_id, order_number: e.order_id })),
    orderOperations: list
      .filter((e) => e.meta !== false)
      .map((e) => ({ order_number: `o-${e.id}`, resource_id: e.res, resource_code: '', step_code: '10', planned_weight_kg: 100, planned_minutes: 60, planned_quantity: 1, status: 'E' })),
    operatorShifts: SCHED,
  });
  return r.detail(name)!;
}

/** Σ dos turnos de cada dia = linha do dia; uma linha por (data, turno). */
function assertShiftsMatchDaily(det: OperatorDetail) {
  const keys = det.shifts.map((s) => `${s.date}|${s.shiftCode}`);
  assert.equal(new Set(keys).size, keys.length, `turno duplicado em det.shifts: ${keys.join(', ')}`);
  for (const d of det.daily) {
    const rows = det.shifts.filter((s) => s.date === d.date);
    assert.equal(rows.reduce((s, x) => s + x.workedMinutes, 0), d.workedMinutes, `worked ${d.date}`);
    assert.equal(rows.reduce((s, x) => s + x.shiftMinutes, 0), d.shiftMinutes, `shift ${d.date}`);
    assert.equal(rows.reduce((s, x) => s + x.standardMinutes, 0), d.standardMinutes, `std ${d.date}`);
    assert.equal(Math.round(rows.reduce((s, x) => s + x.producedKg, 0) * 10) / 10, d.producedKg, `kg ${d.date}`);
  }
}

test('mesmo operador em duas máquinas no mesmo turno, ao mesmo tempo: 1 linha, minutos não duplicados', () => {
  const det = run([
    { id: 'a1', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T10:00:00', kg: 400 },
    { id: 'a2', res: 'res-102', a: '2026-11-30T06:00:00', b: '2026-11-30T10:00:00', kg: 300 },
  ]);
  assert.equal(det.summary.workedMinutes, 240);
  assert.equal(det.summary.shiftMinutes, 501);
  assert.equal(det.shifts.length, 1);
  assert.deepEqual(
    [det.shifts[0].shiftCode, det.shifts[0].shiftMinutes, det.shifts[0].workedMinutes, det.shifts[0].producedKg, det.shifts[0].machines],
    ['T1', 501, 240, 700, ['101', '102']],
  );
  assert.equal(det.daily[0].workedMinutes, 240); // antes: 480
  assert.equal(det.daily[0].producedKg, 700); // antes: 1400
  assertShiftsMatchDaily(det);
});

test('mesmo operador em duas máquinas em horários diferentes do mesmo turno: os dois períodos somam', () => {
  const det = run([
    { id: 'b1', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T08:00:00', kg: 200 },
    { id: 'b2', res: 'res-102', a: '2026-11-30T10:00:00', b: '2026-11-30T12:00:00', kg: 150 },
  ]);
  assert.equal(det.summary.workedMinutes, 240);
  assert.equal(det.shifts.length, 1);
  assert.equal(det.shifts[0].workedMinutes, 240); // antes: 2 linhas de 120
  assert.equal(det.shifts[0].standardMinutes, 210); // 200 kg ÷ 100 kg/h + 150 kg ÷ 100 kg/h
  assert.equal(det.shifts[0].producedKg, 350);
  assert.equal(det.daily[0].workedMinutes, 240);
  assertShiftsMatchDaily(det);
});

test('sobreposição parcial 14:00–16:00 (101) e 15:00–17:00 (102): união = 180 min, recortada por turno', () => {
  const det = run([
    { id: 'c1', res: 'res-101', a: '2026-11-30T14:00:00', b: '2026-11-30T16:00:00', kg: 200 },
    { id: 'c2', res: 'res-102', a: '2026-11-30T15:00:00', b: '2026-11-30T17:00:00', kg: 200 },
  ]);
  assert.equal(det.summary.workedMinutes, 180);
  // T1 termina às 14:21: 21 min no T1 (só a 101), 159 min no T2 (14:21–17:00, união das duas)
  assert.deepEqual(det.shifts.map((s) => [s.shiftCode, s.workedMinutes]), [['T1', 21], ['T2', 159]]);
  assert.equal(det.daily[0].workedMinutes, 180); // antes: 240
  assert.equal(det.daily[0].producedKg, 400); // antes: 765
  assertShiftsMatchDaily(det);
});

test('sobreposição total (09:00–11:00 dentro de 08:00–12:00): conta só o intervalo maior', () => {
  const det = run([
    { id: 'd1', res: 'res-101', a: '2026-11-30T08:00:00', b: '2026-11-30T12:00:00', kg: 400 },
    { id: 'd2', res: 'res-102', a: '2026-11-30T09:00:00', b: '2026-11-30T11:00:00', kg: 200 },
  ]);
  assert.equal(det.summary.workedMinutes, 240);
  assert.equal(det.shifts.length, 1);
  assert.equal(det.shifts[0].workedMinutes, 240); // antes: 240 + 120 em 2 linhas
  assert.equal(det.daily[0].workedMinutes, 240); // antes: 360
  assert.equal(det.daily[0].producedKg, 600);
  assertShiftsMatchDaily(det);
});

test('rateio estimado (equal_split) é identificado no item e não altera pesos nem quantidades', () => {
  // 2 OPs simultâneas na 101, sem meta e sem peso: só dá para dividir em partes iguais
  const det = run([
    { id: 'e1', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T08:00:00', kg: null, meta: false },
    { id: 'e2', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T08:00:00', kg: null, meta: false },
  ]);
  assert.equal(det.items.length, 2);
  for (const it of det.items) {
    assert.equal(it.allocationMethod, 'equal_split');
    assert.equal(it.timeIsEstimated, true);
    assert.equal(it.estimatedMinutes, 60);
    assert.equal(it.spentMinutes, 60);
    assert.equal(it.producedKg, 0);
  }
  // com meta: rateio por meta, trecho medido (não é estimado); pesos intactos
  const det2 = run([
    { id: 'f1', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T08:00:00', kg: 150 },
    { id: 'f2', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T08:00:00', kg: 50 },
  ]);
  assert.deepEqual(det2.items.map((i) => [i.allocationMethod, i.timeIsEstimated, i.producedKg, i.quantity]), [
    ['std_proportional', false, 150, 150],
    ['std_proportional', false, 50, 50],
  ]);
  assert.equal(det2.summary.producedKg, 200);
  // operador sozinho na máquina: tempo medido
  const det3 = run([{ id: 'g1', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T08:00:00', kg: 100 }]);
  assert.equal(det3.items[0].allocationMethod, 'exclusive');
  assert.equal(det3.items[0].timeIsEstimated, false);
});

test('engine: o método mais fraco de qualquer trecho prevalece e os minutos estimados são separados', () => {
  const a = T('2026-11-30T06:00:00');
  // x1 06:00–08:00 com padrão; x2 06:00–07:00 sem padrão nem peso (trecho igualitário); x3 07:00–08:00 com padrão
  const out = allocateConcurrentMinutes([
    { id: 'x1', resourceId: 'r', startMs: a, endMs: a + 120 * 60000, stdMinutes: 100, weightKg: 100 },
    { id: 'x2', resourceId: 'r', startMs: a, endMs: a + 60 * 60000, stdMinutes: null, weightKg: null },
    { id: 'x3', resourceId: 'r', startMs: a + 60 * 60000, endMs: a + 120 * 60000, stdMinutes: 50, weightKg: 50 },
  ]);
  assert.equal(out.get('x1')!.allocationMethod, 'equal_split');
  assert.equal(out.get('x1')!.estimatedMinutes, 30);
  assert.equal(out.get('x2')!.estimatedMinutes, 30);
  assert.equal(out.get('x3')!.allocationMethod, 'std_proportional');
  assert.equal(out.get('x3')!.estimatedMinutes, 0);
  const total = [...out.values()].reduce((s, v) => s + v.allocatedMinutes, 0);
  assert.ok(Math.abs(total - 120) < 1e-9); // soma física preservada
});

test('consistência det.shifts × det.daily em vários dias, turnos e máquinas', () => {
  const det = run([
    { id: 'h1', res: 'res-101', a: '2026-11-29T05:10:00', b: '2026-11-29T07:07:00', kg: 77.7 }, // T3 de 28 + T1 de 29
    { id: 'h2', res: 'res-102', a: '2026-11-29T06:33:00', b: '2026-11-29T09:41:00', kg: 33.3 },
    { id: 'h3', res: 'res-101', a: '2026-11-29T13:50:00', b: '2026-11-29T15:13:00', kg: 51.9 },
    { id: 'h4', res: 'res-102', a: '2026-11-29T22:05:00', b: '2026-11-30T01:59:00', kg: 120.4 },
    { id: 'h5', res: 'res-101', a: '2026-11-30T23:00:00', b: '2026-12-01T02:20:00', kg: 99.9 },
  ]);
  assertShiftsMatchDaily(det);
  // Σ dos dias = total do ranking (minutos de turno e kg)
  assert.equal(det.daily.reduce((s, d) => s + d.shiftMinutes, 0), det.summary.shiftMinutes);
  assert.equal(Math.round(det.daily.reduce((s, d) => s + d.producedKg, 0) * 10) / 10, det.summary.producedKg);
  // nenhum intervalo cai fora do turno: Σ worked dos turnos = união total (máquinas 24 h)
  assert.equal(det.daily.reduce((s, d) => s + d.workedMinutes, 0), det.summary.workedMinutes);
});

test('soma dos minutos dos itens = total consolidado (arredondamento só na apresentação)', () => {
  // 3 OPs simultâneas sem meta nem peso em 100 min: 33,33 min cada
  const det = run([
    { id: 'i1', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T07:40:00', kg: null, meta: false },
    { id: 'i2', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T07:40:00', kg: null, meta: false },
    { id: 'i3', res: 'res-101', a: '2026-11-30T06:00:00', b: '2026-11-30T07:40:00', kg: null, meta: false },
  ]);
  assert.ok(Math.abs(det.items[0].spentMinutes - 100 / 3) < 1e-9); // precisão interna mantida
  assert.ok(Math.abs(det.itemsSpentMinutes - 100) < 1e-9);
  assert.equal(det.itemsSpentMinutesDisplay, 100);
  assert.equal(det.items.reduce((s, i) => s + i.spentMinutesDisplay, 0), 100); // antes: 33 + 33 + 33 = 99
  assert.equal(Math.round(det.items.reduce((s, i) => s + i.timeSharePercentDisplay, 0) * 10) / 10, 100); // antes: 99,9
  assert.equal(det.itemsSpentMinutesDisplay, det.summary.workedMinutes);
});

test('OP 11431: 19:00–20:10 (70 min) + 20:10–06:00 (590 min = 81 no T2 + 509 no T3); minutos corridos, não planejados', () => {
  const ev = (id: string, a: string, b: string, kg: number) => ({
    id, resource_id: 'res-101', step_id: null, product_id: 'p1', shift_id: null, operator_id: null, order_id: 'o1',
    production_date: a.slice(0, 10), started_at: iso(a), ended_at: iso(b), worked_minutes: null,
    quantity: kg, unit: 'kg', net_weight_kg: kg, source: 'iniflex_api', operator_name: 'OPERADOR C',
  });
  const r = analyzeOperators(
    [ev('a', '2026-11-10T19:00:00', '2026-11-10T20:10:00', 60), ev('b', '2026-11-10T20:10:00', '2026-11-11T06:00:00', 500)] as any,
    [],
    {
      standards: [], shifts: [], products: [], resources: RESOURCES, lossReasons: [],
      orders: [{ id: 'o1', order_number: '11431' }], orderOperations: [], operatorShifts: SCHED,
    },
  );
  const det = r.detail('OPERADOR C')!;
  assert.equal(det.summary.workedMinutes, 660); // 70 + 590
  // T2 = 70 (1º apontamento) + 81 (20:10–21:31 do 2º); T3 = 509 (21:31–06:00), turno do dia em que começou
  assert.deepEqual(det.shifts.map((s) => [s.date, s.shiftCode, s.workedMinutes]), [['2026-11-10', 'T2', 151], ['2026-11-10', 'T3', 509]]);
  assert.equal(det.summary.producedKg, 560); // pesos individuais preservados
  assert.equal(det.items[0].spentMinutesDisplay, 660);
  assertShiftsMatchDaily(det);
});

test('escopo do IEO: só máquinas com turnos do operador (extrusora); sem cadastro, ranking indisponível', () => {
  const evs = [{ resource_id: 'res-101' }, { resource_id: 'res-501' }];
  const ls = [{ resource_id: 'res-501' }, { resource_id: 'res-101' }];
  const only101 = ieoScope(evs, ls, SCHED.filter((s) => s.resource_id === 'res-101'));
  assert.deepEqual(only101.events, [{ resource_id: 'res-101' }]);
  assert.deepEqual(only101.losses, [{ resource_id: 'res-101' }]);
  assert.deepEqual(only101.resourceIds, ['res-101']);
  const none = ieoScope(evs, ls, []);
  assert.equal(none.events.length, 0);
  assert.equal(none.losses.length, 0);
  assert.deepEqual(none.resourceIds, []);
});

test('roundToTarget mantém a soma e respeita o alvo informado', () => {
  assert.deepEqual(roundToTarget([33.333, 33.333, 33.334]), [33, 33, 34]);
  assert.deepEqual(roundToTarget([250.5, 250.5]), [251, 250]);
  assert.deepEqual(roundToTarget([10.04, 20.04, 30.04], undefined, 1), [10.1, 20, 30]);
  assert.deepEqual(roundToTarget([0.4, 0.4, 0.4], 1), [1, 0, 0]);
  assert.deepEqual(roundToTarget([1.6, 1.6], 2), [1, 1]);
  assert.deepEqual(roundToTarget([]), []);
});

import { comparable, opportunities, priorPeriod, shiftContext } from './progress';
test('evolução compara períodos igualmente longos mesmo na virada do ano e no ano bissexto',()=>{
 assert.deepEqual(priorPeriod('2026-01-01','2026-01-07'),{startDate:'2025-12-25',endDate:'2025-12-31'});
 assert.deepEqual(priorPeriod('2024-03-01','2024-03-01'),{startDate:'2024-02-29',endDate:'2024-02-29'});
 assert.equal(priorPeriod('2026-01-07','2026-01-01'),null);
});
test('ficha só compara a mesma pessoa e máquina com base suficiente',()=>{
 const item={id:'1',res:'res-101',a:'2026-12-01T07:00:00',b:'2026-12-01T09:00:00',kg:150};
 const current=run([item]);
 assert.equal(comparable(current,run([{...item,kg:100}])),true);
 assert.equal(comparable(current,run([{...item,res:'res-102'}])),false);
 assert.equal(comparable(current,run([item],'OUTRA PESSOA')),false);
 assert.equal(comparable(current,run([{...item,meta:false}])),false);
 assert.equal(comparable({...current,operatorIds:['a']},{...current,operatorIds:['b']}),false);
 assert.equal(opportunities(current).items[0].gap,30);
});
test('paradas da máquina são recortadas aos turnos, sem somar sobreposição do mesmo motivo',()=>{
 const stop={id:'d1',resource_id:'101',source:'iniflex_api',status:'closed',reason:'Manutenção',started_at:iso('2026-12-01T05:00:00'),ended_at:iso('2026-12-01T07:00:00')};
 assert.deepEqual(shiftContext([stop,stop,{...stop,resource_id:'201'},{...stop,reason:'Teste',source:'demo'}] as any,'101',[{a:T('2026-12-01T06:00:00'),b:T('2026-12-01T14:00:00')}]),[{name:'Manutenção',count:1,minutes:60}]);
});

import { periods,only101,lastClosed,orderRates,series101 } from './extruderHistory';
test('histórico 101 fecha às 06h e recorta semanas e meses civis',()=>{
 assert.equal(lastClosed(T('2026-12-14T05:59:59')),'2026-12-12');
 assert.equal(lastClosed(T('2026-12-14T06:00:00')),'2026-12-13');
 assert.deepEqual(periods('2024-03-02','mês').at(-2),{startDate:'2024-02-01',endDate:'2024-02-29',partial:false});
 assert.deepEqual(periods('2026-12-13','semana').at(-1),{startDate:'2026-12-07',endDate:'2026-12-13',partial:false});
 assert.equal(periods('2026-12-14','semana').at(-1)?.partial,true);
 assert.equal(periods('2026-12-14','dia').length,14);
});
test('extrusora 101 nunca usa outra máquina como alternativa',()=>{
 assert.equal(only101([RESOURCES[1]]),null);
 assert.equal(only101([RESOURCES[0],RESOURCES[0]]),null);
 assert.equal(only101([...RESOURCES].reverse()),'res-101');
});
test('histórico restringe a 101, separa origens, preserva rateio e metas',()=>{
 const base={production_date:'2026-12-01',resource_id:'res-101',operator_name:'TESTE',source:'iniflex_api',net_weight_kg:100,started_at:iso('2026-12-01T07:00:00'),ended_at:iso('2026-12-01T09:00:00')};
 const events=[{...base,id:'a',order_id:'a'},{...base,id:'b',order_id:'b'},{...base,id:'x',resource_id:'res-102'},{...base,id:'y',source:'demo'}];
 const data={events,losses:[],resources:RESOURCES,shifts:[],standards:[],products:[],lossReasons:[],operatorShifts:SCHED,orders:['a','b'].map(id=>({id,order_number:id})),orderOperations:['a','b'].map(order_number=>({order_number,resource_id:'res-101',planned_weight_kg:100,planned_minutes:60}))} as any;
 const rows=series101(data,periods('2026-12-01','dia'));
 assert.equal(rows.at(-2)?.result.detail('TESTE'),null);
 assert.equal(rows.at(-1)?.result.detail('TESTE')?.summary.producedKg,200);
 const rates=orderRates(data,events as any,'TESTE');
 assert.equal(rates.length,2);
 assert.equal(rates[0].minutes,60);
 assert.equal(rates[0].entries[0].elapsed,120);
 assert.equal(rates[0].entries[0].credited,60);
 assert.equal(rates[0].rate,100);
 assert.equal(rates[0].target,100);
 data.orderOperations.push(data.orderOperations[0]);
 assert.equal(orderRates(data,events as any,'TESTE')[0].target,null);
});

test('detalhe da OP compara tempo para o mesmo peso e isola o operador',()=>{
 const e={resource_id:'res-101',operator_name:'A',source:'iniflex_api',order_id:'o',product_id:'p',net_weight_kg:80,started_at:iso('2026-12-01T07:00:00'),ended_at:iso('2026-12-01T08:00:00')};
 const data={resources:RESOURCES,products:[{id:'p',name:'Perfil'}],orders:[{id:'o',order_number:'1'}],orderOperations:[{resource_id:'res-101',order_number:'1',planned_weight_kg:100,planned_minutes:60}]} as any;
 const read=(patch={})=>orderRates(data,[{...e,id:'a',...patch},{...e,id:'b',operator_name:'B'}] as any,'A')[0];
 assert.equal(read().difference,12);
 assert.equal(read().entries.length,1);
 assert.equal(read().entries[0].product,'Perfil');
 assert.equal(read().entries[0].credited,60);
 assert.equal(read({net_weight_kg:120}).difference,-12);
 assert.equal(read({ended_at:null}).difference,null);
 assert.equal(read({net_weight_kg:null}).difference,null);
 assert.equal(read({net_weight_kg:0}).difference,null);
});

import { recurringSignals } from './progress';
test('recorrência distingue motivos, ignora períodos parciais e conta cada período uma vez',()=>{
 const item={productId:'a',productName:'A',spentMinutes:100,standardMinutes:80,targetPercent:80,timeIsEstimated:false};
 const period={span:{partial:false},detail:{items:[item,{...item,timeIsEstimated:true}],losses:[{reason:'A',kg:2},{reason:'A',kg:3}],shiftStops:[{name:'A',minutes:6}]}} as any;
 const partial={...period,span:{partial:true}};
 assert.equal(recurringSignals([period,partial]).signals.length,0);
 const result=recurringSignals([period,partial,{...period,detail:null},period]);
 assert.equal(result.samples,2);
 assert.deepEqual(result.signals.map(s=>[s.kind,s.count,Math.round(s.total)]),[['Parada no turno',2,12],['Perda',2,10],['Ritmo abaixo da meta',2,40]]);
});

import { action101 } from './progress';
test('101 mantém peso individual e reparte turno sem duplicar ordens simultâneas',()=>{
 const event={badgeVerified:true,production_date:'2026-12-01',resource_id:'res-101',source:'iniflex_api',net_weight_kg:40,order_id:'o',product_id:'p'};
 const events=['A','A','B'].map((operator_name,i)=>({...event,operator_name,id:String(i),started_at:iso('2026-12-01T0'+(i===2?8:6)+':00:00'),ended_at:iso(i===2?'2026-12-01T09:00:00':'2026-12-01T08:00:00')}));
 const op={resource_id:'res-101',order_number:'1',planned_weight_kg:100,planned_minutes:60};
 const data={events,losses:[{...event,machine_operator_name:'A',weight_kg:0,evidence:'matched'}],resources:RESOURCES,shifts:[],standards:[],products:[{id:'p',name:'Perfil'}],lossReasons:[],operatorShifts:SCHED,orders:[{id:'o',order_number:'1'}],orderOperations:[op]} as any;
 const read=()=>series101(data,periods('2026-12-01','dia')).at(-1)!.result;
 const result=read(), a=result.detail('A')!, b=result.detail('B')!;
 const plan=action101(a,false);
 assert.equal(plan.shared[0].worked,120);
 assert.equal(plan.shared[0].credited,334);
 assert.equal(b.shiftCredits![0].credited,167);
 assert.equal(a.summary.producedKg,80);
 assert.equal(b.summary.producedKg,40);
 assert.equal(plan.focus[1],'Perfil');
 assert.equal(action101(a,true).focus[0],'Conferir a base');
 data.orderOperations.push({...op,planned_weight_kg:150});
 const ambiguous=read().detail('A')!;
 assert.equal(ambiguous.summary.standardCoveragePercent,0);
 assert.equal(action101(ambiguous,false).focus[0],'Conferir a base');
});

test('101 exclui rateio igual estimado da comparação e explica pendências',()=>{
 const base={resource_id:'res-101',source:'iniflex_api',operator_name:'A',started_at:iso('2026-12-01T06:00:00'),ended_at:iso('2026-12-01T08:00:00')};
 const data={resources:RESOURCES,products:[],orders:[{id:'o',order_number:'OP1'}],orderOperations:[{resource_id:'res-101',order_number:'OP1',planned_weight_kg:100,planned_minutes:60}]} as any;
 const own={...base,id:'1',order_id:'o',net_weight_kg:40};
 const rows=orderRates(data,[own,{...base,id:'2',net_weight_kg:null}] as any,'A');
 const op=rows.find(r=>r.number==='OP1')!;
 assert.equal(op.minutes,60);
 assert.equal(op.rate,null);
 assert.equal(op.difference,null);
 assert.match(op.checks.join(' '),/Tempo estimado/);
 assert.match(rows.find(r=>!r.number)!.checks.join(' '),/sem identificação.*Peso ausente/);
 const [clean]=orderRates(data,[own] as any,'A');
 assert.deepEqual(clean.checks,[]);
 assert.equal(clean.difference,96);
 const [invalid]=orderRates(data,[{...own,ended_at:null,net_weight_kg:0}] as any,'A');
 assert.equal(invalid.rate,null);
 assert.match(invalid.checks.join(' '),/zerado.*horários/);
});

test('101 não exibe qualidade perfeita com perda sem vínculo e preserva dias conferidos',()=>{
 const base={badgeVerified:true,evidence:'matched',resource_id:'res-101',source:'iniflex_api',operator_name:'A',net_weight_kg:100,order_id:'o'};
 const events=['2026-12-01','2026-12-02'].map(d=>({...base,id:d,production_date:d,started_at:iso(d+'T06:00:00'),ended_at:iso(d+'T07:00:00')}));
 const data={standards:[],shifts:[],products:[],resources:RESOURCES,lossReasons:[],operatorShifts:SCHED,orders:[{id:'o',order_number:'1'}],orderOperations:[{resource_id:'res-101',order_number:'1',planned_weight_kg:100,planned_minutes:60}]} as any;
 const read=(name:string|null)=>analyzeOperators(events as any,[{...base,id:'zero',production_date:'2026-12-01',weight_kg:0,machine_operator_name:'A'},{...base,id:'l',production_date:'2026-12-02',weight_kg:10,machine_operator_name:name}] as any,data).detail('A')!;
 for(const n of [null,'B',' ']){
  const d=read(n);
  assert.equal(d.summary.qualityPercent,null);
  assert.equal(d.summary.efficiencyIndexPercent,null);
  assert.deepEqual(d.daily.map(x=>x.qualityPercent),[100,null]);
  assert.equal(d.summary.producedKg,200);
 }
 assert.equal(read('A').summary.qualityPercent,95);
});

import {reviewLosses101} from './extruderHistory';
test('triagem da 101 distingue nomes por OP e data sem atribuir perdas',()=>{
 const base={source:'iniflex_api',production_date:'2026-12-14',resource_id:'res-101',order_id:'o'};
 const events=[{...base,operator_name:'A'},{...base,operator_name:' A '},{...base,operator_name:'B',resource_id:'res-102'},{...base,operator_name:'C',source:'demo'}];
 const loss={...base,id:'1',operator_name:'Lançador',machine_operator_name:null,weight_kg:10};
 const read=()=>reviewLosses101({resources:RESOURCES} as any,{events,losses:[loss,{...loss,id:'2',order_id:null},{...loss,id:'3',machine_operator_name:'A'}]} as any);
 assert.deepEqual(read().map(r=>r.count),[1,0]);
 events.push({...base,operator_name:'B'});
 assert.equal(read()[0].count,2);
 assert.equal(loss.machine_operator_name,null);
});

import {compare101} from './extruderHistory';
test('comparativo 101 usa o mesmo período, respeita ausência, pendências e cadastro',()=>{
 const period=(value:number,partial=false,issues:string[]=[],id='1')=>({span:{partial},result:{detail:(name:string)=>name==='A'?{operatorIds:[id],resourceIds:['101'],issues,summary:{name,efficiencyIndexPercent:value,standardCoveragePercent:100}}:null}});
 const read=(next:ReturnType<typeof period>)=>compare101([period(65),next] as any,1,['A','B']);
 assert.equal(read(period(70))[0].delta,5);
 assert.equal(read(period(70))[1].summary,undefined);
 assert.equal(read(period(70,true))[0].delta,null);
 assert.equal(read(period(70,false,['sem meta']))[0].ieo,null);
 assert.equal(read(period(70,false,[],'2'))[0].summary,null);
});

import { executive101, operatingIndicators } from './management101';
test('janela móvel termina no dia escolhido e não sobrepõe a anterior',()=>{
 for(const k of ['30','60','90'] as const){
 const [a,b]=periods('2026-12-14',k);
 assert.equal((Date.parse(b.endDate)-Date.parse(b.startDate))/86400000+1,Number(k));
 assert.equal(Date.parse(b.startDate)-Date.parse(a.endDate),86400000);
 }
});
test('painel compara o mesmo produto, preserva déficit e restringe perda à data correta',()=>{
 const base={badgeVerified:true,source:'iniflex_api',resource_id:'res-101',product_id:'p',order_id:'o',unit:'kg'};
 const events=['A','B'].map((operator_name,i)=>{
 const production_date='2026-12-0'+(i+1);
 return {...base,id:operator_name,production_date,operator_name,net_weight_kg:i?110:80,quantity:i?110:80,started_at:iso(production_date+'T06:00:00'),ended_at:iso(production_date+'T07:00:00')};
 });
 const stop={resource_id:'res-101',source:'iniflex_api',status:'closed',reason_id:'x',started_at:iso('2026-12-01T09:00:00'),ended_at:iso('2026-12-01T10:00:00')};
 const data={events,losses:[{...base,id:'zero',production_date:'2026-12-01',weight_kg:0,machine_operator_name:'A',evidence:'matched'},{...base,id:'l',production_date:'2026-12-02',weight_kg:10}],standards:[],shifts:[],products:[{id:'p',name:'Produto'}],resources:RESOURCES,lossReasons:[],operatorShifts:SCHED,orders:[{id:'o',order_number:'1'}],orderOperations:[{resource_id:'res-101',order_number:'1',planned_weight_kg:100,planned_minutes:60}],downtime:[stop,{...stop,started_at:iso('2026-12-01T09:30:00')}],downtimeReasons:[{id:'x',is_planned:false}]} as any;
 const periods=series101(data,[{startDate:'2026-12-01',endDate:'2026-12-02',partial:false}]);
 const d=executive101(data,periods,0,['A','B']);
 assert.equal(d.minutes,60);
 assert.equal(d.expected,200);
 assert.equal(d.shortfall,20);
 assert.equal(operatingIndicators(d).attainment,95);
 assert.equal(operatingIndicators(d).coverage,100);
 assert.equal(operatingIndicators({...d,expected:0}).attainment,null);
 assert.equal(operatingIndicators({...d,missingWeight:true}).lossPerTon,null);
 assert.equal(d.items[0].people,2);
 assert.equal(d.items[0].attainment,80);
 assert.notEqual(d.rows[0].ieo,null);
 assert.equal(d.rows[1].ieo,null);
});

test('prévia usa só perda vinculada e não entra no IEO confirmado ou na classificação',()=>{
 const date='2026-12-02';
 const base={badgeVerified:true,evidence:'matched',resource_id:'res-101',source:'iniflex_api',operator_name:'A',net_weight_kg:100,order_id:'o',production_date:date};
 const events=[{...base,id:'a',started_at:iso(date+'T06:00:00'),ended_at:iso(date+'T07:00:00')}];
 const data={standards:[],shifts:[],products:[],resources:RESOURCES,lossReasons:[],operatorShifts:SCHED,orders:[{id:'o',order_number:'1'}],orderOperations:[{resource_id:'res-101',order_number:'1',planned_weight_kg:100,planned_minutes:60}]} as any;
 const losses=[{...base,id:'l',weight_kg:10,machine_operator_name:'A'},{...base,id:'m',weight_kg:30,machine_operator_name:null}];
 const read=()=>analyzeOperators(events as any,losses as any,data);
 const r=read(),d=r.detail('A')!;
 assert.equal(d.summary.lossKg,10);
 assert.equal(d.summary.qualityPercent,null);
 assert.equal(d.summary.efficiencyIndexPercent,null);
 assert.equal(d.summary.preview?.qualityPercent,90);
 assert.equal(d.summary.preview?.efficiencyIndexPercent,10.78);
 assert.equal(d.daily[0].previewIEO,10.78);
 assert.equal(r.teamIndexPercent,null);
 assert.equal(r.teamPreview?.qualityPercent,90);
 assert.equal(r.teamPreview?.efficiencyIndexPercent,10.78);
 losses[1].machine_operator_name='A';
 const resolved=read();
 assert.equal(resolved.ranking[0].qualityPercent,60);
 assert.equal(resolved.ranking[0].preview,undefined);
 assert.equal(resolved.teamPreview,undefined);
});

test('sem nenhuma perda conferida a 101 não estima qualidade perfeita',()=>{
 const day='2026-12-02';
 const event={resource_id:'res-101',source:'iniflex_api',operator_name:'A',production_date:day,id:'a',started_at:iso(day+'T06:00:00'),ended_at:iso(day+'T07:00:00'),net_weight_kg:100};
 const data={standards:[],shifts:[],products:[],resources:RESOURCES,lossReasons:[],operatorShifts:SCHED,orders:[],orderOperations:[]} as any;
 const read=()=>analyzeOperators([event] as any,[{...event,id:'x',weight_kg:12,machine_operator_name:null}] as any,data).ranking[0];
 assert.equal(read().preview,undefined);
 assert.equal(read().efficiencyIndexPercent,null);
 event.net_weight_kg=0;
 assert.equal(read().preview,undefined);
 assert.equal(read().qualityPercent,null);
});

test('escalas independentes usam a referência da máquina e isolam perdas pendentes por recurso',()=>{
 const date='2026-12-02';
 const event={resource_id:'res-102',source:'iniflex_api',operator_name:'A',net_weight_kg:400,order_id:'o',id:'a',production_date:date,started_at:iso(date+'T06:00:00'),ended_at:iso(date+'T07:00:00')};
 const data={standards:[],shifts:[],products:[],resources:RESOURCES,lossReasons:[],operatorShifts:SCHED,orders:[{id:'o',order_number:'1'}],orderOperations:[{resource_id:'res-102',order_number:'1',planned_weight_kg:400,planned_minutes:60}]} as any;
 const l={...event,id:'l',weight_kg:10,machine_operator_name:'A'};
 const get=(losses:any[])=>analyzeOperators([event] as any,losses,data).ranking[0];
 assert.equal(get([]).qualityPercent,null);
 assert.equal(get([]).preview,undefined);
 const result=get([l,{...l,id:'x',resource_id:'res-101',machine_operator_name:null}]);
 assert.equal(result.qualityPercent,97.5);
 assert.equal(result.performancePercent,100);
 assert.equal(result.lossKg,10);
 assert.ok(result.efficiencyIndexPercent);
 assert.equal(get([l,{...l,id:'x',machine_operator_name:null}]).preview?.qualityPercent,97.5);
});

import { applyEvidence101, audit101 } from './evidence101';

function pilotEvidence() {
  const date='2026-12-02';
  const event={id:'a',resource_id:'res-101',source:'iniflex_api',operator_name:'A',net_weight_kg:100,
    order_id:'o',production_date:date,started_at:iso(date+'T06:00:00'),ended_at:iso(date+'T07:00:00')};
  return {events:[event],losses:[{...event,id:'l',weight_kg:10,machine_operator_name:'A'}],
    standards:[],shifts:[],products:[],resources:RESOURCES,lossReasons:[],operatorShifts:SCHED,
    orders:[{id:'o',order_number:'10'},{id:'p',order_number:'11'}],
    orderOperations:[{resource_id:'res-101',order_number:'10',planned_weight_kg:100,planned_minutes:60}]} as any;
}

test('101 mantém a perda da máquina sem debitar uma ocorrência fora do horário',()=>{
  const data=pilotEvidence();
  applyEvidence101(data,'res-101',{events:{a:true},losses:{l:'interval'}});
  const audit=audit101(data,data);
  assert.equal(audit.reviewKg,10);
  assert.equal(audit.review[0].order,'10');
  const result=analyzeOperators(data.events,data.losses,data);
  assert.equal(result.ranking[0].efficiencyIndexPercent,null);
  assert.equal(result.ranking[0].preview,undefined);
  assert.equal(result.detail('A')!.losses.length,0);
  assert.equal(result.detail('A')!.daily[0].qualityPercent,null);
  assert.equal(data.losses[0].weight_kg,10);
});

test('101 falha de conferência e matrícula ambígua bloqueiam IEO, sem perder a produção',()=>{
  const data=pilotEvidence();
  for (const evidence of [null,{events:{a:false},losses:{l:'matched' as const}}]) {
    applyEvidence101(data,'res-101',evidence);
    const row=analyzeOperators(data.events,data.losses,data).ranking[0];
    assert.equal(row.producedKg,100);
    assert.equal(row.qualityPercent,null);
    assert.equal(row.efficiencyIndexPercent,null);
    assert.equal(row.preview,undefined);
  }
});

test('101 dia sem lançamento não é perda zero e OP contígua não é simultânea',()=>{
  const data=pilotEvidence();
  data.losses=[];
  applyEvidence101(data,'res-101',{events:{a:true},losses:{}});
  assert.deepEqual(audit101(data,data).missingDays,['2026-12-02']);
  assert.equal(analyzeOperators(data.events,[],data).ranking[0].qualityPercent,null);
  data.events.push({...data.events[0],id:'b',order_id:'p',started_at:iso('2026-12-02T07:00:00'),ended_at:iso('2026-12-02T08:00:00')});
  assert.equal(audit101(data,data).concurrent.size,0);
  assert.deepEqual(audit101(data,data).noTarget,['11']);
  data.events[1].started_at=iso('2026-12-02T06:59:00');
  assert.deepEqual([...audit101(data,data).concurrent.values()][0],new Set(['10','11']));
});

test('101 vínculo e meta válidos liberam IEO e meta ausente impede o índice diário',()=>{
  const data=pilotEvidence();
  applyEvidence101(data,'res-101',{events:{a:true},losses:{l:'matched'}});
  const detail=()=>analyzeOperators(data.events,data.losses,data).detail('A')!;
  assert.equal(detail().summary.qualityPercent,90);
  assert.equal(detail().summary.efficiencyIndexPercent,10.78);
  data.orderOperations=[];
  assert.equal(detail().daily[0].efficiencyIndexPercent,null);
});

import {machineBalance} from '../analytics/machineBalance';
test('101 confere peso por motivo e inclui divergência de horário na diretoria sem descontar da máquina',()=>{
  const d=pilotEvidence();
  d.losses=[{...d.losses[0],weight_kg:40},{...d.losses[0],id:'b',weight_kg:15},
    {...d.losses[0],id:'c',weight_kg:45,machine_operator_name:null}];
  applyEvidence101(d,'res-101',{events:{a:true},losses:{l:'matched',b:'interval',c:'missing'}});
  const audit=audit101(d,d), balance=machineBalance('res-101',d.events,d.losses);
  assert.equal(audit.groups.length,2);
  assert.equal(audit.coverage?.toFixed(2),'40.00');
  assert.equal(balance.loss?.toFixed(2),'100.00');
  assert.equal(balance.pending,2);
  assert.equal(balance.pendingKg,audit.reviewKg);
  d.losses[1].weight_kg=null;
  assert.equal(audit101(d,d).coverage,null);
  applyEvidence101(d,'res-101',null);
  assert.equal(machineBalance('res-101',d.events,d.losses).pending,3);
});

import {compareReference} from './evidence101';
test('Conferência do Iniflex separa ausência, zero e diferença em pontos percentuais',()=>{
  assert.deepEqual(compareReference(85.5,'86,12%'),{status:'compared',difference:-0.62});
  assert.deepEqual(compareReference(105,'100.00'),{status:'compared',difference:5});
  assert.deepEqual(compareReference(0,'0'),{status:'compared',difference:0});
  assert.equal(compareReference(null,'0').status,'pending');
  assert.equal(compareReference(85,'  ').status,'empty');
  assert.equal(compareReference(85,'1.000,00').status,'invalid');
});
