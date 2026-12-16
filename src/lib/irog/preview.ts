import type { OperatorRankingRow } from '../../types';

export const previewNote = 'A prévia considera apenas perdas vinculadas e com peso informado. Pode cair após a conferência. Resultados parciais ficam fora do ranking e das comparações de evolução.';

export function previewText(row: OperatorRankingRow | null | undefined, key: 'qualityPercent' | 'efficiencyIndexPercent') {
  const value = row?.preview?.[key];
  return value == null ? 'Indisponível' : value.toLocaleString('pt-BR', {maximumFractionDigits: 2}) + '% · Parcial';
}
