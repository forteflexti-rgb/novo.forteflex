/**
 * Semântica das quantidades de production_records.
 *
 * O Iniflex NÃO informa quantidade aprovada: nos registros vindos dele (iniflex_api,
 * iniflex_report) a reconstrução grava approved_quantity = produced_quantity, e a perda chega à
 * parte (loss_events, em kg) em loss_quantity. Usar approved_quantity direto mostraria
 * "aprovado = produzido" e qualidade 100%. Para essas origens, aprovado = produzido − perda —
 * a mesma base de qualidade do IROG ((kg − perda) ÷ kg).
 *
 * Registros lançados no app (sem essa origem) mantêm o aprovado digitado.
 */
export const APPROVED_DERIVED_SOURCES: ReadonlySet<string> = new Set(['iniflex_api', 'iniflex_report']);

export interface QuantityFields {
  source?: string | null;
  produced_quantity: number;
  approved_quantity: number;
  loss_quantity: number;
}

/** O aprovado deste registro é derivado (produzido − perda) e não informado pela origem? */
export const isApprovedDerived = (r: Pick<QuantityFields, 'source'>): boolean => APPROVED_DERIVED_SOURCES.has(r.source ?? '');

/**
 * Aprovado do registro, SEM limitar a zero: um registro só de perda (produzido 0) fica negativo,
 * para que a soma de um período dê exatamente Σ produzido − Σ perda. Limite a zero só o total
 * apresentado (ver approvedTotalForDisplay).
 */
export function approvedQuantityOf(r: QuantityFields): number {
  const produced = Number(r.produced_quantity) || 0;
  if (isApprovedDerived(r)) return produced - (Number(r.loss_quantity) || 0);
  return Number(r.approved_quantity) || 0;
}

/** Total de aprovado para exibição: nunca negativo. */
export const approvedTotalForDisplay = (sum: number): number => Math.max(0, sum);
