/**
 * Material acabado por etapa (09/12/2026) — reproduz o relatório do Iniflex RPCP147 "Relação de OPs Apontadas –
 * Última Etapa": cada OP conta UMA vez, só o que foi apontado na ÚLTIMA etapa do roteiro dela (o produto que sai
 * para faturamento). Ex.: bobina de carcaça termina na extrusora; saco termina no corte e solda; filme técnico
 * termina na rebobinadeira.
 *
 * Última etapa = maior seq_etapa da OP no Iniflex (EXP_ORDEM_PRODUCAO_V1 → production_order_operations).
 * Peso = peso líquido apontado; quantidade = na unidade do apontamento (m, milheiro, kg). A API do Iniflex manda a
 * quantidade sem casas decimais: o milheiro pode diferir do RPCP147 no arredondamento (o peso bate).
 */
import type { IrogSourceData } from './overview';

type Ev = IrogSourceData['events'][number];

export interface FinishedOrder {
  orderNumber: string;
  product: string;
  customer: string | null;
  lastEndAt: string | null;
  kg: number;
  quantity: number;
  unit: string;
}
export interface FinishedByResource {
  resourceId: string;
  code: string;
  name: string;
  stepCode: string;
  kg: number;
  /** Soma por unidade do apontamento (nunca mistura unidades). */
  volumes: Array<{ unit: string; quantity: number }>;
  orders: FinishedOrder[];
}
export interface FinishedGoods {
  byResource: FinishedByResource[];
  totalKg: number;
  /** OPs apontadas no período sem roteiro sincronizado do Iniflex (não dá para saber a última etapa). */
  ordersWithoutRoute: number;
}

export function buildFinishedGoods(data: IrogSourceData, events: Ev[]): FinishedGoods {
  const ops = data.orderOperations ?? [];
  const numberById = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));
  const customerByNumber = new Map((data.orders ?? []).map((o: any) => [o.order_number, o.customer_name ?? null]));
  const productName = new Map(data.products.map((p) => [p.id, p.name]));
  const resById = new Map(data.resources.map((r) => [r.id, r]));

  // última etapa de cada OP: máquinas da operação de maior seq
  const lastStep = new Map<string, { seq: number; step: string; resources: Set<string> }>();
  for (const o of ops) {
    const seq = Number((o as any).step_seq ?? NaN);
    if (!Number.isFinite(seq)) continue;
    const cur = lastStep.get(o.order_number);
    if (!cur || seq > cur.seq) lastStep.set(o.order_number, { seq, step: o.step_code, resources: new Set([o.resource_code]) });
    else if (seq === cur.seq) cur.resources.add(o.resource_code);
  }

  const without = new Set<string>();
  const acc = new Map<string, FinishedByResource & { byOrder: Map<string, FinishedOrder> }>();
  for (const e of events) {
    if (e.source === 'demo' || !e.order_id) continue;
    const num = numberById.get(e.order_id);
    if (!num) continue;
    const last = lastStep.get(num);
    if (!last) { without.add(num); continue; }
    const res = resById.get(e.resource_id);
    if (!res || !last.resources.has(res.code)) continue;
    let r = acc.get(res.id);
    if (!r) {
      r = { resourceId: res.id, code: res.code, name: res.name, stepCode: last.step, kg: 0, volumes: [], orders: [], byOrder: new Map() };
      acc.set(res.id, r);
    }
    const kg = Number(e.net_weight_kg ?? 0);
    const q = Number(e.quantity ?? 0);
    const unit = (e.unit || '').toLowerCase();
    r.kg += kg;
    const v = r.volumes.find((x) => x.unit === unit);
    if (v) v.quantity += q;
    else if (unit) r.volumes.push({ unit, quantity: q });
    const key = `${num}|${unit}`;
    let o = r.byOrder.get(key);
    if (!o) {
      o = { orderNumber: num, product: (e.product_id && productName.get(e.product_id)) || '—', customer: customerByNumber.get(num) ?? null, lastEndAt: null, kg: 0, quantity: 0, unit };
      r.byOrder.set(key, o);
    }
    o.kg += kg;
    o.quantity += q;
    if (e.ended_at && (!o.lastEndAt || Date.parse(e.ended_at) > Date.parse(o.lastEndAt))) o.lastEndAt = e.ended_at;
  }

  const byResource = [...acc.values()]
    .map(({ byOrder, ...r }) => ({
      ...r,
      kg: Number(r.kg.toFixed(3)),
      volumes: r.volumes.map((v) => ({ unit: v.unit, quantity: Number(v.quantity.toFixed(3)) })),
      orders: [...byOrder.values()].sort((a, b) => a.orderNumber.localeCompare(b.orderNumber, 'pt-BR', { numeric: true })),
    }))
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
  return { byResource, totalKg: Number(byResource.reduce((s, r) => s + r.kg, 0).toFixed(3)), ordersWithoutRoute: without.size };
}
