import { buildOpMetaIndex } from './opMeta';
/**
 * Eficiência da Produção — visão POR EQUIPAMENTO (máquinas com turnos do operador: extrusora 101).
 * Mesmas regras do IEO (./extrusion.ts): meta da OP, turnos da máquina, setup à parte.
 * Separa o que é do operador (ritmo, aproveitamento do turno em que estava) do que é da máquina
 * (turnos sem ninguém apontando → disponibilidade, IROG). Função pura, sem acesso a banco.
 */
import { MAX_EVENT_MINUTES, unionMinutes } from './engine';
import { isSetupLoss, machineShiftWindows, opRateKgPerHour, splitShifts } from './extrusion';
import type { IrogSourceData } from './overview';

const BRT_OFFSET_MS = 3 * 3600000;
const brtDate = (ms: number) => new Date(ms - BRT_OFFSET_MS).toISOString().slice(0, 10);

export interface EquipmentEfficiency {
  resourceId: string;
  resourceName: string;
  producedKg: number;
  records: number;
  orders: number;
  /** Horas apontadas (união dos apontamentos da máquina). */
  workedHours: number;
  /** Horas de turno da máquina no período (até agora). */
  scheduledHours: number;
  /** Horas de turno em que alguém apontou (repartidas entre os operadores). */
  operatedShiftHours: number;
  /** Turnos sem nenhum apontamento: conta contra a máquina (IROG), não contra o operador. */
  unmannedHours: number;
  kgPerHour: number | null;
  /** Média real: kg produzido ÷ horas de turno da máquina (inclui parada e turno sem operador). */
  avgKgPerShiftHour: number | null;
  targetKgPerHour: number | null;
  performance: number | null;
  utilization: number | null;
  quality: number | null;
  /** Desempenho × Aproveitamento × Qualidade da equipe na máquina. */
  teamIndex: number | null;
  processLossKg: number;
  setupLossKg: number;
  ordersWithoutTarget: string[];
  daily: Array<{ date: string; kg: number; hours: number; kgPerHour: number | null; targetKgPerHour: number | null }>;
  lossByReason: Array<{ reason: string; kg: number; count: number; isSetup: boolean }>;
  shifts: Array<{ date: string; code: string; scheduledHours: number; workedHours: number; kg: number; operators: string[] }>;
  ordersTable: Array<{ orderNumber: string; product: string; operators: string[]; kg: number; hours: number; kgPerHour: number | null; targetKgPerHour: number | null; targetPercent: number | null; processLossKg: number; setupLossKg: number }>;
}

export function analyzeEquipment(
  data: IrogSourceData,
  resourceId: string,
  period: { startDate: string; endDate: string },
  nowMs: number = Date.now(),
): EquipmentEfficiency {
  const res = data.resources.find((r) => r.id === resourceId);
  const index = buildOpMetaIndex(data.orderOperations??[]);
  const rateFor=(num:string|null|undefined)=>res?.code.trim()==='101'?opRateKgPerHour(data.orderOperations??[],num,resourceId):index.rate(num,resourceId);
  const orderNumber = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));
  const productName = new Map(data.products.map((p) => [p.id, p.name]));
  const reasonName = new Map(data.lossReasons.map((r) => [r.id, r.name]));
  const inPeriod = (d: string) => d >= period.startDate && d <= period.endDate;

  const events = data.events
    .filter((e) => e.resource_id === resourceId && e.source !== 'demo' && e.started_at && e.ended_at)
    .map((e) => {
      const a = Date.parse(e.started_at as string);
      const b = Date.parse(e.ended_at as string);
      const num = e.order_id ? orderNumber.get(e.order_id) ?? null : null;
      return { ...e, a, b, date: brtDate(a), num, kg: Number(e.net_weight_kg ?? 0), rate: rateFor(num), name: e.operator_name?.trim() || '—' };
    })
    .filter((e) => Number.isFinite(e.a) && Number.isFinite(e.b) && e.b > e.a && (e.b - e.a) / 60000 <= MAX_EVENT_MINUTES && inPeriod(e.date));
  const losses = data.losses
    .filter((l) => l.resource_id === resourceId && l.source !== 'demo' && inPeriod(l.production_date))
    .map((l) => ({ ...l, kg: Number(l.weight_kg ?? 0), setup: isSetupLoss(l.reason_id, data.lossReasons) }));

  const hours = (iv: Array<[number, number]>) => (iv.length ? unionMinutes(iv, Math.min(...iv.map((x) => x[0])), Math.max(...iv.map((x) => x[1]))) / 60 : 0);
  const metaOf = (list: typeof events) => {
    const withMeta = list.filter((e) => e.rate !== null);
    const metaMin = withMeta.reduce((s, e) => s + (e.kg / (e.rate as number)) * 60, 0);
    const kgMeta = withMeta.reduce((s, e) => s + e.kg, 0);
    const h = hours(withMeta.map((e) => [e.a, e.b]));
    return { metaMin, kgMeta, h, target: metaMin > 0 ? kgMeta / (metaMin / 60) : null, perf: h > 0 ? metaMin / 60 / h : null };
  };

  // turnos da máquina no período (até agora) e a parte de cada operador
  const pStart = Date.parse(`${period.startDate}T00:00:00-03:00`);
  const pEnd = Date.parse(`${period.endDate}T23:59:59-03:00`);
  const windows = machineShiftWindows(data.operatorShifts ?? [], resourceId, pStart, pEnd)
    .filter((w) => inPeriod(w.date) && w.a < nowMs)
    .map((w) => ({ ...w, net: w.b > nowMs ? Math.max(0, (nowMs - w.a) / 60000) : w.net }));
  const ivByOp = new Map<string, Array<[number, number]>>();
  for (const e of events) ivByOp.set(e.name, [...(ivByOp.get(e.name) ?? []), [e.a, e.b]]);
  const split = splitShifts(windows, ivByOp);
  const operatedMin = [...split.values()].flat().reduce((s, c) => s + c.credited, 0);
  const scheduledMin = windows.reduce((s, w) => s + w.net, 0);

  const kg = events.reduce((s, e) => s + e.kg, 0);
  const workedH = hours(events.map((e) => [e.a, e.b]));
  const m = metaOf(events);
  const processLossKg = losses.filter((l) => !l.setup).reduce((s, l) => s + l.kg, 0);
  const setupLossKg = losses.filter((l) => l.setup).reduce((s, l) => s + l.kg, 0);
  const utilization = operatedMin > 0 ? workedH / (operatedMin / 60) : null;
  // Qualidade = (kg − perdas de processo, manutenção e setup) ÷ kg; setup mostrado à parte
  const quality = kg > 0 ? (kg - processLossKg - setupLossKg) / kg : null;

  const byDay = new Map<string, typeof events>();
  for (const e of events) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const daily = [...byDay].sort(([x], [y]) => x.localeCompare(y)).map(([date, list]) => {
    const h = hours(list.map((e) => [e.a, e.b]));
    const dkg = list.reduce((s, e) => s + e.kg, 0);
    return { date, kg: dkg, hours: h, kgPerHour: h > 0 ? dkg / h : null, targetKgPerHour: metaOf(list).target };
  });

  const reasons = new Map<string, { reason: string; kg: number; count: number; isSetup: boolean }>();
  for (const l of losses) {
    const name = (l.reason_id && reasonName.get(l.reason_id)) || l.reason_text || 'Sem motivo';
    const r = reasons.get(name) ?? { reason: name, kg: 0, count: 0, isSetup: l.setup };
    r.kg += l.kg;
    r.count += 1;
    reasons.set(name, r);
  }

  const shifts = windows.map((w) => {
    const parts = [...split].map(([name, list]) => ({ name, c: list.find((c) => c.key === w.key) })).filter((x) => x.c);
    return {
      date: w.date, code: w.code, scheduledHours: w.net / 60,
      workedHours: hours(events.map((e) => [Math.max(e.a, w.a), Math.min(e.b, w.b)] as [number, number]).filter(([a, b]) => b > a)),
      kg: events.filter((e) => e.a >= w.a && e.a < w.b).reduce((s, e) => s + e.kg, 0),
      operators: parts.sort((x, y) => y.c!.worked - x.c!.worked).map((x) => x.name),
    };
  });

  const byOrder = new Map<string, typeof events>();
  for (const e of events) byOrder.set(e.num ?? '—', [...(byOrder.get(e.num ?? '—') ?? []), e]);
  const ordersTable = [...byOrder].map(([num, list]) => {
    const h = hours(list.map((e) => [e.a, e.b]));
    const okg = list.reduce((s, e) => s + e.kg, 0);
    const target = list[0].rate;
    const real = h > 0 ? okg / h : null;
    const ids = new Set(list.map((e) => e.order_id));
    const ls = losses.filter((l) => l.order_id && ids.has(l.order_id));
    return {
      orderNumber: num, product: (list[0].product_id && productName.get(list[0].product_id)) || '—',
      operators: [...new Set(list.map((e) => e.name))], kg: okg, hours: h, kgPerHour: real, targetKgPerHour: target,
      targetPercent: real !== null && target !== null ? real / target : null,
      processLossKg: ls.filter((l) => !l.setup).reduce((s, l) => s + l.kg, 0),
      setupLossKg: ls.filter((l) => l.setup).reduce((s, l) => s + l.kg, 0),
    };
  }).sort((x, y) => (x.targetPercent ?? 9) - (y.targetPercent ?? 9));

  return {
    resourceId, resourceName: res?.name ?? resourceId,
    producedKg: kg, records: events.length, orders: byOrder.size,
    workedHours: workedH, scheduledHours: scheduledMin / 60, operatedShiftHours: operatedMin / 60,
    unmannedHours: Math.max(0, (scheduledMin - operatedMin) / 60),
    kgPerHour: workedH > 0 ? kg / workedH : null, avgKgPerShiftHour: scheduledMin > 0 ? kg / (scheduledMin / 60) : null, targetKgPerHour: m.target,
    performance: m.perf, utilization, quality,
    teamIndex: m.perf !== null && utilization !== null && quality !== null ? m.perf * utilization * quality : null,
    processLossKg, setupLossKg,
    ordersWithoutTarget: [...new Set(events.filter((e) => e.rate === null && e.num).map((e) => e.num as string))].sort(),
    daily,
    lossByReason: [...reasons.values()].sort((a, b) => b.kg - a.kg),
    shifts: shifts.reverse(),
    ordersTable,
  };
}
