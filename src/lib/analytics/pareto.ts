/**
 * Pareto: ordena as causas do maior para o menor valor e acumula o percentual.
 * Classe A = causas que, somadas, chegam a 80% do total (inclui a que cruza os 80%).
 * Os percentuais ficam com precisão total; arredondar só na tela.
 */
export interface ParetoInput {
  key: string;
  label: string;
  value: number;
  /** Quantos registros compõem a causa. */
  count?: number;
  /** Causa sem identificação (ex.: "Sem motivo informado"): entra no total, mas é marcada. */
  unidentified?: boolean;
}

export interface ParetoRow extends ParetoInput {
  count: number;
  sharePct: number;
  cumulativePct: number;
  classA: boolean;
}

export interface ParetoResult {
  rows: ParetoRow[];
  total: number;
  totalCount: number;
  /** Parte do total sem causa identificada (%). */
  unidentifiedPct: number;
}

export function pareto(items: ParetoInput[], limit = 80): ParetoResult {
  const merged = new Map<string, ParetoInput & { count: number }>();
  for (const it of items) {
    if (!(it.value > 0)) continue;
    const cur = merged.get(it.key);
    if (cur) {
      cur.value += it.value;
      cur.count += it.count ?? 1;
    } else merged.set(it.key, { ...it, count: it.count ?? 1 });
  }
  const sorted = [...merged.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'pt-BR'));
  const total = sorted.reduce((s, r) => s + r.value, 0);
  let acc = 0;
  let prevCum = 0;
  const rows: ParetoRow[] = sorted.map((r) => {
    acc += r.value;
    const cumulativePct = total > 0 ? (acc / total) * 100 : 0;
    const row = { ...r, sharePct: total > 0 ? (r.value / total) * 100 : 0, cumulativePct, classA: prevCum < limit - 1e-9 };
    prevCum = cumulativePct;
    return row;
  });
  const unidentified = rows.filter((r) => r.unidentified).reduce((s, r) => s + r.value, 0);
  return {
    rows,
    total,
    totalCount: rows.reduce((s, r) => s + r.count, 0),
    unidentifiedPct: total > 0 ? (unidentified / total) * 100 : 0,
  };
}

/** Mantém as N maiores causas e junta o resto em "Demais" (para o gráfico não ficar ilegível). */
export function topWithOthers(result: ParetoResult, n: number): ParetoRow[] {
  if (result.rows.length <= n) return result.rows;
  const head = result.rows.slice(0, n);
  const tail = result.rows.slice(n);
  const value = tail.reduce((s, r) => s + r.value, 0);
  return [
    ...head,
    {
      key: '__demais__',
      label: `Demais (${tail.length})`,
      value,
      count: tail.reduce((s, r) => s + r.count, 0),
      sharePct: result.total > 0 ? (value / result.total) * 100 : 0,
      cumulativePct: 100,
      classA: false,
    },
  ];
}
