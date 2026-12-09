import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFinishedGoods } from './finishedGoods.ts';

// Casos do RPCP147 de 01–09/12/2026 (sem nomes de pessoas)
const ev = (id: string, order: string, res: string, kg: number, q: number, unit: string, end: string) => ({
  id, resource_id: res, step_id: null, product_id: 'p', shift_id: null, operator_id: null, order_id: order,
  production_date: end.slice(0, 10), started_at: null, ended_at: `${end}:00-03:00`, worked_minutes: null,
  quantity: q, unit, net_weight_kg: kg, source: 'iniflex_api', operator_name: null,
});
const op = (n: string, step: string, seq: number, code: string) => ({
  order_number: n, resource_id: null, resource_code: code, step_code: step, step_seq: seq,
  planned_weight_kg: null, planned_minutes: null, planned_quantity: null, status: null,
});
const data: any = {
  products: [{ id: 'p', name: 'Produto' }],
  resources: [
    { id: 'r101', code: '101', name: '101 - EXT' }, { id: 'r301', code: '301', name: '301 - REB' },
    { id: 'r501', code: '501', name: '501 - C&S LATERAL' }, { id: 'r502', code: '502', name: '502 - C&S FUNDO' },
  ],
  orders: [{ id: 'o69', order_number: '11569' }, { id: 'o42', order_number: '11442' }, { id: 'o33', order_number: '11533' }, { id: 'o99', order_number: '99999' }],
  orderOperations: [
    op('11569', '10', 1, '101'), // bobina de carcaça: termina na extrusora
    op('11442', '10', 1, '101'), op('11442', '50', 3, '502'), // saco: extrusora → corte e solda fundo
    op('11533', '10', 1, '101'), op('11533', '30', 2, '301'), // filme: extrusora → rebobinadeira
  ],
};
const events = [
  ev('a', 'o69', 'r101', 300.2, 10800, 'mt', '2026-12-08T11:50'),
  ev('b', 'o69', 'r101', 294.5, 10592, 'mt', '2026-12-08T20:15'),
  ev('c', 'o42', 'r101', 1500, 60000, 'mt', '2026-12-02T10:00'), // extrusão de OP que segue: NÃO é acabado
  ev('d', 'o42', 'r502', 1416.1, 323, 'mil', '2026-12-03T09:50'),
  ev('e', 'o33', 'r301', 321.1, 321.1, 'kg', '2026-12-05T10:10'),
  ev('f', 'o99', 'r101', 50, 1000, 'mt', '2026-12-05T10:10'), // OP sem roteiro sincronizado
];

test('material acabado: cada OP só na última etapa do roteiro (RPCP147)', () => {
  const g = buildFinishedGoods(data, events as any);
  const by = Object.fromEntries(g.byResource.map((r) => [r.code, r]));
  assert.deepEqual(Object.keys(by), ['101', '301', '502']);
  assert.equal(by['101'].kg, 594.7); // só a 11569 (a extrusão da 11442 não conta)
  assert.deepEqual(by['101'].volumes, [{ unit: 'mt', quantity: 21392 }]);
  assert.equal(by['101'].orders.length, 1);
  assert.equal(by['502'].kg, 1416.1);
  assert.deepEqual(by['502'].volumes, [{ unit: 'mil', quantity: 323 }]);
  assert.equal(by['301'].kg, 321.1);
  assert.equal(g.totalKg, 594.7 + 1416.1 + 321.1);
  assert.equal(g.ordersWithoutRoute, 1);
  assert.equal(by['101'].orders[0].lastEndAt, '2026-12-08T20:15:00-03:00');
});
