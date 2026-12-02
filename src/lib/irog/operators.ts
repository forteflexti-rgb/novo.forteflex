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
import { MAX_EVENT_MINUTES, findStandard, idealMinutesFor, unionMinutes, type ResourceStandard } from './engine';
import { isSetupLoss, machineShiftWindows, opRateKgPerHour, scheduledResources, splitShifts, type CreditedShift } from './extrusion';
import type { IrogSourceData } from './overview';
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

export interface OperatorItemRow {
  machine: string;
  productId: string | null;
  productName: string;
  unit: string;
  records: number;
  quantity: number;
  producedKg: number;
  /** Soma da duração dos apontamentos do item (tempo gasto no item). */
  spentMinutes: number;
  standardMinutes: number | null;
  /** Meta (padrão de ciclo) e ritmo real, na unidade do item por hora. */
  targetPerHour: number | null;
  actualPerHour: number | null;
  /** % da meta = minutos-meta ÷ tempo gasto. */
  targetPercent: number | null;
  /** Participação do item no tempo apontado do operador. */
  timeSharePercent: number;
}

export interface OperatorShiftRow {
  date: string;
  shiftCode: string;
  shiftMinutes: number;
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
  summary: OperatorRankingRow;
  items: OperatorItemRow[];
  shifts: OperatorShiftRow[];
  daily: OperatorDailyRow[];
  losses: OperatorLossRow[];
}

export interface OperatorEfficiencyResult {
  ranking: OperatorRankingRow[];
  /** IEO da equipe = Σ(minutos-meta × qualidade) ÷ Σ horas de turno, só de quem tem índice. */
  teamIndexPercent: number | null;
  teamPerformancePercent: number | null;
  teamUtilizationPercent: number | null;
  teamQualityPercent: number | null;
  totalShifts: number;
  detail: (name: string) => OperatorDetail | null;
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

/** Calcula o ranking e, sob demanda, a ficha de cada operador. */
export function analyzeOperators(
  events: IrogSourceData['events'],
  losses: IrogSourceData['losses'],
  data: Pick<IrogSourceData, 'standards' | 'shifts' | 'products' | 'resources' | 'lossReasons' | 'orders' | 'orderOperations' | 'operatorShifts'>,
): OperatorEfficiencyResult {
  const resourceCode = new Map(data.resources.map((r) => [r.id, r.code]));
  const scheduled = scheduledResources(data.operatorShifts);
  const orderNumber = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));
  const rateCache = new Map<string, number | null>();
  const opRateFor = (e: OpEvent): number | null => {
    const num = e.order_id ? orderNumber.get(e.order_id) ?? null : null;
    const key = `${e.resource_id}|${num ?? ''}`;
    if (!rateCache.has(key)) rateCache.set(key, opRateKgPerHour(data.orderOperations ?? [], num, e.resource_id));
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
  // perda vai para quem estava na máquina (machine_operator_name); operator_name é quem lançou
  for (const l of losses) {
    const a = l.machine_operator_name ? ops.get(l.machine_operator_name.trim()) : undefined;
    if (!a) continue;
    // todas contam na qualidade; o setup é separado só para ser mostrado à parte
    if (isSetupLoss(l.reason_id, data.lossReasons)) a.setupLosses.push(l);
    else a.losses.push(l);
  }

  // Máquinas SEM turnos do operador: turnos do cadastro geral, turno conta se apontou ≥ 60 min.
  const allIv = [...ops.values()].flatMap((a) => a.ivGlobal);
  const windows = allIv.length ? shiftWindows(data.shifts, Math.min(...allIv.map((x) => x[0])), Math.max(...allIv.map((x) => x[1]))) : [];

  // Máquinas COM turnos do operador (extrusora): turno repartido entre quem apontou nele.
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

  const counted = new Map<string, Array<Window & { worked: number }>>();
  const summaryOf = (a: Analyzed): OperatorRankingRow => {
    const lo = a.iv.length ? Math.min(...a.iv.map((x) => x[0])) : 0;
    const hi = a.iv.length ? Math.max(...a.iv.map((x) => x[1])) : 0;
    const minutes = a.iv.length ? unionMinutes(a.iv, lo, hi) : 0;
    const ws: Array<Window & { worked: number }> = [];
    if (a.ivGlobal.length) {
      for (const w of windows) {
        if (w.b < lo || w.a > hi) continue;
        const worked = unionMinutes(a.ivGlobal, w.a, w.b);
        if (worked >= OPERATOR_SHIFT_MIN_MINUTES) ws.push({ ...w, worked });
      }
    }
    const globalCount = ws.length;
    let sharedCount = 0;
    for (const c of credited.get(a.name) ?? []) {
      // na extrusora o "turno" do operador é a parte dele: net = minutos de turno atribuídos a ele
      ws.push({ key: c.key, date: c.date, code: c.code, a: c.a, b: c.b, net: c.credited, worked: c.worked });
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
    const utilization = shiftMinutes > 0 ? minutes / shiftMinutes : null;
    // Qualidade sobre a parte do período em que a perda tem operador (API); aplicada ao índice
    const quality = a.apiKg > 0 ? Math.max(0, (a.apiKg - lossKg) / a.apiKg) : null;
    return {
      name: a.name,
      machines: [...new Set(a.events.map((e) => resourceCode.get(e.resource_id) ?? e.resource_id))].sort(),
      records: a.events.length,
      workedMinutes: Math.round(minutes),
      shiftCount: Math.round((globalCount + sharedCount) * 10) / 10,
      shiftMinutes: Math.round(shiftMinutes),
      producedKg: r1(kg),
      kgPerHour: minutes > 0 ? r1(kg / (minutes / 60)) : null,
      targetKgPerHour,
      standardMinutes: Math.round(ideal),
      performancePercent: pct(performance),
      utilizationPercent: pct(utilization),
      standardCoveragePercent: a.events.length ? Math.round((withStd / a.events.length) * 100) : 0,
      lossKg: a.apiKg > 0 ? r1(lossKg) : null,
      setupLossKg: a.apiKg > 0 ? r1(setupLossKg) : null,
      qualityPercent: pct(quality),
      efficiencyIndexPercent: performance !== null && utilization !== null && quality !== null ? pct(performance * utilization * quality) : null,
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
    const summary = ranking.find((r) => r.name === name)!;
    const ws = counted.get(name) ?? [];

    // Item a item (máquina × produto × unidade)
    // Extrusora: item medido em kg (a meta da OP é kg/h); demais máquinas: na unidade do apontamento.
    const itemMap = new Map<string, OperatorItemRow & { _std: ResourceStandard | null; _stdMin: number; _stdSpent: number; _kgMeta: number; _kgBasis: boolean }>();
    for (const e of a.events) {
      const machine = resourceCode.get(e.resource_id) ?? e.resource_id;
      const unit = e.kgBasis ? 'kg' : e.unit;
      const key = `${machine}|${e.product_id ?? ''}|${unit}`;
      const it = itemMap.get(key) ?? {
        machine, productId: e.product_id, productName: (e.product_id && productName.get(e.product_id)) || 'Produto não identificado', unit,
        records: 0, quantity: 0, producedKg: 0, spentMinutes: 0, standardMinutes: null, targetPerHour: null, actualPerHour: null, targetPercent: null, timeSharePercent: 0,
        _std: e.std, _stdMin: 0, _stdSpent: 0, _kgMeta: 0, _kgBasis: e.kgBasis,
      };
      itemMap.set(key, it);
      it.records += 1;
      it.quantity += e.kgBasis ? Number(e.net_weight_kg ?? 0) : Number(e.quantity);
      if (e.kgBasis && e.stdMinutes !== null) it._kgMeta += Number(e.net_weight_kg ?? 0);
      it.producedKg += Number(e.net_weight_kg ?? 0);
      const dur = e.startMs !== null && e.endMs !== null ? (e.endMs - e.startMs) / 60000 : 0;
      it.spentMinutes += dur;
      if (e.stdMinutes !== null) {
        it._stdMin += e.stdMinutes;
        it._stdSpent += dur;
        it._std = it._std ?? e.std;
      }
    }
    const totalSpent = [...itemMap.values()].reduce((s, i) => s + i.spentMinutes, 0);
    const items: OperatorItemRow[] = [...itemMap.values()]
      .map(({ _std, _stdMin, _stdSpent, _kgMeta, _kgBasis, ...i }) => ({
        ...i,
        quantity: Math.round(i.quantity * 1000) / 1000,
        producedKg: r1(i.producedKg),
        spentMinutes: Math.round(i.spentMinutes),
        standardMinutes: _stdSpent > 0 ? Math.round(_stdMin) : null,
        // extrusora: meta ponderada das OPs do item (kg com meta ÷ minutos-meta)
        targetPerHour: _kgBasis
          ? _stdMin > 0 ? r1(_kgMeta / (_stdMin / 60)) : null
          : _std ? r1(_std.type === 'rate_per_hour' ? _std.value : 3600 / _std.value) : null,
        actualPerHour: i.spentMinutes > 0 ? r1(i.quantity / (i.spentMinutes / 60)) : null,
        targetPercent: _stdSpent > 0 ? pct(_stdMin / _stdSpent) : null,
        timeSharePercent: totalSpent > 0 ? Math.round((i.spentMinutes / totalSpent) * 1000) / 10 : 0,
      }))
      .sort((x, y) => y.spentMinutes - x.spentMinutes);

    // Turnos: minutos-meta e kg rateados pela parte de cada apontamento dentro do turno
    const shiftRows: OperatorShiftRow[] = ws
      .map((w) => {
        let std = 0;
        let kg = 0;
        const machines = new Set<string>();
        for (const e of a.events) {
          if (e.startMs === null || e.endMs === null) continue;
          const dur = e.endMs - e.startMs;
          const part = dur > 0 ? overlap(e.startMs, e.endMs, w.a, w.b) / dur : e.startMs >= w.a && e.startMs < w.b ? 1 : 0;
          if (part <= 0) continue;
          std += (e.stdMinutes ?? 0) * part;
          kg += Number(e.net_weight_kg ?? 0) * part;
          machines.add(resourceCode.get(e.resource_id) ?? e.resource_id);
        }
        return {
          date: w.date, shiftCode: w.code, shiftMinutes: w.net, workedMinutes: Math.round(w.worked), standardMinutes: Math.round(std),
          producedKg: r1(kg), machines: [...machines].sort(),
          utilizationPercent: pct(w.worked / w.net), performancePercent: w.worked > 0 ? pct(std / w.worked) : null,
        };
      })
      .sort((x, y) => x.date.localeCompare(y.date) || x.shiftCode.localeCompare(y.shiftCode));

    // Dia a dia (data do turno)
    const dayMap = new Map<string, { shift: number; worked: number; std: number; kg: number; loss: number }>();
    for (const s of shiftRows) {
      const d = dayMap.get(s.date) ?? { shift: 0, worked: 0, std: 0, kg: 0, loss: 0 };
      d.shift += s.shiftMinutes;
      d.worked += s.workedMinutes;
      d.std += s.standardMinutes;
      d.kg += s.producedKg;
      dayMap.set(s.date, d);
    }
    for (const l of [...a.losses, ...a.setupLosses]) {
      const d = dayMap.get(l.production_date);
      if (d) d.loss += Number(l.weight_kg ?? 0);
    }
    const daily: OperatorDailyRow[] = [...dayMap]
      .sort(([x], [y]) => x.localeCompare(y))
      .map(([date, d]) => {
        const perf = d.worked > 0 ? d.std / d.worked : null;
        const util = d.shift > 0 ? d.worked / d.shift : null;
        const apiKg = a.apiKgByDay.get(date) ?? 0;
        const q = apiKg > 0 ? Math.max(0, (apiKg - d.loss) / apiKg) : null;
        return {
          date, shiftMinutes: d.shift, workedMinutes: d.worked, standardMinutes: d.std, producedKg: r1(d.kg),
          lossKg: apiKg > 0 ? r1(d.loss) : null,
          performancePercent: pct(perf), utilizationPercent: pct(util), qualityPercent: pct(q),
          efficiencyIndexPercent: perf !== null && util !== null && q !== null ? pct(perf * util * q) : null,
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

    return { summary, items, shifts: shiftRows, daily, losses: lossRows };
  };

  return {
    ranking,
    teamIndexPercent: tShift > 0 ? pct(tStdQ / tShift) : null,
    teamPerformancePercent: tWorked > 0 ? pct(tStd / tWorked) : null,
    teamUtilizationPercent: tShift > 0 ? pct(tWorked / tShift) : null,
    teamQualityPercent: tKg > 0 ? pct((tKg - tLoss) / tKg) : null,
    totalShifts: withIndex.reduce((s, r) => s + r.shiftCount, 0),
    detail,
  };
}
