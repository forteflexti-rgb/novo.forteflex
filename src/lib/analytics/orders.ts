/**
 * Produção por OP (Iniflex): planejado × produzido ETAPA A ETAPA.
 *
 * Regras (conferidas nos dados reais):
 * - Uma OP passa por várias máquinas e cada etapa traz o mesmo kg planejado (ex.: OP 11431 planeja
 *   1.555 kg na extrusão 101 e 1.555 kg na etapa 502). Somar as etapas contaria o mesmo material
 *   duas vezes — por isso nada é somado entre etapas, a não ser as perdas (cada perda é um material
 *   distinto, descartado naquela etapa).
 * - Produzido = peso líquido (kg) dos apontamentos da OP naquela máquina, desde o início da OP.
 *   O peso é a unidade comum: os apontamentos vêm em kg, milheiro ou metro.
 * - Situação da OP: deduzida das situações das etapas enviadas pelo Iniflex
 *   (E = encerrada, P = em produção, F = em fila). Sem etapas: "Sem roteiro".
 * - Atrasada: prazo (due_date) anterior a hoje e alguma etapa ainda não encerrada.
 */
export interface OrderRow {
  id: string;
  order_number: string;
  product_id: string | null;
  iniflex_status: string | null;
  planned_weight_kg: number | null;
  due_date: string | null;
}

export interface OperationRow {
  order_number: string;
  step_seq: number | null;
  step_code: string | null;
  resource_id: string | null;
  resource_code: string | null;
  planned_weight_kg: number | null;
  planned_minutes: number | null;
  status: string | null;
  status_label: string | null;
  actual_end: string | null;
}

export interface OrderEventRow {
  order_id: string | null;
  resource_id: string | null;
  production_date: string;
  net_weight_kg: number | null;
  worked_minutes?: number | null;
}

export interface OrderLossRow {
  order_id: string | null;
  resource_id: string | null;
  production_date: string;
  weight_kg: number | null;
}

export type OrderSituation = 'encerrada' | 'em_producao' | 'em_fila' | 'sem_roteiro';

export const SITUATION_LABEL: Record<OrderSituation, string> = {
  encerrada: 'Encerrada',
  em_producao: 'Em produção',
  em_fila: 'Em fila',
  sem_roteiro: 'Sem roteiro',
};

export interface OrderStep {
  seq: number;
  stepCode: string | null;
  resourceId: string | null;
  resourceCode: string;
  plannedKg: number | null;
  producedKg: number;
  lossKg: number;
  workedMinutes: number;
  /** produzido ÷ planejado (%); null sem planejado. */
  progressPct: number | null;
  status: string | null;
  statusLabel: string | null;
  /** Etapa que não está no roteiro do Iniflex mas recebeu apontamento. */
  offRoute: boolean;
}

export interface OrderAnalysis {
  id: string;
  orderNumber: string;
  productId: string | null;
  dueDate: string | null;
  plannedKg: number | null;
  situation: OrderSituation;
  late: boolean;
  steps: OrderStep[];
  stepsDone: number;
  stepsTotal: number;
  /** Primeira etapa do roteiro (normalmente a extrusão): onde o material entra. */
  firstStep: OrderStep | null;
  lossKg: number;
  producedInPeriodKg: number;
  lossInPeriodKg: number;
  lastActivity: string | null;
}

export interface OrdersSummary {
  orders: OrderAnalysis[];
  counts: Record<OrderSituation, number> & { total: number; late: number };
  lossKg: number;
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

function situationOf(steps: OrderStep[]): OrderSituation {
  const routed = steps.filter((s) => !s.offRoute);
  if (routed.length === 0) return 'sem_roteiro';
  if (routed.every((s) => s.status === 'E')) return 'encerrada';
  if (routed.some((s) => s.status === 'P' || s.status === 'E')) return 'em_producao';
  return 'em_fila';
}

/**
 * @param orders OPs a analisar (já selecionadas pela tela).
 * @param events Todos os apontamentos dessas OPs (não só os do período), para o acumulado.
 */
export function analyzeOrders(params: {
  orders: OrderRow[];
  operations: OperationRow[];
  events: OrderEventRow[];
  losses: OrderLossRow[];
  resourceCode: (id: string | null) => string;
  period: { startDate: string; endDate: string };
  today: string;
}): OrdersSummary {
  const { period, today } = params;
  const inPeriod = (d: string) => d >= period.startDate && d <= period.endDate;
  const opsByOrder = new Map<string, OperationRow[]>();
  for (const op of params.operations) {
    const list = opsByOrder.get(op.order_number) ?? [];
    list.push(op);
    opsByOrder.set(op.order_number, list);
  }
  const evByOrder = new Map<string, OrderEventRow[]>();
  for (const e of params.events) {
    if (!e.order_id) continue;
    const list = evByOrder.get(e.order_id) ?? [];
    list.push(e);
    evByOrder.set(e.order_id, list);
  }
  const lossByOrder = new Map<string, OrderLossRow[]>();
  for (const l of params.losses) {
    if (!l.order_id) continue;
    const list = lossByOrder.get(l.order_id) ?? [];
    list.push(l);
    lossByOrder.set(l.order_id, list);
  }

  const orders = params.orders.map((o): OrderAnalysis => {
    const ops = [...(opsByOrder.get(o.order_number) ?? [])].sort((a, b) => (a.step_seq ?? 0) - (b.step_seq ?? 0));
    const evs = evByOrder.get(o.id) ?? [];
    const ls = lossByOrder.get(o.id) ?? [];
    const key = (rid: string | null) => rid ?? '?';

    const steps = new Map<string, OrderStep>();
    ops.forEach((op, i) => {
      const k = key(op.resource_id);
      if (steps.has(k)) return; // mesma máquina repetida no roteiro: uma linha só
      steps.set(k, {
        seq: op.step_seq ?? i + 1,
        stepCode: op.step_code,
        resourceId: op.resource_id,
        resourceCode: op.resource_code ?? params.resourceCode(op.resource_id),
        plannedKg: num(op.planned_weight_kg),
        producedKg: 0,
        lossKg: 0,
        workedMinutes: 0,
        progressPct: null,
        status: op.status,
        statusLabel: op.status_label,
        offRoute: false,
      });
    });
    const stepFor = (rid: string | null) => {
      const k = key(rid);
      let s = steps.get(k);
      if (!s) {
        s = { seq: 900 + steps.size, stepCode: null, resourceId: rid, resourceCode: params.resourceCode(rid), plannedKg: null, producedKg: 0, lossKg: 0, workedMinutes: 0, progressPct: null, status: null, statusLabel: null, offRoute: true };
        steps.set(k, s);
      }
      return s;
    };
    let producedInPeriodKg = 0;
    let lossInPeriodKg = 0;
    let lastActivity: string | null = null;
    for (const e of evs) {
      const s = stepFor(e.resource_id);
      const kg = Number(e.net_weight_kg ?? 0);
      s.producedKg += kg;
      s.workedMinutes += Number(e.worked_minutes ?? 0);
      if (inPeriod(e.production_date)) producedInPeriodKg += kg;
      if (!lastActivity || e.production_date > lastActivity) lastActivity = e.production_date;
    }
    for (const l of ls) {
      const s = stepFor(l.resource_id);
      const kg = Number(l.weight_kg ?? 0);
      s.lossKg += kg;
      if (inPeriod(l.production_date)) lossInPeriodKg += kg;
      if (!lastActivity || l.production_date > lastActivity) lastActivity = l.production_date;
    }
    const list = [...steps.values()].sort((a, b) => a.seq - b.seq);
    for (const s of list) s.progressPct = s.plannedKg && s.plannedKg > 0 ? (s.producedKg / s.plannedKg) * 100 : null;
    const routed = list.filter((s) => !s.offRoute);
    const situation = situationOf(list);
    return {
      id: o.id,
      orderNumber: o.order_number,
      productId: o.product_id,
      dueDate: o.due_date,
      plannedKg: num(o.planned_weight_kg),
      situation,
      late: !!o.due_date && o.due_date < today && situation !== 'encerrada' && situation !== 'sem_roteiro',
      steps: list,
      stepsDone: routed.filter((s) => s.status === 'E').length,
      stepsTotal: routed.length,
      firstStep: routed[0] ?? list[0] ?? null,
      lossKg: list.reduce((a, s) => a + s.lossKg, 0),
      producedInPeriodKg,
      lossInPeriodKg,
      lastActivity,
    };
  });

  const counts = { encerrada: 0, em_producao: 0, em_fila: 0, sem_roteiro: 0, total: orders.length, late: 0 };
  for (const o of orders) {
    counts[o.situation]++;
    if (o.late) counts.late++;
  }
  orders.sort((a, b) => Number(b.late) - Number(a.late) || (b.lastActivity ?? '').localeCompare(a.lastActivity ?? '') || b.orderNumber.localeCompare(a.orderNumber, 'pt-BR', { numeric: true }));
  return { orders, counts, lossKg: orders.reduce((a, o) => a + o.lossKg, 0) };
}
