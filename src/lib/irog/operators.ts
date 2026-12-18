import {buildOpMetaIndex} from './opMeta';
/**
 * ÍNDICE DE EFICIÊNCIA DO OPERADOR (IEO) — aprovado em 01/12/2026.
 *
 *   IEO = Desempenho × Aproveitamento do turno × Qualidade
 *       = (minutos-meta ÷ horas apontadas) × (horas apontadas ÷ horas de turno) × ((kg − perda) ÷ kg)
 *
 * - Minutos-meta: cada apontamento vale quantidade ÷ padrão de ciclo do item (o mesmo padrão do IROG),
 *   então cada produto pesa pela sua própria meta.
 * - Horas apontadas: união dos horários do operador em todas as máquinas (apontamentos simultâneos
 *   não contam em dobro; apontamento > 24 h é ignorado, como no IROG).
 * - Horas de turno: cada turno do cadastro (T1/T2/T3) em que ele apontou ≥ 60 min conta o turno
 *   inteiro, líquido do intervalo (420 min). O 3º turno que passa da meia-noite é um turno só, do dia
 *   em que começou.
 * - Qualidade: perda atribuída ao operador que estava na máquina no horário da perda
 *   (loss_events.machine_operator_name, dados da API desde Nov/2026), calculada sobre o kg produzido
 *   nessa mesma parte do período e aplicada ao índice. A planilha de outubro não tem perda por
 *   operador: quem só tem dados da planilha fica com qualidade e IEO "—" (nunca 100% por falta de dado).
 *
 * Funções puras: recebem os dados já carregados (mesmo formato do painel IROG).
 */
import {
  MAX_EVENT_MINUTES, allocateConcurrentMinutes, findStandard, idealMinutesFor, unionMinutes, weakestAllocationMethod,
  type AllocationMethod, type ResourceStandard,
} from './engine';
import { isSetupLoss, machineShiftWindows, opRateKgPerHour, scheduledResources, splitShifts, type CreditedShift } from './extrusion';
import type { IrogSourceData } from './overview';
import { shiftContext } from './progress';
import type { OperatorRankingRow } from '../../types';

const DAY_MS = 86400000;
const BRT_OFFSET_MS = 3 * 3600000;
const DEFAULT_SHIFT_NET_MINUTES = 420;
/** Mínimo apontado num turno para ele contar como turno trabalhado pelo operador. */
export const OPERATOR_SHIFT_MIN_MINUTES = 60;

const dayStartMs = (date: string) => Date.parse(`${date}T00:00:00Z`) + BRT_OFFSET_MS;
const inRange = (date: string, from: string, to: string | null) => date >= from && (to === null || date <= to);
const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Number((v * 100).toFixed(2)));
const r1 = (v: number) => Math.round(v * 10) / 10;

type OpEvent = IrogSourceData['events'][number];
type OpLoss = IrogSourceData['losses'][number];

/**
 * Arredonda uma lista mantendo a soma (maior resto): Σ arredondados = `target` (padrão: Σ valores
 * arredondada). Serve só para APRESENTAÇÃO — os cálculos usam sempre os valores com precisão total —
 * e garante que a soma visual das linhas bata com o total mostrado.
 */
export function roundToTarget(values: number[], target?: number, decimals = 0): number[] {
  if (!values.length) return [];
  const f = 10 ** decimals;
  const scaled = values.map((v) => Math.round(v * f * 1e6) / 1e6);
  const goal = Math.round(target !== undefined ? target * f : scaled.reduce((s, v) => s + v, 0));
  const out = scaled.map((v) => Math.floor(v));
  let diff = goal - out.reduce((s, v) => s + v, 0);
  const order = scaled.map((v, i) => ({ i, r: v - Math.floor(v) }));
  if (diff > 0) {
    order.sort((x, y) => y.r - x.r || x.i - y.i);
    for (let k = 0; diff > 0; k = (k + 1) % order.length, diff--) out[order[k].i] += 1;
  } else if (diff < 0) {
    order.sort((x, y) => x.r - y.r || x.i - y.i);
    for (let k = 0, guard = 0; diff < 0 && guard < order.length * 4; k = (k + 1) % order.length, guard++) {
      if (out[order[k].i] > 0) {
        out[order[k].i] -= 1;
        diff++;
      }
    }
  }
  return out.map((v) => v / f);
}

export interface OperatorItemRow {
  machine: string;
  productId: string | null;
  productName: string;
  unit: string;
  records: number;
  quantity: number;
  producedKg: number;
  /**
   * Tempo gasto no item, com precisão total (minutos): duração dos apontamentos, com o trecho de
   * OPs simultâneas no mesmo recurso rateado entre elas.
   */
  spentMinutes: number;
  /** spentMinutes arredondado para exibição; Σ dos itens = itemsSpentMinutesDisplay. */
  spentMinutesDisplay: number;
  /**
   * Como o tempo foi repartido (o método menos confiável entre os apontamentos do item):
   * 'exclusive' = medido; 'std_proportional'/'weight_proportional' = rateio por meta/peso de um
   * trecho medido; 'equal_split' = rateio igualitário, tempo ESTIMADO.
   */
  allocationMethod: AllocationMethod;
  /** Minutos do item repartidos por 'equal_split' (estimados). */
  estimatedMinutes: number;
  /** true quando parte do tempo é estimada (equal_split): não é medição real confirmada. */
  timeIsEstimated: boolean;
  standardMinutes: number | null;
  /** Meta (padrão de ciclo) e ritmo real, na unidade do item por hora. */
  targetPerHour: number | null;
  actualPerHour: number | null;
  /** % da meta = minutos-meta ÷ tempo gasto. */
  targetPercent: number | null;
  /** Participação do item no tempo dos itens (precisão total, 0–100). */
  timeSharePercent: number;
  /** timeSharePercent com 1 casa para exibição; Σ dos itens = 100,0. */
  timeSharePercentDisplay: number;
}

export interface OperatorShiftRow {
  date: string;
  shiftCode: string;
  /**
   * Uma linha por (data, turno), mesmo que o operador tenha atuado em várias máquinas.
   * Minutos inteiros e kg com 1 casa, arredondados para exibição de forma que a soma das linhas
   * de cada dia seja igual à linha do dia em `daily`.
   */
  shiftMinutes: number;
  /** União dos horários reais do operador dentro das janelas do turno (sem contar em dobro). */
  workedMinutes: number;
  standardMinutes: number;
  producedKg: number;
  machines: string[];
  /** Aproveitamento e desempenho do turno (sem qualidade: perda não tem turno exato). */
  utilizationPercent: number | null;
  performancePercent: number | null;
}

export interface OperatorDailyRow {
  date: string;
  shiftMinutes: number;
  workedMinutes: number;
  standardMinutes: number;
  producedKg: number;
  lossKg: number | null;
  performancePercent: number | null;
  utilizationPercent: number | null;
  qualityPercent: number | null;
  previewIEO?: number | null;
  efficiencyIndexPercent: number | null;
}

export interface OperatorLossRow {
  date: string;
  machine: string;
  kg: number;
  reason: string;
  loggedBy: string | null;
  /** Perda de setup (inicial, transição, partida): entra na qualidade, mas é mostrada à parte. */
  isSetup: boolean;
}

export interface OperatorDetail {
  shiftCredits?: CreditedShift[];
  operatorIds?: string[];
  resourceIds?: string[];
  issues?: string[];
  shiftStops?: ReturnType<typeof shiftContext>;
  summary: OperatorRankingRow;
  items: OperatorItemRow[];
  /** Σ spentMinutes dos itens (precisão total) e o mesmo total arredondado para exibição. */
  itemsSpentMinutes: number;
  itemsSpentMinutesDisplay: number;
  shifts: OperatorShiftRow[];
  daily: OperatorDailyRow[];
  losses: OperatorLossRow[];
}

export interface OperatorEfficiencyResult {
  ranking: OperatorRankingRow[];
  /** IEO da equipe = Σ(minutos-meta × qualidade) ÷ Σ horas de turno, só de quem tem índice. */
  teamPreview?: {qualityPercent:number|null; efficiencyIndexPercent:number|null; count:number; performance:number|null; utilization:number|null; rate:number|null};
  teamIndexPercent: number | null;
  teamPerformancePercent: number | null;
  teamUtilizationPercent: number | null;
  teamQualityPercent: number | null;
  /** Média real da equipe: Σ kg ÷ Σ horas de turno (só de quem tem índice). */
  teamAvgKgPerShiftHour?: number | null;
  totalShifts: number;
  detail: (name: string) => OperatorDetail | null;
  /** Máquinas no escopo do IEO (ver ieoScope); null = todas. Preenchido por getOperatorEfficiency. */
  scopeResourceIds?: string[] | null;
}

type Window = { key: string; date: string; code: string; a: number; b: number; net: number };

function shiftWindows(shifts: IrogSourceData['shifts'], fromMs: number, toMs: number): Window[] {
  const hm = (t: string | null | undefined) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const defs = shifts
    .map((sh) => ({ code: sh.code || sh.name, a: hm(sh.start_time), b: hm(sh.end_time), brk: sh.break_minutes ?? 0 }))
    .filter((x): x is { code: string; a: number; b: number; brk: number } => x.a !== null && x.b !== null);
  const out: Window[] = [];
  for (let t = fromMs - DAY_MS; t <= toMs + DAY_MS; t += DAY_MS) {
    const date = new Date(t - BRT_OFFSET_MS).toISOString().slice(0, 10);
    const base = dayStartMs(date);
    for (const d of defs) {
      const end = d.b > d.a ? d.b : d.b + 1440;
      const gross = end - d.a;
      out.push({ key: `${date}|${d.code}`, date, code: d.code, a: base + d.a * 60000, b: base + end * 60000, net: gross - d.brk > 0 ? gross - d.brk : DEFAULT_SHIFT_NET_MINUTES });
    }
  }
  return out;
}

const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));
/** Origem dos intervalos das máquinas SEM turnos do operador (turnos do cadastro geral). */
const GLOBAL_SRC = '*';

interface Analyzed {
  name: string;
  /** opRate: meta da OP em kg/h (máquinas com turnos do operador); nesse caso a meta é em kg. */
  events: Array<OpEvent & { startMs: number | null; endMs: number | null; std: ResourceStandard | null; stdMinutes: number | null; opRate: number | null; kgBasis: boolean }>;
  /** Perdas que contam na qualidade do IEO. */
  losses: OpLoss[];
  /** Perdas de setup (só exibidas). */
  setupLosses: OpLoss[];
  iv: Array<[number, number]>;
  /** Intervalos em máquinas SEM turnos do operador (regra antiga de turnos). */
  ivGlobal: Array<[number, number]>;
  /** Intervalos por máquina COM turnos do operador. */
  ivByResource: Map<string, Array<[number, number]>>;
  /** Intervalos que entram no desempenho (com meta, nas máquinas com turnos do operador). */
  ivPerf: Array<[number, number]>;
  /** kg produzido em apontamentos da API (onde a perda tem operador), total e por dia. */
  apiKg: number;
  apiKgByDay: Map<string, number>;
}

/**
 * Escopo do IEO (decisão de 03/12/2026): por enquanto, SÓ as máquinas com turnos do operador
 * cadastrados (operator_shift_schedules) — hoje a extrusora 101. As demais máquinas ficam fora do
 * IEO até terem as regras validadas. Sem cadastro, o ranking fica vazio
 * para evitar resultados sem regra de turno.
 */
export function ieoScope<E extends { resource_id: string; source?: string }, L extends { resource_id: string; source?: string }>(
  events: E[],
  losses: L[],
  operatorShifts: IrogSourceData['operatorShifts'],
): { events: E[]; losses: L[]; resourceIds: string[] | null } {
  const scope = scheduledResources(operatorShifts);
  // Os totais diários dos relatórios não comprovam atividade individual.
  events = events.filter(e => e.source !== 'iniflex_report' && e.source !== 'demo');
  losses = losses.filter(l => l.source !== 'iniflex_report' && l.source !== 'demo');
  if (scope.size === 0) return { events: [], losses: [], resourceIds: [] };
  return {
    events: events.filter((e) => scope.has(e.resource_id)),
    losses: losses.filter((l) => scope.has(l.resource_id)),
    resourceIds: [...scope],
  };
}

/** Calcula o ranking e, sob demanda, a ficha de cada operador. */
export function analyzeOperators(
  events: IrogSourceData['events'],
  losses: IrogSourceData['losses'],
  data: Pick<IrogSourceData, 'standards' | 'shifts' | 'products' | 'resources' | 'lossReasons' | 'orders' | 'orderOperations' | 'operatorShifts'> & Partial<Pick<IrogSourceData, 'downtime'>>,
): OperatorEfficiencyResult {
  const resourceCode = new Map(data.resources.map((r) => [r.id, r.code]));
  const scheduled = scheduledResources(data.operatorShifts);
  const orderNumber = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));
  const opIndex = buildOpMetaIndex(data.orderOperations ?? []);
  const rateCache = new Map<string, number | null>();
  const opRateFor = (e: OpEvent): number | null => {
    const num = e.order_id ? orderNumber.get(e.order_id) ?? null : null;
    const key = `${e.resource_id}|${num ?? ''}`;
    if (!rateCache.has(key)) {
      const ops = data.orderOperations ?? [];
      rateCache.set(key, resourceCode.get(e.resource_id)?.trim() === '101'
        ? opRateKgPerHour(ops,num,e.resource_id) : opIndex.rate(num,e.resource_id));
    }
    return rateCache.get(key)!;
  };
  const productName = new Map(data.products.map((p) => [p.id, p.name]));
  const lossReason = new Map(data.lossReasons.map((r) => [r.id, r.name]));
  const stdCache = new Map<string, ResourceStandard | null>();
  const stdFor = (e: OpEvent): ResourceStandard | null => {
    const key = `${e.resource_id}|${e.product_id ?? ''}|${e.step_id ?? ''}|${e.unit}|${e.production_date}`;
    if (!stdCache.has(key)) {
      const list: ResourceStandard[] = data.standards
        .filter((x) => x.resource_id === e.resource_id && inRange(e.production_date, x.valid_from, x.valid_to))
        .map((x) => ({ productId: x.product_id, stepId: x.step_id, type: x.standard_type, value: Number(x.value), unit: x.unit, validFrom: x.valid_from, provisional: /^PROVIS/i.test(x.source ?? '') }));
      const found = findStandard(list, e.product_id, e.step_id, e.unit);
      stdCache.set(key, found && found.value > 0 && found.unit.trim().toLowerCase() === e.unit.trim().toLowerCase() ? found : null);
    }
    return stdCache.get(key)!;
  };

  const ops = new Map<string, Analyzed>();
  for (const e of events) {
    const name = e.operator_name?.trim();
    if (!name) continue;
    const a = ops.get(name) ?? {
      name, events: [], losses: [], setupLosses: [], iv: [], ivGlobal: [], ivByResource: new Map<string, Array<[number, number]>>(), ivPerf: [],
      apiKg: 0, apiKgByDay: new Map<string, number>(),
    };
    ops.set(name, a);
    const s = e.started_at ? Date.parse(e.started_at) : NaN;
    const f = e.ended_at ? Date.parse(e.ended_at) : NaN;
    const timed = Number.isFinite(s) && Number.isFinite(f) && f >= s && (f - s) / 60000 <= MAX_EVENT_MINUTES;
    const kgBasis = scheduled.has(e.resource_id);
    // Extrusora (turnos do operador): meta da OP em kg/h sobre o peso líquido. Demais: padrão de ciclo.
    const opRate = kgBasis ? opRateFor(e) : null;
    const std = kgBasis ? null : stdFor(e);
    const kg = Number(e.net_weight_kg ?? 0);
    const stdMinutes = kgBasis
      ? opRate && timed && kg >= 0 ? (kg / opRate) * 60 : null
      : std && timed && Number(e.quantity) >= 0 ? idealMinutesFor(Number(e.quantity), std) : null;
    a.events.push({ ...e, startMs: timed ? s : null, endMs: timed ? f : null, std, stdMinutes, opRate, kgBasis });
    if (timed) {
      a.iv.push([s, f]);
      if (kgBasis) {
        const list = a.ivByResource.get(e.resource_id) ?? [];
        list.push([s, f]);
        a.ivByResource.set(e.resource_id, list);
        if (stdMinutes !== null) a.ivPerf.push([s, f]);
      } else {
        a.ivGlobal.push([s, f]);
        a.ivPerf.push([s, f]);
      }
    }
    if (e.source === 'iniflex_api') {
      const kg = Number(e.net_weight_kg ?? 0);
      a.apiKg += kg;
      a.apiKgByDay.set(e.production_date, (a.apiKgByDay.get(e.production_date) ?? 0) + kg);
    }
  }
  const keyDay = (id:string,day:string)=>JSON.stringify([id,day]);
  const keyPerson = (id:string,day:string,name:string)=>JSON.stringify([id,day,name.trim()]);
  const worked = new Set(events.map(e=>keyPerson(e.resource_id,e.production_date,e.operator_name??'')));
  const verifiedDays = new Set(losses.filter(l=>l.source==='iniflex_api' && l.evidence==='matched')
    .map(l=>keyDay(l.resource_id,l.production_date)));
  const lossDays = new Set(losses.filter(l=>l.source==='iniflex_api').map(l=>keyDay(l.resource_id,l.production_date)));
  const check101 = (id:string) => resourceCode.get(id)?.trim()==='101';
  const pendingLoss = new Set<string>();
  const lossResources = new Set<string>();
  for (const l of losses) {
    if (l.source !== 'iniflex_api') continue;
    lossResources.add(l.resource_id);
    const name=l.machine_operator_name?.trim();
    if(check101(l.resource_id) && l.evidence!=='matched') pendingLoss.add(keyDay(l.resource_id,l.production_date));
    if(l.weight_kg==null || Number(l.weight_kg)<0 || (Number(l.weight_kg)>0 &&
        (!name || !worked.has(keyPerson(l.resource_id,l.production_date,name))))) {
      pendingLoss.add(keyDay(l.resource_id,l.production_date));
    }
  }
  const pendingDays = (a:Analyzed)=>new Set(a.events.filter(e=>
    pendingLoss.has(keyDay(e.resource_id,e.production_date)) ||
    (check101(e.resource_id) && (!lossDays.has(keyDay(e.resource_id,e.production_date)) || !e.badgeVerified)) ||
    (scheduled.has(e.resource_id) && resourceCode.get(e.resource_id)?.trim()!=='101' && !lossResources.has(e.resource_id))
  ).map(e=>e.production_date));
  for (const l of losses) {
    if (check101(l.resource_id) && l.evidence !== 'matched') continue;
    const a = l.machine_operator_name ? ops.get(l.machine_operator_name.trim()) : undefined;
    if (!a || l.source!=='iniflex_api' || l.weight_kg==null || Number(l.weight_kg)<0 ||
      !worked.has(keyPerson(l.resource_id,l.production_date,a.name))) continue;
    // todas contam na qualidade; o setup é separado só para ser mostrado à parte
    if (isSetupLoss(l.reason_id, data.lossReasons)) a.setupLosses.push(l);
    else a.losses.push(l);
  }

  // Máquinas SEM turnos do operador: turnos do cadastro geral, turno conta se apontou ≥ 60 min.
  const allIv = [...ops.values()].flatMap((a) => a.ivGlobal);
  const windows = allIv.length ? shiftWindows(data.shifts, Math.min(...allIv.map((x) => x[0])), Math.max(...allIv.map((x) => x[1]))) : [];

  // Máquinas COM turnos do operador (extrusora): turno repartido entre quem apontou nele.
  // Se o mesmo operador atuar em 2+ máquinas no mesmo (date, code), limita o crédito ao máximo físico do turno.
  const credited = new Map<string, CreditedShift[]>();
  for (const resourceId of scheduled) {
    const ivMap = new Map<string, Array<[number, number]>>();
    for (const a of ops.values()) {
      const iv = a.ivByResource.get(resourceId);
      if (iv?.length) ivMap.set(a.name, iv);
    }
    const all = [...ivMap.values()].flat();
    if (!all.length) continue;
    const ws = machineShiftWindows(data.operatorShifts ?? [], resourceId, Math.min(...all.map((x) => x[0])), Math.max(...all.map((x) => x[1])));
    for (const [name, list] of splitShifts(ws, ivMap)) credited.set(name, [...(credited.get(name) ?? []), ...list]);
  }
  for (const [name, list] of credited) {
    const byShiftKey = new Map<string, CreditedShift[]>();
    for (const c of list) {
      const k = `${c.date}|${c.code}`;
      const g = byShiftKey.get(k) ?? [];
      g.push(c);
      byShiftKey.set(k, g);
    }
    const normalized: CreditedShift[] = [];
    for (const group of byShiftKey.values()) {
      if (group.length === 1) {
        normalized.push(group[0]);
        continue;
      }
      const maxNet = Math.max(...group.map((g) => g.net));
      const sumCredited = group.reduce((s, g) => s + g.credited, 0);
      const factor = sumCredited > maxNet && sumCredited > 0 ? maxNet / sumCredited : 1;
      for (const g of group) {
        normalized.push({ ...g, credited: g.credited * factor, share: g.share * factor });
      }
    }
    credited.set(name, normalized);
  }

  /** Janela contada para o operador; `src` = de onde vêm os intervalos dela (GLOBAL_SRC ou id da máquina). */
  type Counted = Window & { worked: number; src: string };
  const counted = new Map<string, Counted[]>();
  const missingSchedule = (a: Analyzed) => a.events.some(e =>
    scheduled.has(e.resource_id) && !data.operatorShifts?.some(w=>
      w.resource_id===e.resource_id && w.valid_from<=e.production_date && (!w.valid_to||w.valid_to>=e.production_date)));
  // Não misturar a prévia com os campos usados pelo ranking e pela evolução.
  const provisional = {kg:0,loss:0,shift:0,idealQuality:0,count:0,worked:0,standard:0};
  const summaryOf = (a: Analyzed): OperatorRankingRow => {
    const lo = a.iv.length ? Math.min(...a.iv.map((x) => x[0])) : 0;
    const hi = a.iv.length ? Math.max(...a.iv.map((x) => x[1])) : 0;
    const minutes = a.iv.length ? unionMinutes(a.iv, lo, hi) : 0;
    const ws: Counted[] = [];
    if (a.ivGlobal.length) {
      for (const w of windows) {
        if (w.b < lo || w.a > hi) continue;
        const worked = unionMinutes(a.ivGlobal, w.a, w.b);
        if (worked >= OPERATOR_SHIFT_MIN_MINUTES) ws.push({ ...w, worked, src: GLOBAL_SRC });
      }
    }
    const globalCount = ws.length;
    let sharedCount = 0;
    for (const c of credited.get(a.name) ?? []) {
      // na extrusora o "turno" do operador é a parte dele: net = minutos de turno atribuídos a ele
      ws.push({ key: c.key, date: c.date, code: c.code, a: c.a, b: c.b, net: c.credited, worked: c.worked, src: c.resourceId });
      sharedCount += c.share;
    }
    counted.set(a.name, ws);
    const shiftMinutes = ws.reduce((s, w) => s + w.net, 0);
    const kg = a.events.reduce((s, e) => s + Number(e.net_weight_kg ?? 0), 0);
    const ideal = a.events.reduce((s, e) => s + (e.stdMinutes ?? 0), 0);
    const withStd = a.events.filter((e) => e.stdMinutes !== null).length;
    // Qualidade = (kg − perdas de processo, manutenção e setup) ÷ kg (decisão de 02/12/2026)
    const setupLossKg = a.setupLosses.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0);
    const lossKg = a.losses.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0) + setupLossKg;
    // desempenho só sobre o tempo dos apontamentos que têm meta (extrusora); demais máquinas: tempo total
    const perfMinutes = a.ivPerf.length ? unionMinutes(a.ivPerf, lo, hi) : 0;
    // meta em kg/h do operador: só quando todas as máquinas dele usam a meta da OP (kg)
    const allKg = a.events.length > 0 && a.events.every((e) => e.kgBasis);
    const kgWithMeta = a.events.filter((e) => e.stdMinutes !== null).reduce((s, e) => s + Number(e.net_weight_kg ?? 0), 0);
    const targetKgPerHour = allKg && ideal > 0 ? r1(kgWithMeta / (ideal / 60)) : null;
    const performance = perfMinutes > 0 ? ideal / perfMinutes : null;
    const utilization = shiftMinutes > 0 && !missingSchedule(a) ? minutes / shiftMinutes : null;
    // Qualidade sobre a parte do período em que a perda tem operador (API); aplicada ao índice
    const days = pendingDays(a).size;
    const q = a.apiKg > 0 ? Math.max(0, (a.apiKg - lossKg) / a.apiKg) : null;
    const reliableWeight = a.events.every(e => e.source === 'iniflex_api' && e.net_weight_kg != null && Number(e.net_weight_kg) >= 0);
    const validQuality = reliableWeight && lossKg >= 0 && lossKg <= a.apiKg &&
      new Set(a.events.flatMap(e => e.operator_id ? [e.operator_id] : [])).size <= 1;
    const quality = days || !validQuality ? null : q;
    const hasLossData = a.events.every(e=>lossResources.has(e.resource_id) || resourceCode.get(e.resource_id)?.trim()==='101');
    const canEstimate = a.events.every(e => !check101(e.resource_id) ||
      (e.badgeVerified && verifiedDays.has(keyDay(e.resource_id,e.production_date))));
    const previewQuality = days && validQuality && hasLossData && canEstimate ? pct(q) : null;
    const complete = withStd === a.events.length && a.events.every(e => e.startMs != null && e.endMs != null && e.endMs > e.startMs);
    const calculated = complete && q != null && performance != null && utilization != null
      ? pct(performance * utilization * q) : null;
    const previewIEO = previewQuality != null && a.events.every(e => e.kgBasis) ? calculated : null;
    if (previewIEO != null && q != null) {
      provisional.kg += a.apiKg;
      provisional.loss += lossKg;
      provisional.shift += shiftMinutes;
      provisional.idealQuality += ideal * q;
      provisional.worked += minutes;
      provisional.standard += ideal;
      provisional.count++;
    }
    return {
      name: a.name,
      machines: [...new Set(a.events.map((e) => resourceCode.get(e.resource_id) ?? e.resource_id))].sort(),
      records: a.events.length,
      workedMinutes: Math.round(minutes),
      shiftCount: Math.round((globalCount + sharedCount) * 10) / 10,
      shiftMinutes: Math.round(shiftMinutes),
      producedKg: r1(kg),
      kgPerHour: minutes > 0 ? r1(kg / (minutes / 60)) : null,
      avgKgPerShiftHour: shiftMinutes > 0 ? r1(kg / (shiftMinutes / 60)) : null,
      targetKgPerHour,
      standardMinutes: Math.round(ideal),
      performancePercent: pct(performance),
      utilizationPercent: pct(utilization),
      standardCoveragePercent: a.events.length ? Math.round((withStd / a.events.length) * 100) : 0,
      lossKg: a.apiKg > 0 ? r1(lossKg) : null,
      setupLossKg: a.apiKg > 0 ? r1(setupLossKg) : null,
      ...(previewQuality == null ? {} : {preview:{qualityPercent:previewQuality,efficiencyIndexPercent:previewIEO,days}}),
      qualityPercent: pct(quality),
      efficiencyIndexPercent: quality == null ? null : calculated,
    };
  };

  const ranking = [...ops.values()]
    .map(summaryOf)
    .sort((x, y) => (y.efficiencyIndexPercent ?? -1) - (x.efficiencyIndexPercent ?? -1) || y.producedKg - x.producedKg);

  // Equipe: só quem tem índice (com qualidade)
  const withIndex = ranking.filter((r) => r.efficiencyIndexPercent !== null);
  const sum = (f: (r: OperatorRankingRow) => number) => withIndex.reduce((s, r) => s + f(r), 0);
  const tShift = sum((r) => r.shiftMinutes);
  const tWorked = sum((r) => r.workedMinutes);
  const tStd = sum((r) => r.standardMinutes);
  const tKg = sum((r) => r.producedKg);
  const tLoss = sum((r) => r.lossKg ?? 0);
  const tStdQ = sum((r) => r.standardMinutes * ((r.qualityPercent ?? 0) / 100));

  const detail = (name: string): OperatorDetail | null => {
    const a = ops.get(name);
    if (!a) return null;
    const unresolved = pendingDays(a);
    const summary = ranking.find((r) => r.name === name)!;
    const ws = counted.get(name) ?? [];

    // Item a item (máquina × produto × unidade)
    // Extrusora: item medido em kg (a meta da OP é kg/h); demais máquinas: na unidade do apontamento.
    // Tempo gasto por item é rateado entre OPs simultâneas no mesmo recurso (soma = tempo físico).
    const allocated = allocateConcurrentMinutes(
      a.events.map((e) => ({
        id: e.id,
        resourceId: e.resource_id,
        startMs: e.startMs,
        endMs: e.endMs,
        stdMinutes: e.stdMinutes,
        weightKg: e.net_weight_kg !== null ? Number(e.net_weight_kg) : null,
      })),
    );
    type ItemAcc = Omit<OperatorItemRow, 'spentMinutesDisplay' | 'timeSharePercentDisplay' | 'timeIsEstimated'> & {
      _std: ResourceStandard | null; _stdMin: number; _stdSpent: number; _kgMeta: number; _kgBasis: boolean; _methods: Set<AllocationMethod>;
    };
    const itemMap = new Map<string, ItemAcc>();
    for (const e of a.events) {
      const machine = resourceCode.get(e.resource_id) ?? e.resource_id;
      const unit = e.kgBasis ? 'kg' : e.unit;
      const key = `${machine}|${e.product_id ?? ''}|${unit}`;
      const it: ItemAcc = itemMap.get(key) ?? {
        machine, productId: e.product_id, productName: (e.product_id && productName.get(e.product_id)) || 'Produto não identificado', unit,
        records: 0, quantity: 0, producedKg: 0, spentMinutes: 0, allocationMethod: 'exclusive', estimatedMinutes: 0,
        standardMinutes: null, targetPerHour: null, actualPerHour: null, targetPercent: null, timeSharePercent: 0,
        _std: e.std, _stdMin: 0, _stdSpent: 0, _kgMeta: 0, _kgBasis: e.kgBasis, _methods: new Set<AllocationMethod>(),
      };
      itemMap.set(key, it);
      it.records += 1;
      it.quantity += e.kgBasis ? Number(e.net_weight_kg ?? 0) : Number(e.quantity);
      if (e.kgBasis && e.stdMinutes !== null) it._kgMeta += Number(e.net_weight_kg ?? 0);
      it.producedKg += Number(e.net_weight_kg ?? 0);
      const alloc = allocated.get(e.id);
      const dur = alloc?.allocatedMinutes ?? 0;
      it.spentMinutes += dur;
      if (alloc && dur > 0) {
        it._methods.add(alloc.allocationMethod);
        it.estimatedMinutes += alloc.estimatedMinutes;
      }
      if (e.stdMinutes !== null) {
        it._stdMin += e.stdMinutes;
        it._stdSpent += dur;
        it._std = it._std ?? e.std;
      }
    }
    // Precisão total nos cálculos; só os campos *Display são arredondados (mantendo a soma).
    const totalSpent = [...itemMap.values()].reduce((s, i) => s + i.spentMinutes, 0);
    const itemsRaw = [...itemMap.values()]
      .map(({ _std, _stdMin, _stdSpent, _kgMeta, _kgBasis, _methods, ...i }) => ({
        ...i,
        quantity: Math.round(i.quantity * 1000) / 1000,
        producedKg: r1(i.producedKg),
        allocationMethod: weakestAllocationMethod(_methods),
        standardMinutes: _stdSpent > 0 ? Math.round(_stdMin) : null,
        // extrusora: meta ponderada das OPs do item (kg com meta ÷ minutos-meta)
        targetPerHour: _kgBasis
          ? _stdMin > 0 ? r1(_kgMeta / (_stdMin / 60)) : null
          : _std ? r1(_std.type === 'rate_per_hour' ? _std.value : 3600 / _std.value) : null,
        actualPerHour: i.spentMinutes > 0 ? r1(i.quantity / (i.spentMinutes / 60)) : null,
        targetPercent: _stdSpent > 0 ? pct(_stdMin / _stdSpent) : null,
        timeSharePercent: totalSpent > 0 ? (i.spentMinutes / totalSpent) * 100 : 0,
      }))
      .sort((x, y) => y.spentMinutes - x.spentMinutes);
    const itemsSpentMinutesDisplay = Math.round(totalSpent);
    const spentDisp = roundToTarget(itemsRaw.map((i) => i.spentMinutes), itemsSpentMinutesDisplay);
    const shareDisp = totalSpent > 0 ? roundToTarget(itemsRaw.map((i) => i.timeSharePercent), 100, 1) : itemsRaw.map(() => 0);
    const items: OperatorItemRow[] = itemsRaw.map((i, k) => ({
      ...i,
      spentMinutesDisplay: spentDisp[k],
      timeSharePercentDisplay: shareDisp[k],
      timeIsEstimated: i.allocationMethod === 'equal_split' && i.estimatedMinutes > 0,
    }));

    // Turnos: UMA linha por (data, código do turno), mesmo com várias máquinas no turno.
    //  - shiftMinutes: soma dos minutos creditados (já normalizados no ranking: sem duplicar turno).
    //  - worked: união dos intervalos reais do operador, cada um recortado na janela do turno da
    //    máquina de onde veio — simultâneo conta uma vez; horários distintos somam.
    //  - minutos-meta e kg: parte de cada apontamento dentro da janela do turno da SUA máquina.
    const ivOf = (src: string) => (src === GLOBAL_SRC ? a.ivGlobal : a.ivByResource.get(src) ?? []);
    const srcOf = (e: Analyzed['events'][number]) => (e.kgBasis ? e.resource_id : GLOBAL_SRC);
    const groups = new Map<string, Counted[]>();
    for (const w of ws) {
      const k = `${w.date}|${w.code}`;
      groups.set(k, [...(groups.get(k) ?? []), w]);
    }
    const shiftRaw = [...groups.values()]
      .map((g) => {
        const clipped: Array<[number, number]> = [];
        for (const w of g) {
          for (const [s, f] of ivOf(w.src)) {
            const x = Math.max(s, w.a);
            const y = Math.min(f, w.b);
            if (y > x) clipped.push([x, y]);
          }
        }
        const worked = clipped.length ? unionMinutes(clipped, -Infinity, Infinity) : 0;
        let std = 0;
        let kg = 0;
        const machines = new Set<string>();
        for (const e of a.events) {
          if (e.startMs === null || e.endMs === null) continue;
          const mine = g.filter((w) => w.src === srcOf(e));
          if (!mine.length) continue;
          const dur = e.endMs - e.startMs;
          const part = dur > 0
            ? mine.reduce((s, w) => s + overlap(e.startMs!, e.endMs!, w.a, w.b), 0) / dur
            : mine.some((w) => e.startMs! >= w.a && e.startMs! < w.b) ? 1 : 0;
          if (part <= 0) continue;
          std += (e.stdMinutes ?? 0) * part;
          kg += Number(e.net_weight_kg ?? 0) * part;
          machines.add(resourceCode.get(e.resource_id) ?? e.resource_id);
        }
        return { date: g[0].date, code: g[0].code, net: g.reduce((s, w) => s + w.net, 0), worked, std, kg, machines: [...machines].sort() };
      })
      .sort((x, y) => x.date.localeCompare(y.date) || x.code.localeCompare(y.code));

    // Dia a dia (data do turno), somado com precisão total a partir dos turnos consolidados
    const dayMap = new Map<string, { shift: number; worked: number; std: number; kg: number; loss: number; rows: typeof shiftRaw }>();
    for (const s of shiftRaw) {
      const d = dayMap.get(s.date) ?? { shift: 0, worked: 0, std: 0, kg: 0, loss: 0, rows: [] };
      d.shift += s.net;
      d.worked += s.worked;
      d.std += s.std;
      d.kg += s.kg;
      d.rows.push(s);
      dayMap.set(s.date, d);
    }
    for (const l of [...a.losses, ...a.setupLosses]) {
      const d = dayMap.get(l.production_date);
      if (d) d.loss += Number(l.weight_kg ?? 0);
    }
    const days = [...dayMap].sort(([x], [y]) => x.localeCompare(y));
    // Arredondamento só na apresentação, em cascata (período → dia → turno): Σ turnos = dia.
    const dShift = roundToTarget(days.map(([, d]) => d.shift));
    const dWorked = roundToTarget(days.map(([, d]) => d.worked));
    const dStd = roundToTarget(days.map(([, d]) => d.std));
    const dKg = roundToTarget(days.map(([, d]) => d.kg), undefined, 1);
    const shiftRows: OperatorShiftRow[] = [];
    const daily: OperatorDailyRow[] = days.map(([date, d], i) => {
      const sShift = roundToTarget(d.rows.map((s) => s.net), dShift[i]);
      const sWorked = roundToTarget(d.rows.map((s) => s.worked), dWorked[i]);
      const sStd = roundToTarget(d.rows.map((s) => s.std), dStd[i]);
      const sKg = roundToTarget(d.rows.map((s) => s.kg), dKg[i], 1);
      d.rows.forEach((s, k) =>
        shiftRows.push({
          date: s.date, shiftCode: s.code, shiftMinutes: sShift[k], workedMinutes: sWorked[k], standardMinutes: sStd[k],
          producedKg: sKg[k], machines: s.machines,
          utilizationPercent: s.net > 0 ? pct(s.worked / s.net) : null, performancePercent: s.worked > 0 ? pct(s.std / s.worked) : null,
        }),
      );
      const perf = d.worked > 0 ? d.std / d.worked : null;
      const util = d.shift > 0 ? d.worked / d.shift : null;
      const apiKg = a.apiKgByDay.get(date) ?? 0;
      const q = apiKg > 0 && !unresolved.has(date) ? Math.max(0, (apiKg - d.loss) / apiKg) : null;
      return {
        date, shiftMinutes: dShift[i], workedMinutes: dWorked[i], standardMinutes: dStd[i], producedKg: dKg[i],
        lossKg: apiKg > 0 ? r1(d.loss) : null,
        ...(summary.preview?.efficiencyIndexPercent != null && unresolved.has(date) && perf != null && util != null && apiKg > 0 && d.loss >= 0 && d.loss <= apiKg
          ? { previewIEO: pct(perf * util * (1 - d.loss / apiKg)) } : {}),
        performancePercent: pct(perf), utilizationPercent: pct(util), qualityPercent: pct(q),
        efficiencyIndexPercent: !a.events.some(e=>e.production_date===date && e.stdMinutes===null) && perf !== null && util !== null && q !== null ? pct(perf * util * q) : null,
      };
    });

    const lossRows: OperatorLossRow[] = [...a.losses.map((l) => ({ l, setup: false })), ...a.setupLosses.map((l) => ({ l, setup: true }))]
      .map(({ l, setup }) => ({
        date: l.production_date,
        machine: resourceCode.get(l.resource_id) ?? l.resource_id,
        kg: r1(Number(l.weight_kg ?? 0)),
        reason: (l.reason_id && lossReason.get(l.reason_id)) || l.reason_text || 'Sem motivo',
        loggedBy: l.operator_name ?? null,
        isSetup: setup,
      }))
      .sort((x, y) => x.date.localeCompare(y.date));

    const resourceIds = [...new Set(a.events.map(e => e.resource_id))];
    const shiftStops = resourceIds.length === 1 ? shiftContext(data.downtime ?? [], resourceIds[0], ws) : [];
    const issues: string[] = [];
    if (missingSchedule(a)) issues.push('Há produção fora da vigência dos turnos da máquina');
    if (a.events.some(e=>check101(e.resource_id) && !e.badgeVerified)) issues.push('Matrícula da API não conferida');
    if (unresolved.size) issues.push('Conferir perdas em ' + unresolved.size + ' dia(s) sem registro de perdas, peso ou vínculo confirmado');
    const missing = a.events.filter(e => e.stdMinutes === null).length;
    if (missing) issues.push(missing + ' apontamento(s) sem meta válida');
    if (a.events.some(e => e.net_weight_kg == null || Number(e.net_weight_kg) < 0)) issues.push('peso ausente ou inválido');
    if (a.events.some(e => e.startMs === null || e.endMs === null || e.endMs <= e.startMs)) issues.push('horário incompleto');
    if (a.events.some(e => e.source !== 'iniflex_api')) issues.push('produção fora da API');
    if (a.events.some(e => !e.kgBasis)) issues.push('turnos específicos da máquina não confirmados');
    if (losses.some(l => resourceCode.get(l.resource_id)?.trim() !== '101' && resourceIds.includes(l.resource_id) && (!l.machine_operator_name?.trim() ||
      (l.machine_operator_name.trim() === name && l.weight_kg == null)))) issues.push('perdas sem operador ou peso na máquina');
    const operatorIds = [...new Set(a.events.flatMap(e => e.operator_id ? [e.operator_id] : []))];
    if (operatorIds.length > 1) issues.push('mais de um cadastro para o mesmo nome');
    if (summary.efficiencyIndexPercent === null && summary.preview?.efficiencyIndexPercent == null) issues.push('IEO indisponível');
    return { summary, items, operatorIds, resourceIds, shiftStops, shiftCredits: credited.get(name) ?? [], issues, itemsSpentMinutes: totalSpent, itemsSpentMinutesDisplay, shifts: shiftRows, daily, losses: lossRows };
  };

  return {
    ranking,
    ...(provisional.count ? {teamPreview:{
      count: withIndex.length + provisional.count,
      performance: pct((tStd + provisional.standard)/(tWorked + provisional.worked)),
      utilization: pct((tWorked + provisional.worked)/(tShift + provisional.shift)),
      rate: r1(60 * (tKg + provisional.kg)/(tShift + provisional.shift)),
      qualityPercent: pct(1 - (tLoss + provisional.loss) / (tKg + provisional.kg)),
      efficiencyIndexPercent: pct((tStdQ + provisional.idealQuality) / (tShift + provisional.shift))
    }} : {}),
    teamIndexPercent: tShift > 0 ? pct(tStdQ / tShift) : null,
    teamPerformancePercent: tWorked > 0 ? pct(tStd / tWorked) : null,
    teamUtilizationPercent: tShift > 0 ? pct(tWorked / tShift) : null,
    teamQualityPercent: tKg > 0 ? pct((tKg - tLoss) / tKg) : null,
    teamAvgKgPerShiftHour: tShift > 0 ? r1(tKg / (tShift / 60)) : null,
    totalShifts: withIndex.reduce((s, r) => s + r.shiftCount, 0),
    detail,
  };
}
