import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalStatus } from './formulaGoal';

test('meta "maior": falta a diferença e o atingimento é valor ÷ meta', () => {
  const s = goalStatus(800, 1000, 'maior')!;
  assert.equal(s.ok, false);
  assert.equal(s.gap, 200);
  assert.equal(s.attainment, 80);
  assert.deepEqual(goalStatus(1200, 1000, 'maior'), { ok: true, gap: 0, attainment: 120 });
});

test('meta "menor" (perda): acima da meta falta reduzir; abaixo está atingida', () => {
  const s = goalStatus(2.97, 1.5, 'menor')!;
  assert.equal(s.ok, false);
  assert.ok(Math.abs(s.gap - 1.47) < 1e-9);
  assert.ok(Math.abs(s.attainment! - 50.505) < 0.01);
  assert.equal(goalStatus(0.5, 1.5, 'menor')!.ok, true);
  assert.equal(goalStatus(0, 1.5, 'menor')!.attainment, 100);
});

test('sem meta ou sem valor: sem situação', () => {
  assert.equal(goalStatus(null, 10, 'maior'), null);
  assert.equal(goalStatus(5, null, 'maior'), null);
});
