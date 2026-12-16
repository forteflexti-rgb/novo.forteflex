/**
 * Meta da OP do Iniflex como referência do DESEMPENHO do IROG (autorizado em 03/12/2026).
 *
 * Meta = kg planejado ÷ tempo previsto da etapa da OP naquela máquina (EXP_ORDEM_PRODUCAO_V1), em kg/h.
 * Validação por máquina, sem valor inventado: a meta só vale se estiver entre 1/4 e 4× a MEDIANA das
 * metas da própria máquina. Fora disso é dado suspeito da OP (ex.: impressora 201 com tempo previsto
 * de poucos minutos → 137.700 kg/h) e o apontamento cai no padrão provisório, se houver.
 * Na extrusora 101 (mediana ~79 kg/h) a faixa fica ~20–315 kg/h, a mesma ordem da regra do IEO.
 */
export const OP_META_LOW = 0.25;
export const OP_META_HIGH = 4;

export interface OpMetaOperation {
  order_number: string;
  resource_id: string | null;
  planned_weight_kg: number | null;
  planned_minutes: number | null;
}

const rawRate = (op: OpMetaOperation): number | null => {
  const kg = Number(op.planned_weight_kg);
  const min = Number(op.planned_minutes);
  return kg > 0 && min > 0 ? (kg / min) * 60 : null;
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface OpMetaIndex {
  /** Meta validada (kg/h) da OP na máquina, ou null. */
  rate(orderNumber: string | null | undefined, resourceId: string): number | null;
  /** Faixa aceita por máquina (para a memória de cálculo). */
  bounds: Map<string, { median: number; min: number; max: number }>;
}

export function buildOpMetaIndex(ops: OpMetaOperation[]): OpMetaIndex {
  const byRes = new Map<string, number[]>();
  const byKey = new Map<string, number>();
  const seen = new Set<string>();
  for (const op of ops) {
    if (!op.resource_id) continue;
    // Sem uma etapa identificada no apontamento, a ordem das linhas não define a meta.
    const k = `${op.order_number}|${op.resource_id}`;
    const ambiguous = seen.has(k);
    seen.add(k);
    if (ambiguous) byKey.delete(k);
    const r = rawRate(op);
    if (r === null) continue;
    const list = byRes.get(op.resource_id) ?? [];
    list.push(r);
    byRes.set(op.resource_id, list);
    if (!ambiguous) byKey.set(k, r);
  }
  const bounds = new Map<string, { median: number; min: number; max: number }>();
  for (const [res, list] of byRes) {
    const m = median(list)!;
    bounds.set(res, { median: m, min: m * OP_META_LOW, max: m * OP_META_HIGH });
  }
  return {
    bounds,
    rate(orderNumber, resourceId) {
      if (!orderNumber) return null;
      const r = byKey.get(`${orderNumber}|${resourceId}`);
      const b = bounds.get(resourceId);
      if (r === undefined || !b) return null;
      return r >= b.min && r <= b.max ? r : null;
    },
  };
}
