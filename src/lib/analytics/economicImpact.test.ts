import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateEconomicImpact } from './economicImpact';

test('calcula impacto econômico apenas quando parâmetros explícitos são informados', () => {
  const noParams = calculateEconomicImpact({
    lossKg: 1500,
    unplannedDowntimeMinutes: 600,
    params: { costPerKgLoss: null, costPerHourDowntime: null },
  });
  assert.equal(noParams.totalEstimatedImpact, null);
  assert.equal(noParams.classification, 'Sem Parâmetros de Custo');

  const withParams = calculateEconomicImpact({
    lossKg: 1500,
    unplannedDowntimeMinutes: 600, // 10h
    params: { costPerKgLoss: 12.5, costPerHourDowntime: 250 },
  });
  assert.equal(withParams.estimatedLossCost, 18750);
  assert.equal(withParams.estimatedDowntimeCost, 2500);
  assert.equal(withParams.totalEstimatedImpact, 21250);
  assert.equal(withParams.classification, 'Estimativa Gerencial');
});
