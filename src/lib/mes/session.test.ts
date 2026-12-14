import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newSession,
  recordEvent,
  elapsedTimes,
  restoreSession,
  updateJournal,
  type SessionEvent,
} from './session';

const create = () => newSession('s', '101', 'op', 'etapa');
const event = (action: SessionEvent['action'], minute: number, reason?: string): SessionEvent => ({
  id: action + minute,
  action,
  operator: 'teste',
  at: minute * 60000,
  reason,
});
const start = event('iniciar', 0);
const pause = event('pausar', 10, 'inspeção');

test('MES separa tempos, preserva o histórico e aceita reenvio idêntico após encerrar', () => {
  const initial = create();
  const closed = [start, pause, event('retomar', 15), event('encerrar', 30)].reduce(recordEvent, initial);
  assert.equal(closed.workedMs, 25 * 60000);
  assert.equal(closed.pausedMs, 5 * 60000);
  assert.equal(initial.events.length, 0);
  assert.equal(recordEvent(closed, pause), closed);
  assert.throws(() => recordEvent(closed, event('retomar', 31)), /Transição/);
});

test('MES bloqueia transições inválidas, colisões, pausa sem motivo e eventos retroativos', () => {
  assert.throws(() => recordEvent(create(), pause), /Transição/);
  const active = recordEvent(create(), start);
  assert.throws(() => recordEvent(active, event('iniciar', 1)), /Transição/);
  assert.throws(() => recordEvent(active, { ...start, operator: 'outro' }), /reutilizado/);
  assert.throws(() => recordEvent(active, event('pausar', 1)), /motivo/);
  const paused = recordEvent(active, pause);
  assert.throws(() => recordEvent(paused, event('retomar', 5)), /anterior/);
  assert.equal(recordEvent(paused, event('encerrar', 13)).pausedMs, 180000);
});

test('restauração recalcula totais e rejeita histórico de outro operador', () => {
  const paused = [start, pause].reduce(recordEvent, create());
  const restored = restoreSession({ ...paused, workedMs: 99 }, 'teste');
  assert.deepEqual(elapsedTimes(restored, 12 * 60000), { worked: 600000, paused: 120000 });
  assert.throws(() => restoreSession(paused, 'outro'), /Operador/);
  const end = recordEvent(restored, event('encerrar', 14));
  assert.deepEqual(elapsedTimes(end, 20 * 60000), { worked: 600000, paused: 240000 });
});

test('uma aba desatualizada não substitui o histórico', () => {
  const history = updateJournal([], null, start, create());
  assert.throws(() => updateJournal(history, null, start, create()), /Outra aba/);
  const paused = updateJournal(history, history[0], pause, history[0]);
  assert.throws(() => updateJournal(paused, history[0], event('encerrar', 12), history[0]), /Outra aba/);
});
