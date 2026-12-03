import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRange, matchPreset, presetRange, todayBrt } from './periods';
import { shiftIdAt, shiftOfEvent } from './irog/shiftOf';

// quarta-feira, 03/12/2026, 01:30 em Brasília (04:30 UTC)
const NOW = Date.parse('2026-12-03T04:30:00Z');

test('períodos prontos no horário de Brasília', () => {
  assert.equal(todayBrt(Date.parse('2026-12-03T02:00:00Z')), '2026-12-02'); // 23:00 do dia 02 em Brasília
  assert.deepEqual(presetRange('today', NOW), { startDate: '2026-12-03', endDate: '2026-12-03' });
  assert.deepEqual(presetRange('yesterday', NOW), { startDate: '2026-12-02', endDate: '2026-12-02' });
  assert.deepEqual(presetRange('this_week', NOW), { startDate: '2026-11-30', endDate: '2026-12-03' }); // segunda a hoje
  assert.deepEqual(presetRange('last_week', NOW), { startDate: '2026-11-23', endDate: '2026-11-29' });
  assert.deepEqual(presetRange('this_month', NOW), { startDate: '2026-12-01', endDate: '2026-12-03' });
  assert.deepEqual(presetRange('last_month', NOW), { startDate: '2026-11-01', endDate: '2026-11-30' });
  assert.deepEqual(presetRange('last_30', NOW), { startDate: '2026-11-04', endDate: '2026-12-03' });
  assert.deepEqual(presetRange('last_month', Date.parse('2026-03-10T12:00:00Z')), { startDate: '2026-02-01', endDate: '2026-02-28' });
  assert.equal(matchPreset({ startDate: '2026-11-01', endDate: '2026-11-30' }, NOW), 'last_month');
  assert.equal(matchPreset({ startDate: '2026-11-02', endDate: '2026-11-30' }, NOW), null);
});

test('turno pelo horário de início (mesma regra do banco), inclusive o que passa da meia-noite', () => {
  const shifts = [
    { id: 't1', start_time: '06:00:00', end_time: '14:00:00' },
    { id: 't2', start_time: '14:00:00', end_time: '22:00:00' },
    { id: 't3', start_time: '22:00:00', end_time: '06:00:00' },
  ];
  const at = (hhmm: string) => new Date(Date.parse(`2026-11-30T${hhmm}:00-03:00`)).toISOString();
  assert.equal(shiftIdAt(at('06:00'), shifts), 't1');
  assert.equal(shiftIdAt(at('13:59'), shifts), 't1');
  assert.equal(shiftIdAt(at('14:00'), shifts), 't2');
  assert.equal(shiftIdAt(at('23:10'), shifts), 't3');
  assert.equal(shiftIdAt(at('03:35'), shifts), 't3');
  assert.equal(shiftIdAt(null, shifts), null);
  assert.equal(shiftIdAt(at('03:35'), [shifts[0]]), null); // fora de qualquer turno
  // o turno gravado prevalece; sem ele, deriva do horário
  assert.equal(shiftOfEvent({ shift_id: 't2', started_at: at('07:00') }, shifts), 't2');
  assert.equal(shiftOfEvent({ shift_id: null, started_at: at('07:00') }, shifts), 't1');
});

test('período padrão: mês atual; nos 6 primeiros dias, o mês anterior completo', () => {
  assert.deepEqual(defaultRange(NOW), { startDate: '2026-11-01', endDate: '2026-11-30' }); // 03/12
  assert.deepEqual(defaultRange(Date.parse('2026-12-15T12:00:00Z')), { startDate: '2026-12-01', endDate: '2026-12-15' });
});
