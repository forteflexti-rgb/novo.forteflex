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

import { splitDowntimeByDay } from './downtimeSplit';

test('parada de vários dias é dividida pelos dias que atravessou (total igual)', () => {
  // 01/05 20:00 → 03/05 08:00 (Brasília) = 36 h = 2.160 min: 4 h no dia 1, 24 h no dia 2, 8 h no dia 3
  const rows = [
    { id: 'd1', production_date: '2026-05-01', duration_minutes: 2160, started_at: '2026-05-01T23:00:00Z', ended_at: '2026-05-03T11:00:00Z' },
    { id: 'd2', production_date: '2026-05-01', duration_minutes: 30, started_at: '2026-05-01T13:00:00Z', ended_at: '2026-05-01T13:30:00Z' },
    { id: 'd3', production_date: '2026-05-01', duration_minutes: 50, started_at: null, ended_at: null },
  ];
  const out = splitDowntimeByDay(rows);
  const d1 = out.filter((r) => r.id.startsWith('d1#'));
  assert.deepEqual(d1.map((r) => [r.production_date, r.duration_minutes]), [['2026-05-01', 240], ['2026-05-02', 1440], ['2026-05-03', 480]]);
  assert.equal(out.find((r) => r.id === 'd2')!.duration_minutes, 30);
  assert.equal(out.find((r) => r.id === 'd3')!.duration_minutes, 50);
  // sem fim apontado: usa início + duração
  const s = splitDowntimeByDay([{ id: 'x', production_date: '2026-05-01', duration_minutes: 120, started_at: '2026-05-02T02:00:00Z' }]);
  assert.deepEqual(s.map((r) => [r.production_date, r.duration_minutes]), [['2026-05-01', 60], ['2026-05-02', 60]]);
});

test('parada longa conta só dentro dos turnos programados da máquina', () => {
  // máquina com 2 turnos (06–14 e 14–22, Brasília) de seg a sex; parada de sex 10:00 a seg 08:00
  const win = (date: string): Array<[number, number]> => {
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 6) return [];
    const d0 = Date.parse(`${date}T00:00:00Z`) + 3 * 3600000;
    return [[d0 + 6 * 3600000, d0 + 14 * 3600000], [d0 + 14 * 3600000, d0 + 22 * 3600000]];
  };
  const rows = [{ id: 'p', resource_id: 'm', production_date: '2026-05-08', duration_minutes: 70 * 60, started_at: '2026-05-08T13:00:00Z', ended_at: '2026-05-11T11:00:00Z' }];
  const out = splitDowntimeByDay(rows, (_r, d) => win(d));
  // sexta 10:00–22:00 = 12 h; sábado e domingo sem turno; segunda 06:00–08:00 = 2 h
  assert.deepEqual(out.map((r) => [r.production_date, r.duration_minutes]), [['2026-05-08', 720], ['2026-05-11', 120]]);
  // máquina sem calendário (null): só divide pelos dias
  const free = splitDowntimeByDay(rows, () => null);
  assert.equal(free.reduce((s, r) => s + r.duration_minutes, 0), 4200);
});

test('parada que cobre o turno inteiro desconta o intervalo (fração programada da janela)', () => {
  const d0 = Date.parse('2026-05-08T00:00:00Z') + 3 * 3600000;
  // turno 06–14 (480 min) com 60 min de intervalo → 420 programados
  const out = splitDowntimeByDay(
    [{ id: 'p', resource_id: 'm', production_date: '2026-05-08', duration_minutes: 1560, started_at: '2026-05-08T03:00:00Z', ended_at: '2026-05-09T05:00:00Z' }],
    (_r, d) => (d === '2026-05-08' ? [[d0 + 6 * 3600000, d0 + 14 * 3600000, 420 / 480]] : []),
  );
  assert.deepEqual(out.map((r) => [r.production_date, r.duration_minutes]), [['2026-05-08', 420]]);
});

test('OP repetida na mesma máquina não escolhe a primeira etapa, mesmo com tempo ausente', () => {
  const a = { order_number: '1', resource_id: 'a', planned_weight_kg: 60, planned_minutes: 60 };
  for (const minutes of [0, 30, 60]) {
    const b = { ...a, planned_minutes: minutes };
    for (const list of [[a,b],[b,a],[a,b,a]]) {
      const index = buildOpMetaIndex([...list, {...a,resource_id:'b'}]);
      assert.equal(index.rate('1','a'), null);
      assert.equal(index.rate('1','b'), 60);
    }
  }
});
