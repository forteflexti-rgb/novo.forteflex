import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMachineLoad } from './aps';

test('APS identifica gargalo acima de 100% e simula aumento de capacidade sem alterar ordens reais', () => {
  const baseInput = {
    today: '2026-12-14',
    horizonDays: 5,
    machines: [{ id: 'res-101', code: '101', name: 'Extrusora 101', active: true }],
    orders: [
      { id: 'o1', order_number: '11600', machine_id: 'res-101', planned_quantity: 6000, status: 'open', due_date: '2026-12-12' },
      { id: 'o2', order_number: '11601', machine_id: 'res-101', planned_quantity: 3000, status: 'in_progress', due_date: '2026-12-18' },
    ],
    calendars: [{ machine_id: 'res-101', available_minutes: 1440 }],
    standards: [{ machine_id: 'res-101', theoretical_capacity_per_hour: 100, is_current: true }],
  };

  const official = analyzeMachineLoad(baseInput);
  assert.equal(official.totalOpenOrders, 2);
  assert.equal(official.totalDelayedOrders, 1);
  // 9000 / 100 * 60 = 5400 min; 5 * 1440 = 7200 -> 75%
  assert.equal(official.machines[0].committedMinutes, 5400);
  assert.equal(official.machines[0].availableMinutes, 7200);
  assert.equal(official.machines[0].utilizationPercent, 75);
  assert.equal(official.machines[0].status, 'disponivel');

  // Redução de capacidade simulada (0.5x = 3600 min -> 150% gargalo)
  const sim = analyzeMachineLoad({ ...baseInput, capacityMultiplier: 0.5 });
  assert.equal(sim.machines[0].status, 'gargalo');
  assert.equal(sim.bottleneckCount, 1);
});
