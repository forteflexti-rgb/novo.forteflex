/** Tabelas de apontamento que têm a coluna "source". */
export const SOURCED_TABLES = new Set(['production_events', 'loss_events', 'downtime_records', 'production_records']);

// Dados oficiais para os indicadores industriais. A contingência tem consulta própria.
export function activeSource<Q extends { eq: (field: string,value:string) => Q }>(q: Q): Q {
  return q.eq('source','iniflex_api');
}
export const SUPERSEDED_SUFFIX = '_substituido';
