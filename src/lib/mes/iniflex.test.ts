import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeFeed, type Entry, type Feed } from './iniflex';

const date = '2026-12-14';
const e: Entry = {
  id: '1',
  source: 'iniflex_api',
  source_ref: 'ref',
  resource_id: '101',
  order_id: 'o',
  production_date: date,
  ended_at: date,
  net_weight_kg: 12,
  quantity: 500,
  unit: 'mt',
};
const feed: Feed = {
  Produção: [e],
  Perda: [{ ...e, weight_kg: 1 }],
  Parada: [{ ...e, status: 'open', duration_minutes: 0 }],
  orders: new Map([['o', 'OP123']]),
  runs: null,
};
test('conta cada referência por tipo e mantém produção e perdas separadas', () => {
  const result = summarizeFeed(
    {
      ...feed,
      Produção: [
        e,
        e,
        ...['demo', 'manual', 'iniflex_report', 'iniflex_api_substituido'].map((source) => ({
          ...e,
          source,
          source_ref: source,
        })),
      ],
    },
    date,
  );
  assert.equal(result.rows.length, 3);
  assert.equal(result.production, 12);
  assert.equal(result.loss, 1);
  assert.equal(result.open, 1);
});
test('filtra todos os tipos por dia, máquina e OP', () => {
  assert.equal(summarizeFeed(feed, date, '101', 'op12').rows.length, 3);
  assert.equal(summarizeFeed(feed, date, '201').rows.length, 0);
  assert.equal(summarizeFeed(feed, date, '', '999').rows.length, 0);
  assert.equal(summarizeFeed(feed, '2026-12-15').production, null);
});
test('não converte quantidade em metros nem completa peso parcial com zero', () => {
  const result = summarizeFeed(
    {
      ...feed,
      Produção: [e, { ...e, source_ref: '2', net_weight_kg: null, order_id: null }],
      Perda: [{ ...e, weight_kg: 0 }],
    },
    date,
  );
  assert.equal(result.production, null);
  assert.equal(result.unknown, 1);
  assert.equal(result.loss, 0);
});
test('apontamento aberto fica visível sem entrar no peso encerrado', () => {
  const result = summarizeFeed({ ...feed, Produção: [{ ...e, ended_at: null }] }, date);
  assert.equal(result.production, null);
  assert.equal(result.rows.length, 3);
});

import { monitorMachines, dayClosed } from './monitor';
const machines = ['101', '201'].map((id) => ({ id, name: id, code: id, active: true }));
const closed = { ...e, started_at: date + 'T06:00:00-03:00', ended_at: date + 'T07:00:00-03:00' };
test('ritmo usa união de períodos, mantém pesos e não soma referência duplicada', () => {
  const overlap = {
    ...closed,
    source_ref: 'ref2',
    started_at: date + 'T06:30:00-03:00',
    ended_at: date + 'T07:30:00-03:00',
  };
  const [first, second] = monitorMachines({ ...feed, Produção: [closed, closed, overlap] }, date, machines);
  assert.equal(first.minutes, 90);
  assert.equal(first.rate, 16);
  assert.equal(first.kg, 24);
  assert.equal(first.state, 'Parada em aberto');
  assert.equal(second.state, 'Sem apontamento');
  assert.equal(second.kg, null);
});
test('eventos em aberto conflitantes são destacados e a OP filtra máquinas', () => {
  const rows = monitorMachines({ ...feed, Produção: [{ ...closed, ended_at: null }] }, date, machines, '', '123');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, 'Conferir simultaneidade');
  assert.equal(rows[0].rate, null);
  assert.deepEqual(rows[0].orders, ['OP123']);
});
test('sem início válido não calcula kg/h nem presume que a máquina está ativa', () => {
  const [row] = monitorMachines({ ...feed, Parada: [] }, date, machines);
  assert.equal(row.rate, null);
  assert.equal(row.state, 'Produção registrada');
});
test('fechamento respeita as seis horas de São Paulo no dia seguinte', () => {
  assert.equal(dayClosed(date, Date.parse('2026-12-15T08:59:59Z')), false);
  assert.equal(dayClosed(date, Date.parse('2026-12-15T09:00:00Z')), true);
});

import { shiftWindow, shiftStops } from './shiftStops';
test('turno noturno inclui parada anterior, recorta extremos e evita dupla contagem', () => {
  const { start, end } = shiftWindow(date, { start_time: '21:31:00', end_time: '06:00:00' });
  assert.equal((end - start) / 60000, 509);
  const stop = (ref: string, a: number, b: number) => ({
    ...e,
    source_ref: ref,
    started_at: new Date(a).toISOString(),
    ended_at: new Date(b).toISOString(),
  });
  const result = shiftStops(
    [stop('a', start - 1000, start + 60000), stop('b', start, end + 1000), stop('c', end, end + 1000)],
    start,
    end,
    end,
  );
  assert.equal(result.minutes, 509);
  assert.equal(result.events.length, 2);
  assert.ok(result.events[0].carried);
});
test('parada aberta só conta até a consulta e respeita a máquina', () => {
  const { start, end } = shiftWindow(date, { start_time: '06:00', end_time: '14:21' });
  const stop = { ...e, status: 'open', started_at: new Date(start).toISOString(), ended_at: null };
  assert.equal(
    shiftStops([stop, stop, { ...stop, source_ref: 'other', resource_id: '201' }], start, end, start + 60000)
      .minutes,
    2,
  );
  assert.equal(shiftStops([stop], start, end, start - 1).events.length, 0);
});
