import {machineReview,reviewTotals} from '../analytics/machineReview';
import { machineBalance } from '../analytics/machineBalance';
import { opRateKgPerHour as rate101 } from './extrusion';
/**
 * Monta o painel IROG (formato IrogFactoryOverview das telas) a partir das linhas do Supabase,
 * usando o motor puro de ./engine.ts. Sem acesso a banco: recebe os dados já carregados.
 *
 * Grão: recurso × dia (o turno não vem em ~48% dos apontamentos do Iniflex).
 * Janela do dia: 00:00–24:00 no horário de Brasília (UTC−3).
 */
import { buildFinishedGoods } from './finishedGoods';
import { buildOpMetaIndex } from './opMeta';
import { splitDowntimeByDay } from './downtimeSplit';
import {
  IROG_CALC_VERSION,
  MAX_EVENT_MINUTES,
  calculateIrogGrain,
  consolidateIrog,
  unionMinutes,
  type IrogResult,
  type ResourceStandard,
} from './engine';
import { analyzeOperators, ieoScope } from './operators';
import { shiftOfEvent } from './shiftOf';
import type {
  CalculationStatus,
  DashboardFilters,
  IrogEntityMetrics,
  IrogFactoryOverview,
  MachineStatus,
  OperatorRankingRow,
} from '../../types';

export interface IrogSourceData {
  sectors: Array<{ id: string; code: string; name: string }>;
  lines: Array<{ id: string; code: string; name: string; sector_id: string }>;
  shifts: Array<{ id: string; name: string; code?: string | null; start_time?: string | null; end_time?: string | null; break_minutes?: number | null }>;
  products: Array<{ id: string; name: string }>;
  resources: Array<{ id: string; code: string; name: string; sector_id: string; line_id: string | null; active: boolean; schedule_mode?: string | null }>;
  events: Array<{
    id: string; resource_id: string; step_id: string | null; product_id: string | null; shift_id: string | null;
    operator_id: string | null; order_id: string | null; production_date: string; started_at: string | null;
    ended_at: string | null; worked_minutes: number | null; quantity: number; unit: string; net_weight_kg: number | null; source: string;
    badgeVerified?: boolean;
    operator_name?: string | null;
  }>;
  losses: Array<{ evidence?: import('./evidence101').LossEvidence; id: string; resource_id: string; order_id?: string | null; production_date: string; quantity: number | null; unit: string | null; weight_kg: number | null; reason_id: string | null; reason_text: string | null; source: string; created_at: string; operator_name?: string | null; machine_operator_name?: string | null }>;
  downtime: Array<{ id: string; resource_id: string | null; production_date: string | null; duration_minutes: number; reason: string; reason_id: string | null; status: string; started_at: string | null; ended_at?: string | null; created_at: string; source: string | null }>;
  calendars: Array<{ resource_id: string; weekday: number; shift_id: string; planned_minutes: number; valid_from: string; valid_to: string | null }>;
  exceptions: Array<{ resource_id: string | null; exception_date: string; shift_id: string | null; kind: string; minutes: number | null }>;
  standards: Array<{ resource_id: string; product_id: string | null; step_id: string | null; standard_type: 'rate_per_hour' | 'cycle_seconds'; value: number; unit: string; valid_from: string; valid_to: string | null; source?: string | null }>;
  downtimeReasons: Array<{ id: string; name: string; category: string | null; is_planned: boolean }>;
  /** counts_for_operator = false: perda de setup, fora da qualidade do IEO (mostrada à parte). */
  lossReasons: Array<{ id: string; name: string; category: string | null; counts_for_operator?: boolean | null }>;
  goals: Array<{ metric: string; target_percent: number | null; sector_id: string | null; line_id: string | null; resource_id: string | null; active: boolean }>;
  /** Número de cada OP (o mesmo número pode existir com origem planilha e API). */
  orders?: Array<{ id: string; order_number: string; customer_name?: string | null }>;
  /** OP × etapa × máquina do Iniflex: base da meta do operador (kg planejado ÷ tempo previsto). */
  orderOperations?: Array<{
    source?: string; scheduled_start?: string | null; scheduled_end?: string | null; setup_minutes?: number | null;
    order_number: string; resource_id: string | null; resource_code: string; step_code: string;
    planned_weight_kg: number | null; planned_minutes: number | null; planned_quantity: number | null; status: string | null;
    /** Sequência da etapa no roteiro da OP (a maior é a última etapa). */
    step_seq?: number | null;
  }>;
  /** Turnos do operador por máquina (só IEO). Máquina com turnos aqui usa a regra da extrusora. */
  operatorShifts?: Array<{ resource_id: string; code: string; start_time: string; end_time: string; break_minutes: number; valid_from: string; valid_to: string | null }>;
}

const DAY_MS = 86400000;
const BRT_OFFSET_MS = 3 * 3600000;
const dayStartMs = (date: string) => Date.parse(`${date}T00:00:00Z`) + BRT_OFFSET_MS;
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const pct = (v: number | null) => (v === null ? null : Number((v * 100).toFixed(2)));
const inRange = (date: string, from: string, to: string | null) => date >= from && (to === null || date <= to);

function isoWeek(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / DAY_MS - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-S${String(week).padStart(2, '0')}`;
}

interface Grain {
  resourceId: string;
  date: string;
  result: IrogResult;
  eventIds: string[];
  validRun: boolean;
  /** Volume acabado na unidade do apontamento (mt, mil, kg…): quantidade somada por unidade. */
  volumes: Record<string, number>;
  producedKg: number;
  lossKg: number;
  downtimeMinutes: number;
}

export function buildIrogOverview(data: IrogSourceData, filters: Partial<DashboardFilters>): IrogFactoryOverview {
  const start = filters.startDate || '0000-01-01';
  const end = filters.endDate || '9999-12-31';
  const lineById = new Map(data.lines.map((l) => [l.id, l]));
  const sectorById = new Map(data.sectors.map((s) => [s.id, s]));
  const reasonById = new Map(data.downtimeReasons.map((r) => [r.id, r]));
  const productName = new Map(data.products.map((p) => [p.id, p.name]));

  const resources = data.resources.filter(
    (r) =>
      r.active &&
      (!filters.sectorId || r.sector_id === filters.sectorId) &&
      (!filters.lineId || r.line_id === filters.lineId) &&
      (!filters.machineId || r.id === filters.machineId),
  );
  const resourceIds = new Set(resources.map((r) => r.id));
  const onDemandIds = new Set(resources.filter((r) => r.schedule_mode === 'on_demand').map((r) => r.id));
  const keep = (src: string | null | undefined) => src === 'iniflex_api';

  const sameFilters = (e: IrogSourceData['events'][number]) =>
    resourceIds.has(e.resource_id) && keep(e.source) &&
      (!filters.shiftId || shiftOfEvent(e, data.shifts) === filters.shiftId) &&
      (!filters.productId || e.product_id === filters.productId) &&
      // operador do Iniflex vem pelo NOME (operator_id é sempre vazio nos dados da API e da planilha)
      (!filters.operatorId || e.operator_name?.trim() === filters.operatorId || e.operator_id === filters.operatorId) &&
      (!filters.orderId || e.order_id === filters.orderId);
  const events = data.events.filter((e) => e.production_date >= start && e.production_date <= end && sameFilters(e));
  // Apontamentos que cruzam a meia-noite (inclusive o do dia anterior ao período): só para o tempo produzindo.
  const runEvents = data.events.filter((e) => e.production_date <= end && e.started_at && e.ended_at && sameFilters(e));
  // Perdas e paradas do Iniflex são por recurso × dia: filtros de produto/OP/operador não se aplicam a elas.
  const losses = data.losses.filter((l) => resourceIds.has(l.resource_id) && l.production_date >= start && l.production_date <= end && keep(l.source));
  // paradas de vários dias: cada dia recebe a parte que caiu nos turnos programados da máquina
  // (ver ./downtimeSplit.ts). Janelas = turnos do calendário que começam no dia (+ turno extra − feriado).
  const hm = (t: string | null | undefined) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const shiftById = new Map(data.shifts.map((s) => [s.id, s]));
  const withCalendar = new Set(data.calendars.map((c) => c.resource_id));
  const shiftWindow = (date: string, shiftId: string | null): [number, number, number] | null => {
    const s = shiftId ? shiftById.get(shiftId) : null;
    const a = hm(s?.start_time);
    const b = hm(s?.end_time);
    if (a === null || b === null) return null;
    const start = dayStartMs(date) + a * 60000;
    const gross = ((b - a + 1440) % 1440) || 1440;
    const net = Math.max(0, gross - Number(s?.break_minutes ?? 0));
    return [start, start + gross * 60000, net / gross];
  };
  const scheduleWindows = (resourceId: string, date: string): Array<[number, number, number]> | null => {
    if (!withCalendar.has(resourceId)) return null;
    const exc = data.exceptions.filter((x) => x.exception_date === date && (x.resource_id === null || x.resource_id === resourceId));
    if (exc.some((x) => (x.kind === 'holiday' || x.kind === 'planned_stop') && !x.shift_id && x.minutes === null)) return [];
    const ids = data.calendars
      .filter((c) => c.resource_id === resourceId && c.weekday === weekday(date) && inRange(date, c.valid_from, c.valid_to))
      .map((c) => c.shift_id)
      .filter((id) => !exc.some((x) => (x.kind === 'holiday' || x.kind === 'planned_stop') && x.shift_id === id));
    for (const x of exc) if (x.kind === 'extra_shift' && x.shift_id) ids.push(x.shift_id);
    return ids.map((id) => shiftWindow(date, id)).filter((w): w is [number, number, number] => !!w);
  };
  const downtime = splitDowntimeByDay(data.downtime, scheduleWindows).filter(
    (d) => d.resource_id && resourceIds.has(d.resource_id) && d.production_date && d.production_date >= start && d.production_date <= end && keep(d.source),
  );

  // ---- Grãos recurso × dia (todo dia com produção, perda ou parada) ----
  const keys = new Set<string>();
  for (const e of events) keys.add(`${e.resource_id}|${e.production_date}`);
  for (const l of losses) keys.add(`${l.resource_id}|${l.production_date}`);
  for (const d of downtime) keys.add(`${d.resource_id}|${d.production_date}`);

  // Dias PROGRAMADOS sem nenhum apontamento também entram (máquina programada e parada = perda de
  // disponibilidade). Período: o filtro, ou o intervalo dos dados quando não há filtro de datas.
  const dataDates = [...keys].map((k) => k.split('|')[1]).sort();
  const from = filters.startDate || dataDates[0];
  const to = filters.endDate || dataDates.at(-1);
  if (from && to) {
    const todayBrt = new Date(Date.now() - BRT_OFFSET_MS).toISOString().slice(0, 10);
    const last = to < todayBrt ? to : todayBrt; // não conta dias futuros
    let day = 0;
    for (let t = Date.parse(`${from}T12:00:00Z`); day < 400; t += DAY_MS, day++) {
      const date = new Date(t).toISOString().slice(0, 10);
      if (date > last) break;
      for (const r of resources) {
        // Feriado/parada programada do dia inteiro (sem turno e sem minutos): o dia não é programado.
        const dayOff = data.exceptions.some(
          (x) =>
            x.exception_date === date && (x.resource_id === null || x.resource_id === r.id) &&
            (x.kind === 'holiday' || x.kind === 'planned_stop') && x.shift_id === null && (x.minutes === null || x.minutes === undefined),
        );
        if (!dayOff && data.calendars.some((c) => c.resource_id === r.id && c.weekday === weekday(date) && inRange(date, c.valid_from, c.valid_to))) {
          keys.add(`${r.id}|${date}`);
        }
      }
    }
  }

  // Referência do desempenho: meta da OP do Iniflex na máquina (ver ./opMeta.ts)
  const machine101 = new Set(data.resources.filter(r => r.code.trim() === '101').map(r => r.id));
  const opMeta = buildOpMetaIndex(data.orderOperations ?? []);
  const orderNumberById = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));

  const grains: Grain[] = [];
  for (const key of keys) {
    const [resourceId, date] = key.split('|');
    const ws = dayStartMs(date);

    // Calendário do recurso no dia (null = não cadastrado)
    const cal = data.calendars.filter((c) => c.resource_id === resourceId && c.weekday === weekday(date) && inRange(date, c.valid_from, c.valid_to));
    const hasCalendar = data.calendars.some((c) => c.resource_id === resourceId);
    let calendarMinutes: number | null = hasCalendar ? cal.reduce((s, c) => s + c.planned_minutes, 0) : null;

    // Recurso SOB DEMANDA sem grade: programado exatamente no tempo em que foi acionado (união dos
    // horários apontados no dia). Dias sem acionamento não são programados.
    const onDemand = !hasCalendar && onDemandIds.has(resourceId);
    if (onDemand) {
      const intervals: Array<[number, number]> = events
        .filter((e) => e.resource_id === resourceId && e.production_date === date && e.started_at && e.ended_at)
        .map((e) => [Date.parse(e.started_at as string), Date.parse(e.ended_at as string)] as [number, number])
        .filter(([a, b]) => b >= a && (b - a) / 60000 <= MAX_EVENT_MINUTES);
      calendarMinutes = Math.round(unionMinutes(intervals, ws, ws + DAY_MS) * 100) / 100;
    }
    if (calendarMinutes !== null && !onDemand) {
      for (const x of data.exceptions.filter((x) => x.exception_date === date && (x.resource_id === null || x.resource_id === resourceId))) {
        const mins = x.minutes ?? null;
        if (x.kind === 'holiday' || x.kind === 'planned_stop') {
          // sem minutos informados = o período inteiro (o turno indicado ou, sem turno, o dia todo)
          const periodMinutes = x.shift_id ? cal.filter((c) => c.shift_id === x.shift_id).reduce((s, c) => s + c.planned_minutes, 0) : calendarMinutes;
          calendarMinutes = Math.max(0, calendarMinutes - (mins === null ? periodMinutes : mins));
        }
        if (x.kind === 'extra_shift') calendarMinutes += mins ?? 0;
      }
    }

    const gEvents = events.filter((e) => e.resource_id === resourceId && e.production_date === date);
    const gLosses = losses.filter((l) => l.resource_id === resourceId && l.production_date === date);
    const gDown = downtime.filter((d) => d.resource_id === resourceId && d.production_date === date);
    const standards: ResourceStandard[] = data.standards
      .filter((s) => s.resource_id === resourceId && inRange(date, s.valid_from, s.valid_to))
      .map((s) => ({ productId: s.product_id, stepId: s.step_id, type: s.standard_type, value: Number(s.value), unit: s.unit, validFrom: s.valid_from, provisional: /^PROVIS/i.test(s.source ?? '') }));

    const result = calculateIrogGrain({
      resourceId,
      date,
      shiftId: null,
      calendarMinutes,
      window: { startMs: ws, endMs: ws + DAY_MS },
      // apontamentos de outro dia que cruzam este (3º turno passando da meia-noite): contam no tempo produzindo
      crossingRunIntervals: runEvents
        .filter((e) => e.resource_id === resourceId && e.production_date !== date && e.started_at && e.ended_at)
        .map((e) => [Date.parse(e.started_at as string), Date.parse(e.ended_at as string)] as [number, number])
        .filter(([a, b]) => a < ws + DAY_MS && b > ws),
      qualityBasis: 'weight',
      standards,
      production: gEvents.map((e) => ({
        id: e.id,
        productId: e.product_id,
        stepId: e.step_id,
        quantity: Number(e.quantity),
        unit: e.unit,
        weightKg: e.net_weight_kg === null ? null : Number(e.net_weight_kg),
        opRateKgPerHour: machine101.has(e.resource_id)
          ? rate101(data.orderOperations ?? [], e.order_id ? orderNumberById.get(e.order_id) : null, e.resource_id)
          : opMeta.rate(e.order_id ? orderNumberById.get(e.order_id) : null, e.resource_id),
        startMs: e.started_at ? Date.parse(e.started_at) : null,
        endMs: e.ended_at ? Date.parse(e.ended_at) : null,
      })),
      losses: gLosses.map((l) => ({ id: l.id, productId: null, stepId: null, quantity: Number(l.weight_kg ?? l.quantity ?? 0), unit: l.weight_kg !== null ? 'kg' : l.unit ?? '' })),
      downtime: gDown.map((d) => ({
        id: d.id,
        minutes: Number(d.duration_minutes),
        isPlanned: d.reason_id && reasonById.has(d.reason_id) ? reasonById.get(d.reason_id)!.is_planned : null,
      })),
    });

    grains.push({
      resourceId,
      date,
      result,
      validRun: gEvents.every(e=>e.net_weight_kg != null && !!e.started_at && !!e.ended_at &&
        Date.parse(e.ended_at)>Date.parse(e.started_at)) &&
        !result.warnings.some(w=>w.code==='APONTAMENTO_DURACAO_IGNORADA'),
      eventIds: gEvents.map((e) => e.id),
      volumes: gEvents.reduce<Record<string, number>>((acc, e) => {
        const u = (e.unit || '').toLowerCase();
        if (u) acc[u] = (acc[u] ?? 0) + Number(e.quantity ?? 0);
        return acc;
      }, {}),
      producedKg: gEvents.reduce((s, e) => s + Number(e.net_weight_kg ?? 0), 0),
      lossKg: gLosses.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0),
      downtimeMinutes: gDown.reduce((s, d) => s + Number(d.duration_minutes), 0),
    });
  }

  const goalFor = (level: string, id: string | null) => {
    const g = data.goals.find(
      (x) =>
        x.active && x.metric === 'irog' && x.target_percent !== null &&
        (level === 'machine' ? x.resource_id === id : level === 'line' ? x.line_id === id && !x.resource_id : level === 'sector' ? x.sector_id === id && !x.line_id && !x.resource_id : !x.sector_id && !x.line_id && !x.resource_id),
    );
    return g ? Number(g.target_percent) : null;
  };

  const metrics = (
    gs: Grain[],
    base: { id: string; code?: string; name: string; level: IrogEntityMetrics['level']; sectorId?: string; sectorName?: string; lineId?: string | null; lineName?: string | null; machineStatus?: MachineStatus },
  ): IrogEntityMetrics => {
    const c = consolidateIrog(gs.map((g) => g.result));
    const produced = gs.reduce((s, g) => s + g.producedKg, 0);
    const loss = gs.reduce((s, g) => s + g.lossKg, 0);
    const status: CalculationStatus =
      c.irog !== null ? 'complete' : c.availability !== null || c.performance !== null || c.quality !== null ? 'partial' : 'incomplete';
    const target = goalFor(base.level, base.level === 'factory' ? null : base.id);
    const irogPercent = pct(c.irog);
    const reasons = new Map<string, number>();
    for (const g of gs)
      for (const p of g.result.pending) {
        // agrupa por tipo de cadastro faltante (sem detalhar produto/etapa na lista)
        const required = p.required
          .replace(/ para produto .*$/, '')
          .replace(/ na unidade .*$/, ' na unidade do apontamento')
          .replace(/ \([a-z_]+(\.[a-z_]+)?\)/g, ''); // sem nomes técnicos de tabelas na tela
        const key = `${p.message} Necessário: ${required}.`;
        reasons.set(key, (reasons.get(key) ?? 0) + Math.max(1, p.affectedRecords));
      }
    for (const g of gs)
      for (const w of g.result.warnings) {
        if (w.code !== 'PARADA_NAO_APONTADA' && w.code !== 'PERFORMANCE_ACIMA_100') continue;
        const key =
          w.code === 'PARADA_NAO_APONTADA'
            ? 'Aviso: tempo programado sem apontamento nem parada registrada (conta como parada não apontada).'
            : 'Aviso: performance acima de 100% — o padrão produtivo pode estar subestimado.';
        reasons.set(key, (reasons.get(key) ?? 0) + 1);
      }
    const ok = gs.filter((g) => g.result.status === 'ok');
    const sumT = (f: (g: Grain) => number | null) => gs.reduce((s, g) => s + (f(g) ?? 0), 0);
    return {
      ...base,
      theoreticalCapacityPerHour: null,
      irogPercent,
      availabilityPercent: pct(c.availability),
      performancePercent: pct(c.performance),
      qualityPercent: produced > 0 ? Number((((produced - loss) / produced) * 100).toFixed(2)) : null,
      plannedQuantity: 0,
      producedQuantity: Number(produced.toFixed(3)),
      approvedQuantity: Number((produced - loss).toFixed(3)),
      lossQuantity: Number(loss.toFixed(3)),
      plannedTimeMinutes: Math.round(sumT((g) => g.result.totals.scheduledMinutes)),
      observedRunMinutes: gs.every(g=>g.validRun && (!g.eventIds.length || g.result.totals.observedRunMinutes !== null))
        ? sumT(g=>g.result.totals.observedRunMinutes) : null,
      operatingTimeMinutes: Math.round(sumT((g) => g.result.totals.operatingMinutes ?? g.result.totals.observedRunMinutes)),
      downtimeMinutes: Math.round(gs.reduce((s, g) => s + g.downtimeMinutes, 0)),
      targetIrogPercent: target,
      irogDeviationPercent: target !== null && irogPercent !== null ? Number((irogPercent - target).toFixed(2)) : null,
      goalAttainmentPercent: 0,
      status,
      recordsCount: gs.reduce((s, g) => s + g.eventIds.length, 0),
      finishedVolumes: Object.entries(
        gs.reduce<Record<string, number>>((acc, g) => {
          for (const [u, q] of Object.entries(g.volumes)) acc[u] = (acc[u] ?? 0) + q;
          return acc;
        }, {}),
      )
        .map(([unit, quantity]) => ({ unit, quantity: Number(quantity.toFixed(3)) }))
        .sort((a, b) => b.quantity - a.quantity),
      incompleteCount: c.pendingGrains,
      memory: {
        methodology: `IROG = Disponibilidade × Performance × Qualidade, por recurso × dia (${IROG_CALC_VERSION}). Ver docs/irog-metodologia.md.`,
        normalizationMethod:
          'Quantidades convertidas em minutos padrão pelo padrão produtivo (produto × etapa × recurso); consolidação por soma de tempos, nunca média de percentuais. Qualidade por peso (kg), pois o Iniflex registra perdas só em kg.',
        plannedTimeMinutes: Math.round(sumT((g) => g.result.totals.calendarMinutes)),
        excludedPlannedDowntimeMinutes: Math.round(sumT((g) => g.result.totals.plannedStopMinutes)),
        effectivePlannedTimeMinutes: Math.round(sumT((g) => g.result.totals.scheduledMinutes)),
        unplannedDowntimeMinutes: Math.round(sumT((g) => g.result.totals.unplannedStopMinutes + g.result.totals.unrecordedStopMinutes)),
        operatingTimeMinutes: Math.round(ok.reduce((s, g) => s + (g.result.totals.operatingMinutes ?? 0), 0)),
        theoreticalOutput: null,
        standardEarnedMinutes: c.okGrains > 0 ? Number(c.idealMinutes.toFixed(1)) : null,
        producedQuantity: Number(produced.toFixed(3)),
        approvedQuantity: Number((produced - loss).toFixed(3)),
        lossQuantity: Number(loss.toFixed(3)),
        incompleteReasons: [...reasons].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} (${n} ocorrência${n > 1 ? 's' : ''})`),
        sourceRecordIds: gs.flatMap((g) => g.eventIds).slice(0, 500),
        cycleStandardsUsed: data.standards
          .filter((s) => gs.some((g) => g.resourceId === s.resource_id))
          .map((s) => {
            const r = data.resources.find((x) => x.id === s.resource_id);
            const perHour = s.standard_type === 'rate_per_hour' ? Number(s.value) : 3600 / Number(s.value);
            return { machineName: r?.name ?? s.resource_id, productName: s.product_id ? productName.get(s.product_id) ?? s.product_id : 'Todos os produtos', cycleTimeMinutes: Number((60 / perHour).toFixed(4)), capacityPerHour: perHour, source: 'cycle_standard' as const };
          }),
      },
    };
  };

  const openStop = new Set(data.downtime.filter((d) => keep(d.source) && d.status === 'open' && d.resource_id).map((d) => d.resource_id as string));
  const machineStatus = (id: string): MachineStatus => (openStop.has(id) ? 'stopped' : grains.some((g) => g.resourceId === id && g.eventIds.length > 0) ? 'operating' : 'idle');

  const machines = resources.map((r) => {
    const line = r.line_id ? lineById.get(r.line_id) : undefined;
    const metric = metrics(grains.filter((g) => g.resourceId === r.id), {
      id: r.id, code: r.code, name: r.name, level: 'machine', sectorId: r.sector_id, sectorName: sectorById.get(r.sector_id)?.name,
      lineId: r.line_id, lineName: line?.name ?? null, machineStatus: machineStatus(r.id),
    });
    const balance = machineBalance(r.id,events,losses);
    const performance = reviewTotals(machineReview({events,losses:[],products:data.products,resources,orders:data.orders,orderOperations:data.orderOperations},r.id,start,end).rows);
    const stops = downtime.filter(d=>d.resource_id===r.id).length;
    const scheduled = data.operatorShifts?.some(s=>s.resource_id===r.id && s.valid_from<=start && (!s.valid_to||s.valid_to>=end))??false;
    return { ...metric, balance, performanceReview:{...performance,stops,scheduled} };
  });
  const lineIds = [...new Set(resources.map((r) => r.line_id).filter((x): x is string => !!x))];
  const lines = lineIds.map((id) => {
    const l = lineById.get(id)!;
    const ids = new Set(resources.filter((r) => r.line_id === id).map((r) => r.id));
    return metrics(grains.filter((g) => ids.has(g.resourceId)), { id, code: l?.code, name: l?.name ?? id, level: 'line', sectorId: l?.sector_id, sectorName: sectorById.get(l?.sector_id)?.name, lineId: id, lineName: l?.name });
  });
  const sectorIds = [...new Set(resources.map((r) => r.sector_id))];
  const sectors = sectorIds.map((id) => {
    const ids = new Set(resources.filter((r) => r.sector_id === id).map((r) => r.id));
    const s = sectorById.get(id);
    return metrics(grains.filter((g) => ids.has(g.resourceId)), { id, code: s?.code, name: s?.name ?? id, level: 'sector', sectorId: id, sectorName: s?.name });
  });
  const factory = metrics(grains, { id: 'factory', name: 'Fábrica ForteFlex', level: 'factory' });

  // ---- Séries ----
  const series = (keyOf: (date: string) => string) => {
    const m = new Map<string, Grain[]>();
    for (const g of grains) {
      const k = keyOf(g.date);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(g);
    }
    return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([period, gs]) => {
      const c = consolidateIrog(gs.map((g) => g.result));
      const kg = gs.reduce((s, g) => s + g.producedKg, 0);
      const loss = gs.reduce((s, g) => s + g.lossKg, 0);
      const basis = gs.reduce((a, g) => { const b = g.result.totals.basisKg; if (b) { a.op += b.op; a.all += b.op + b.official + b.provisional; } return a; }, { op: 0, all: 0 });
      return {
        period, irog: pct(c.irog), availability: pct(c.availability), performance: pct(c.performance),
        quality: kg > 0 ? Number((((kg - loss) / kg) * 100).toFixed(2)) : null, realized: Math.round(kg),
        lossKg: Math.round(loss * 10) / 10,
        /** % do kg com desempenho medido pela meta da OP (o resto: padrão provisório/oficial). */
        opBasisPct: basis.all > 0 ? Number(((basis.op / basis.all) * 100).toFixed(1)) : null,
        pendingDays: c.pendingGrains,
      };
    });
  };

  const shiftName = new Map(data.shifts.map((s) => [s.id, s.name]));
  const byShiftMap = new Map<string, number>();
  for (const e of events) {
    // API do Iniflex não manda turno: deriva do horário de início (mesma regra do banco)
    const sid = shiftOfEvent(e, data.shifts);
    const n = sid ? shiftName.get(sid) ?? sid : 'Turno não informado';
    byShiftMap.set(n, (byShiftMap.get(n) ?? 0) + Number(e.net_weight_kg ?? 0));
  }

  const dtReason = new Map<string, { reason: string; category: string; minutes: number; occurrences: number }>();
  for (const d of downtime) {
    const r = d.reason_id ? reasonById.get(d.reason_id) : undefined;
    const name = r?.name ?? d.reason ?? 'Sem motivo';
    const cur = dtReason.get(name) ?? { reason: name, category: r ? (r.is_planned ? 'Programada' : r.category ?? 'Não programada') : 'Sem classificação', minutes: 0, occurrences: 0 };
    cur.minutes += Number(d.duration_minutes);
    cur.occurrences += 1;
    dtReason.set(name, cur);
  }
  const lossReasonName = new Map(data.lossReasons.map((r) => [r.id, r]));
  const lsReason = new Map<string, { reason: string; category: string; quantity: number }>();
  for (const l of losses) {
    const r = l.reason_id ? lossReasonName.get(l.reason_id) : undefined;
    const name = r?.name ?? l.reason_text ?? (l.source === 'iniflex_report' ? 'Perda apontada no Iniflex (RPCP019)' : l.source === 'iniflex_api' ? 'Perda apontada no Iniflex' : 'Sem motivo');
    const cur = lsReason.get(name) ?? { reason: name, category: r?.category ?? 'Sem classificação', quantity: 0 };
    cur.quantity += Number(l.weight_kg ?? l.quantity ?? 0);
    lsReason.set(name, cur);
  }

  const resName = new Map(data.resources.map((r) => [r.id, r.name]));
  const operatorRanking = buildOperatorRanking(events, losses, data);
  const timeline = [
    ...events.map((e) => ({ id: e.id, timestamp: e.started_at ?? `${e.production_date}T00:00:00-03:00`, machineId: e.resource_id, machineName: resName.get(e.resource_id) ?? e.resource_id, eventType: 'start' as const, title: 'Apontamento de produção', detail: `${Number(e.quantity).toLocaleString('pt-BR')} ${e.unit} · ${Number(e.net_weight_kg ?? 0).toLocaleString('pt-BR')} kg` })),
    ...downtime.map((d) => ({ id: d.id, timestamp: d.started_at ?? `${d.production_date}T00:00:00-03:00`, machineId: d.resource_id, machineName: resName.get(d.resource_id ?? '') ?? '—', eventType: 'downtime' as const, title: d.status === 'open' ? 'Parada em aberto' : 'Parada', detail: `${d.reason} · ${d.duration_minutes} min` })),
    ...losses.map((l) => ({ id: l.id, timestamp: `${l.production_date}T23:59:00-03:00`, machineId: l.resource_id, machineName: resName.get(l.resource_id) ?? l.resource_id, eventType: 'loss' as const, title: 'Perda', detail: `${Number(l.weight_kg ?? l.quantity ?? 0).toLocaleString('pt-BR')} kg` })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 30);

  return {
    factory,
    finishedGoods: buildFinishedGoods(data, events),
    machineCounts: {
      total: machines.length,
      operating: machines.filter((m) => m.machineStatus === 'operating').length,
      stopped: machines.filter((m) => m.machineStatus === 'stopped').length,
      maintenance: machines.filter((m) => m.machineStatus === 'maintenance').length,
      idle: machines.filter((m) => m.machineStatus === 'idle').length,
      belowTarget: machines.filter((m) => m.targetIrogPercent !== null && m.irogPercent !== null && m.irogPercent < m.targetIrogPercent).length,
    },
    sectors,
    lines,
    machines,
    charts: {
      dailyIrog: series((d) => d).map((x) => ({ date: x.period, irog: x.irog, availability: x.availability, performance: x.performance, quality: x.quality, planned: 0, realized: x.realized })),
      weeklyIrog: series(isoWeek).map(({ realized: _r, ...x }) => x),
      monthlyIrog: series((d) => d.slice(0, 7)),
      downtimeByReason: [...dtReason.values()].sort((a, b) => b.minutes - a.minutes),
      lossByReason: [...lsReason.values()].sort((a, b) => b.quantity - a.quantity),
      byShift: [...byShiftMap].map(([name, kg]) => ({ name, irog: null, availability: null, performance: null, quality: null, realized: Math.round(kg), planned: 0 })),
    },
    timelineEvents: timeline,
    operatorRanking,
    demoRecordsCount: data.events.filter((e) => e.source === 'demo').length,
    provisionalStandards: data.standards.filter((s) => resourceIds.has(s.resource_id) && /^PROVIS/i.test(s.source ?? '')).length,
  };
}

/** Ranking por operador com o Índice de Eficiência do Operador (cálculo em ./operators.ts). */
export function buildOperatorRanking(
  events: IrogSourceData['events'],
  losses: IrogSourceData['losses'],
  data: Pick<IrogSourceData, 'standards' | 'shifts' | 'products' | 'resources' | 'lossReasons'> & Partial<Pick<IrogSourceData, 'operatorShifts'>>,
): OperatorRankingRow[] {
  // mesmo escopo da tela de Operadores: IEO só da extrusora por enquanto (ver ieoScope)
  const scoped = ieoScope(events, losses, data.operatorShifts);
  return analyzeOperators(scoped.events, scoped.losses, data).ranking;
}
