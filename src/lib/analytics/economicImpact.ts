/**
 * Motor de Inteligência Econômica e Custos Estimados (FASE 15).
 * Nunca inventa custos: exige parâmetros explícitos de custo/kg e custo/hora-máquina.
 * Todos os valores são classificados explicitamente como "Estimativa Gerencial".
 */

export interface EconomicParams {
  costPerKgLoss: number | null; // R$/kg perdido
  costPerHourDowntime: number | null; // R$/hora parada não planejada
}

export interface EconomicImpactResult {
  totalLossKg: number;
  totalUnplannedDowntimeMinutes: number;
  estimatedLossCost: number | null;
  estimatedDowntimeCost: number | null;
  totalEstimatedImpact: number | null;
  classification: 'Estimativa Gerencial' | 'Sem Parâmetros de Custo';
}

export function calculateEconomicImpact(input: {
  lossKg: number;
  unplannedDowntimeMinutes: number;
  params: EconomicParams;
}): EconomicImpactResult {
  const lossKg = Math.max(0, Number(input.lossKg) || 0);
  const mins = Math.max(0, Number(input.unplannedDowntimeMinutes) || 0);
  const cKg = input.params.costPerKgLoss;
  const cHr = input.params.costPerHourDowntime;

  const estimatedLossCost = cKg !== null && Number.isFinite(cKg) && cKg > 0 ? Math.round(lossKg * cKg * 100) / 100 : null;
  const estimatedDowntimeCost =
    cHr !== null && Number.isFinite(cHr) && cHr > 0 ? Math.round((mins / 60) * cHr * 100) / 100 : null;

  const hasAny = estimatedLossCost !== null || estimatedDowntimeCost !== null;
  const totalEstimatedImpact = hasAny
    ? Math.round(((estimatedLossCost ?? 0) + (estimatedDowntimeCost ?? 0)) * 100) / 100
    : null;

  return {
    totalLossKg: Math.round(lossKg * 100) / 100,
    totalUnplannedDowntimeMinutes: Math.round(mins),
    estimatedLossCost,
    estimatedDowntimeCost,
    totalEstimatedImpact,
    classification: hasAny ? 'Estimativa Gerencial' : 'Sem Parâmetros de Custo',
  };
}
