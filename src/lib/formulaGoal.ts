/**
 * Situação de um valor frente à meta de uma fórmula.
 * - direction "maior": quanto maior melhor (produção, kg/h); "menor": quanto menor melhor (perda, parada).
 * - gap: quanto falta, na unidade da fórmula (0 quando atingida).
 * - attainment: % de atingimento (100 = na meta).
 */
export function goalStatus(value: number | null, goal: number | null, direction: 'maior' | 'menor') {
  if (value === null || goal === null || !Number.isFinite(value) || !Number.isFinite(goal)) return null;
  const ok = direction === 'maior' ? value >= goal : value <= goal;
  const gap = direction === 'maior' ? goal - value : value - goal;
  let attainment: number | null;
  if (direction === 'maior') attainment = goal !== 0 ? (value / goal) * 100 : null;
  else attainment = value > 0 ? (goal / value) * 100 : 100;
  return { ok, gap: ok ? 0 : gap, attainment };
}
