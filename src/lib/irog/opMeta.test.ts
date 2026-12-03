import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOpMetaIndex } from './opMeta';
import { calculateIrogGrain } from './engine';

test('meta da OP: kg planejado ÷ tempo previsto, validada pela mediana da máquina', () => {
  const ops = [
    { order_number: '1', resource_id: 'r201', planned_weight_kg: 100, planned_minutes: 60 }, // 100 kg/h
    { order_number: '2', resource_id: 'r201', planned_weight_kg: 120, planned_minutes: 60 }, // 120
    { order_number: '3', resource_id: 'r201', planned_weight_kg: 80, planned_minutes: 60 }, // 80
    { order_number: '4', resource_id: 'r201', planned_weight_kg: 2295, planned_minutes: 1 }, // 137.700 kg/h → suspeita
    { order_number: '5', resource_id: 'r201', planned_weight_kg: 100, planned_minutes: 0 }, // sem tempo
  ];
  const idx = buildOpMetaIndex(ops);
  assert.equal(idx.rate('1', 'r201'), 100);
  assert.equal(idx.rate('4', 'r201'), null); // fora de 1/4–4× a mediana (110)
  assert.equal(idx.rate('5', 'r201'), null);
  assert.equal(idx.rate('1', 'outra'), null);
  assert.equal(idx.rate(null, 'r201'), null);
  assert.equal(idx.bounds.get('r201')!.median, 110);
});

test('IROG 1.5: desempenho pela meta da OP; oficial da engenharia vence; sem meta usa o provisório', () => {
  const base = {
    resourceId: 'r', date: '2026-03-10', shiftId: null, calendarMinutes: 600, losses: [], downtime: [], qualityBasis: 'weight' as const,
    window: { startMs: Date.parse('2026-03-10T03:00:00Z'), endMs: Date.parse('2026-03-11T03:00:00Z') },
  };
  const fact = (id: string, kg: number, rate: number | null, h0: number, h1: number) => ({
    id, productId: 'p', stepId: 's', quantity: kg, unit: 'kg', weightKg: kg, opRateKgPerHour: rate,
    startMs: Date.parse(`2026-03-10T${String(h0).padStart(2, '0')}:00:00Z`), endMs: Date.parse(`2026-03-10T${String(h1).padStart(2, '0')}:00:00Z`),
  });
  const provisional = [{ productId: 'p', stepId: 's', type: 'rate_per_hour' as const, value: 50, unit: 'kg', provisional: true }];

  // 400 kg em 5 h com meta da OP 100 kg/h → 4 h padrão ÷ 5 h operando = 80%
  const a = calculateIrogGrain({ ...base, standards: provisional, production: [fact('a', 400, 100, 10, 15)] });
  assert.ok(Math.abs(a.performance! - 0.8) < 1e-9);
  assert.deepEqual(a.totals.basisKg, { official: 0, op: 400, provisional: 0 });

  // sem meta da OP → padrão provisório (50 kg/h): 400 kg = 8 h padrão ÷ 5 h = 160%
  const b = calculateIrogGrain({ ...base, standards: provisional, production: [fact('b', 400, null, 10, 15)] });
  assert.ok(Math.abs(b.performance! - 1.6) < 1e-9);
  assert.equal(b.totals.basisKg!.provisional, 400);

  // padrão OFICIAL (80 kg/h) vence a meta da OP
  const official = [{ productId: 'p', stepId: 's', type: 'rate_per_hour' as const, value: 80, unit: 'kg' }];
  const c = calculateIrogGrain({ ...base, standards: official, production: [fact('c', 400, 100, 10, 15)] });
  assert.ok(Math.abs(c.performance! - 1.0) < 1e-9);
  assert.equal(c.totals.basisKg!.official, 400);
});
