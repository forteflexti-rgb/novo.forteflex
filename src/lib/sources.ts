/**
 * Dados substituídos: quando um período é recarregado de uma fonte melhor (ex.: outubro/2026, que veio
 * da planilha RPCP622/RPCP019 e foi recarregado pela API do Iniflex), os registros antigos NÃO são
 * apagados — a origem ganha o sufixo "_substituido" e eles saem de todas as contas, ficando no banco
 * só para comparação e auditoria.
 */
export const SUPERSEDED_SUFFIX = '_substituido';

/** Tabelas de apontamento que têm a coluna "source". */
export const SOURCED_TABLES = new Set(['production_events', 'loss_events', 'downtime_records', 'production_records']);

/** Filtro PostgREST: mantém origem vazia ou ativa (não substituída). */
export function activeSource<Q extends { or: (f: string) => Q }>(q: Q): Q {
  return q.or(`source.is.null,and(source.neq.demo,source.not.like.*${SUPERSEDED_SUFFIX})`);
}
