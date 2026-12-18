import { applyEvidence101 } from './evidence101';
/**
 * Funções de API do IROG, paradas, perdas, alertas e auditoria — direto no Supabase (RLS).
 * Substituem as rotas Express da versão importada (/api/irog, /api/downtimes, /api/losses,
 * /api/alerts, /api/admin/audit-logs), que não existem na Vercel.
 */
import { supabase } from '../supabase';
import { activeSource, SOURCED_TABLES } from '../sources';
import { buildIrogOverview, type IrogSourceData } from './overview';
import { MAX_EVENT_MINUTES, unionMinutes } from './engine';
import { analyzeOperators, ieoScope, type OperatorEfficiencyResult } from './operators';
import { analyzeEquipment, type EquipmentEfficiency } from './equipment';
import { buildResourcePanel, type PanelOrderDetail, type ResourcePanel } from './resourcePanel';
import { APONTAMENTO_COMMANDS } from './dataStatus';
import type { SourceCounts, SyncRunRow } from './dataStatus';
import type {
  AuditLogEntry,
  CycleTimeStandard,
  DashboardFilters,
  DowntimeEvent,
  DowntimeReason,
  IrogActiveAlert,
  IrogAlertRule,
  IrogFactoryOverview,
  IrogGoal,
  LossReason,
  LossRecord,
  Machine,
  MachineStatus,
  ParameterHistoryEntry,
  ProductionCalendarEntry,
  ProductionOrder,
  ProductionStage,
} from '../../types';

function db() {
  if (!supabase) throw new Error('Supabase não configurado: as telas IROG dependem do banco Supabase.');
  return supabase;
}

/** Lê todas as linhas (o Supabase devolve no máximo 1000 por consulta). */
async function fetchAll<T = any>(table: string, select = '*', apply?: (q: any) => any, scope:'api'|'manual'|'history'='api'): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db().from(table).select(select).range(from, from + 999);
    if (SOURCED_TABLES.has(table)) q = scope==='manual'?q.eq('source','manual'):scope==='history'?q.in('source',['iniflex_api','iniflex_report']):activeSource(q);
    if (apply) q = apply(q);
    if (SOURCED_TABLES.has(table)) q = q.order('id');
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

const todayBrt = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const LOSS_CATEGORIES = ['Refugo', 'Retrabalho', 'Matéria-prima', 'Setup', 'Operacional', 'Qualidade', 'Outros'] as const;

// ---------------------------------------------------------------------------
// Catálogo IROG (complementa api.getCatalog)
// ---------------------------------------------------------------------------
export async function loadIrogCatalog(names: { sectors: Map<string, string>; lines: Map<string, string>; products: Map<string, { name: string; sku: string }> }) {
  const [resources, steps, standards, orders, calendars, dReasons, lReasons, goals, openStops] = await Promise.all([
    fetchAll('resources', '*', (q) => q.order('code')),
    fetchAll('process_steps', '*', (q) => q.order('code')),
    fetchAll('resource_standards'),
    fetchAll('production_orders', '*', (q) => q.order('order_number')),
    fetchAll('work_calendars'),
    fetchAll('downtime_reasons', '*', (q) => q.order('name')),
    fetchAll('loss_reasons', '*', (q) => q.order('name')),
    fetchAll('production_goals', '*', (q) => q.eq('metric', 'irog')),
    fetchAll('downtime_records', 'resource_id', (q) => q.eq('status', 'open')),
  ]);
  const stopped = new Set(openStops.map((d: any) => d.resource_id));
  const resName = new Map(resources.map((r: any) => [r.id, r]));
  const stepName = new Map(steps.map((s: any) => [s.id, s.name]));
  const today = todayBrt();
  const weekdays = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

  const machines: Machine[] = resources.map((r: any) => ({
    id: r.id, sector_id: r.sector_id, sector_name: names.sectors.get(r.sector_id), line_id: r.line_id,
    line_name: r.line_id ? names.lines.get(r.line_id) ?? null : null, code: r.code, name: r.name,
    resource_type: r.resource_type, theoretical_capacity_per_hour: null, capacity_unit: '',
    status: (stopped.has(r.id) ? 'stopped' : r.status ?? 'operating') as MachineStatus, active: r.active, created_at: r.created_at,
  }));
  const stages: ProductionStage[] = steps.map((s: any) => ({
    id: s.id, sector_id: s.sector_id ?? null, sector_name: s.sector_id ? names.sectors.get(s.sector_id) ?? null : null, code: s.code, name: s.name, description: s.description ?? null, active: s.active, created_at: s.created_at,
  }));
  const cycleStandards: CycleTimeStandard[] = standards.map((s: any) => {
    const perHour = s.standard_type === 'rate_per_hour' ? Number(s.value) : 3600 / Number(s.value);
    const r: any = resName.get(s.resource_id);
    const p = s.product_id ? names.products.get(s.product_id) : undefined;
    return {
      id: s.id, source: s.source ?? null, product_id: s.product_id ?? '', product_name: p?.name ?? 'Todos os produtos', product_sku: p?.sku,
      stage_id: s.step_id, stage_name: s.step_id ? stepName.get(s.step_id) ?? null : null, machine_id: s.resource_id,
      machine_code: r?.code, machine_name: r?.name, cycle_time_minutes: 60 / perHour, theoretical_capacity_per_hour: perHour,
      effective_from: s.valid_from, effective_to: s.valid_to, is_current: s.valid_from <= today && (!s.valid_to || s.valid_to >= today), created_at: s.created_at,
    };
  });
  const orderRows: ProductionOrder[] = orders.map((o: any) => ({
    id: o.id, order_number: o.order_number, product_id: o.product_id ?? '', product_name: o.product_id ? names.products.get(o.product_id)?.name : undefined,
    sector_id: o.sector_id ?? '', sector_name: o.sector_id ? names.sectors.get(o.sector_id) : undefined, line_id: o.line_id ?? null, line_name: o.line_id ? names.lines.get(o.line_id) ?? null : null, machine_id: o.resource_id ?? null, machine_name: o.resource_id ? (resName.get(o.resource_id) as any)?.name ?? null : null, planned_quantity: Number(o.planned_quantity ?? 0),
    status: (['open', 'in_progress', 'completed', 'cancelled'].includes(o.status) ? o.status : 'open'), due_date: o.planned_end, created_at: o.created_at,
  }));
  const calendarRows: ProductionCalendarEntry[] = calendars.map((c: any) => {
    const r: any = resName.get(c.resource_id);
    return {
      id: c.id, calendar_date: c.valid_from, sector_id: r?.sector_id ?? null, line_id: r?.line_id ?? null, machine_id: c.resource_id,
      machine_name: r?.name ?? null, shift_id: c.shift_id, day_type: 'workday', available_minutes: c.planned_minutes,
      description: `Toda ${weekdays[c.weekday]}${c.valid_to ? ` até ${c.valid_to}` : ''}`, created_at: c.created_at,
    };
  });
  const downtimeReasons: DowntimeReason[] = dReasons.map((r: any) => ({
    id: r.id, code: r.code, name: r.name, category: r.category ?? (r.is_planned ? 'Programada' : 'Não programada'),
    is_planned: r.is_planned, counts_for_availability: !r.is_planned, active: r.active, created_at: r.created_at,
  }));
  const lossReasons: LossReason[] = lReasons.map((r: any) => ({
    id: r.id, code: r.code, name: r.name, category: (LOSS_CATEGORIES as readonly string[]).includes(r.category) ? r.category : 'Outros', active: r.active, created_at: r.created_at,
  }));
  const irogGoals: IrogGoal[] = goals.map((g: any) => ({
    id: g.id, scope_level: g.resource_id ? 'machine' : g.line_id ? 'line' : g.sector_id ? 'sector' : 'factory',
    sector_id: g.sector_id, sector_name: g.sector_id ? names.sectors.get(g.sector_id) ?? null : null, line_id: g.line_id, line_name: g.line_id ? names.lines.get(g.line_id) ?? null : null, machine_id: g.resource_id, machine_name: g.resource_id ? (resName.get(g.resource_id) as any)?.name ?? null : null, target_irog_percent: Number(g.target_percent ?? 0),
    target_availability_percent: Number(g.target_availability_percent ?? 0), target_performance_percent: Number(g.target_performance_percent ?? 0), target_quality_percent: Number(g.target_quality_percent ?? 0), max_loss_percent: Number(g.max_loss_percent ?? 0),
    effective_from: g.valid_from ?? '', active: g.active, created_at: g.created_at,
  }));
  return { machines, stages, cycleStandards, orders: orderRows, calendars: calendarRows, downtimeReasons, lossReasons, irogGoals };
}

// ---------------------------------------------------------------------------
// IROG
// ---------------------------------------------------------------------------
/** Carrega do Supabase tudo o que o cálculo do IROG usa, no período do filtro. */
async function loadIrogSourceData(filters: Partial<DashboardFilters> = {}, pilotId?: string): Promise<IrogSourceData> {
  const dateFilter = (q: any) => {
    if (pilotId) q = q.eq('resource_id', pilotId);
    if (filters.startDate) q = q.gte('production_date', filters.startDate);
    if (filters.endDate) q = q.lte('production_date', filters.endDate);
    return q;
  };
  const [orders, orderOperations, operatorShifts] = await Promise.all([
    fetchAll('production_orders', 'id,order_number,customer_name', q => q.eq('source','iniflex_api').order('id')),
    fetchAll('production_order_operations', 'order_number,resource_id,resource_code,step_code,step_seq,planned_weight_kg,planned_minutes,planned_quantity,status,source,scheduled_start,scheduled_end,setup_minutes', q => q.eq('source','iniflex_api').order('id')),
    fetchAll('operator_shift_schedules', 'resource_id,code,start_time,end_time,break_minutes,valid_from,valid_to'),
  ]);
  const [sectors, lines, shifts, products, resources, events, losses, downtime, calendars, exceptions, standards, downtimeReasons, lossReasons, goals] =
    await Promise.all([
      fetchAll('sectors', 'id,code,name'),
      fetchAll('production_lines', 'id,code,name,sector_id'),
      fetchAll('shifts', 'id,code,name,start_time,end_time,break_minutes'),
      fetchAll('products', 'id,name'),
      fetchAll('resources', 'id,code,name,sector_id,line_id,active,schedule_mode'),
      // começa 1 dia antes: o 3º turno do dia anterior que passa da meia-noite ocupa o 1º dia do período
      fetchAll('production_events', 'id,resource_id,step_id,product_id,shift_id,operator_id,order_id,production_date,started_at,ended_at,worked_minutes,quantity,unit,net_weight_kg,source,operator_name', (q: any) => {
        if (pilotId) q = q.eq('resource_id', pilotId);
        if (filters.startDate) q = q.gte('production_date', new Date(Date.parse(`${filters.startDate}T12:00:00Z`) - 86400000).toISOString().slice(0, 10));
        if (filters.endDate) q = q.lte('production_date', filters.endDate);
        return q;
      },pilotId?'history':'api'),
      fetchAll('loss_events', 'id,resource_id,order_id,production_date,quantity,unit,weight_kg,reason_id,reason_text,source,created_at,operator_name,machine_operator_name', dateFilter,pilotId?'history':'api'),
      // paradas: começa 15 dias antes, porque uma parada longa iniciada antes do período também ocupa dias dele
      fetchAll('downtime_records', 'id,resource_id,production_date,duration_minutes,reason,reason_id,status,started_at,ended_at,created_at,source', (q: any) => {
        if (pilotId) q = q.eq('resource_id', pilotId);
        if (filters.startDate) q = q.gte('production_date', new Date(Date.parse(`${filters.startDate}T12:00:00Z`) - 15 * 86400000).toISOString().slice(0, 10));
        if (filters.endDate) q = q.lte('production_date', filters.endDate);
        return q;
      }),
      fetchAll('work_calendars', 'resource_id,weekday,shift_id,planned_minutes,valid_from,valid_to'),
      fetchAll('calendar_exceptions', 'resource_id,exception_date,shift_id,kind,minutes'),
      fetchAll('resource_standards', 'resource_id,product_id,step_id,standard_type,value,unit,valid_from,valid_to,source'),
      fetchAll('downtime_reasons', 'id,name,category,is_planned'),
      fetchAll('loss_reasons', '*'), // inclui counts_for_operator quando a fase 4a estiver aplicada
      fetchAll('production_goals', 'metric,target_percent,sector_id,line_id,resource_id,active'),
    ]);
  const source: IrogSourceData = { sectors, lines, shifts, products, resources, events, losses, downtime, calendars, exceptions, standards, downtimeReasons, lossReasons, goals, orders, orderOperations, operatorShifts };
  const machine = resources.find(r => r.active && r.code.trim() === '101');
  if (machine && (!pilotId || pilotId === machine.id)) {
    const dates = [...events, ...losses].filter(x => x.resource_id === machine.id && x.source === 'iniflex_api')
      .map(x => x.production_date).sort();
    if (dates.length) {
      // Keep machine totals available on RPC failure, but never approve an unverified IEO.
      try {
        const { data, error } = await db().rpc('evidence_101',{p_start: dates[0], p_end: dates.at(-1)});
        applyEvidence101(source,machine.id,error ? null : data);
      } catch {
        applyEvidence101(source,machine.id,null);
      }
    }
  }
  return source;
}

export async function getIrogOverview(filters: Partial<DashboardFilters> = {}): Promise<IrogFactoryOverview> {
  return buildIrogOverview(await loadIrogSourceData(filters), filters);
}

/**
 * Situação dos dados (ver ./dataStatus.ts): execuções do agente Iniflex nos últimos 7 dias
 * (sync_runs, leitura liberada a quem tem acesso industrial) e origem dos apontamentos no período.
 * Só leitura; não usa integration_agents (tabela de administrador, guarda o hash do segredo).
 */
export async function getDataStatus(period: { startDate?: string; endDate?: string } = {}): Promise<{ runs: SyncRunRow[]; sources: SourceCounts | null }> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data, error } = await db()
    .from('sync_runs')
    .select('command,status,started_at,finished_at,fetched_count,inserted_count,updated_count,removed_count,error_detail')
    .gte('started_at', since)
    .order('started_at', { ascending: false })
    .limit(2000);
  if (error) throw new Error(`sync_runs: ${error.message}`);
  let sources: SourceCounts | null = null;
  if (period.startDate && period.endDate) {
    const count = async (apply: (q: any) => any) => {
      const q = apply(db().from('production_events').select('id', { count: 'exact', head: true })
        .gte('production_date', period.startDate).lte('production_date', period.endDate));
      const { count: n, error: e } = await q;
      if (e) throw new Error(`production_events: ${e.message}`);
      return n ?? 0;
    };
    const [iniflexApi, iniflexReport, other] = await Promise.all([
      count((q) => q.eq('source', 'iniflex_api')),
      count((q) => q.eq('source', 'iniflex_report')),
      count((q) => q.eq('source','manual')),
    ]);
    sources = { iniflexApi, iniflexReport, other };
  }
  return { runs: (data ?? []) as SyncRunRow[], sources };
}

// ---------------------------------------------------------------------------
// Análises (somente leitura): Produção por OP, Perdas e Paradas
// ---------------------------------------------------------------------------
type Period = { startDate: string; endDate: string };

async function fetchIn<T>(table: string, select: string, column: string, values: string[], apply?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  const uniq = [...new Set(values.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 150) {
    const chunk = uniq.slice(i, i + 150);
    out.push(...(await fetchAll<T>(table, select, (q) => (apply ? apply(q.in(column, chunk)) : q.in(column, chunk)))));
  }
  return out;
}

/**
 * OPs com apontamento (produção ou perda) no período ou com prazo no período, já com o roteiro,
 * todos os apontamentos e perdas de cada uma (o andamento é acumulado desde o início da OP).
 */
export async function getOrdersAnalyticsData(params: Period & { resourceIds?: string[] | null; orderId?: string; productId?: string }) {
  const inRes = (q: any) => (params.resourceIds ? q.in('resource_id', params.resourceIds) : q);
  let ids: string[];
  if (params.orderId) ids = [params.orderId];
  else {
    const [ev, ls, due] = await Promise.all([
      fetchAll<{ order_id: string | null }>('production_events', 'order_id', (q) => inRes(q.gte('production_date', params.startDate).lte('production_date', params.endDate).not('order_id', 'is', null))),
      fetchAll<{ order_id: string | null }>('loss_events', 'order_id', (q) => inRes(q.gte('production_date', params.startDate).lte('production_date', params.endDate).not('order_id', 'is', null))),
      fetchAll<{ id: string }>('production_orders', 'id', (q) => q.gte('due_date', params.startDate).lte('due_date', params.endDate)),
    ]);
    ids = [...new Set([...ev, ...ls].map((r) => r.order_id as string).concat(due.map((r) => r.id)))];
  }
  if (ids.length === 0) return { orders: [], operations: [], events: [], losses: [] };
  let orders = await fetchIn<any>('production_orders', 'id,order_number,product_id,iniflex_status,planned_weight_kg,due_date', 'id', ids);
  if (params.productId) orders = orders.filter((o) => o.product_id === params.productId);
  const numbers = orders.map((o) => o.order_number);
  const orderIds = orders.map((o) => o.id);
  const [operations, events, losses] = await Promise.all([
    fetchIn<any>('production_order_operations', 'order_number,step_seq,step_code,resource_id,resource_code,planned_weight_kg,planned_minutes,status,status_label,actual_end', 'order_number', numbers),
    fetchIn<any>('production_events', 'order_id,resource_id,production_date,net_weight_kg,worked_minutes', 'order_id', orderIds),
    fetchIn<any>('loss_events', 'order_id,resource_id,production_date,weight_kg', 'order_id', orderIds),
  ]);
  return { orders, operations, events, losses };
}

export interface LossAnalyticsRow {
  resource_id: string | null;
  order_id: string | null;
  product_id: string | null;
  reason_id: string | null;
  reason_text: string | null;
  production_date: string;
  quantity: number | null;
  unit: string | null;
  weight_kg: number | null;
  machine_operator_name: string | null;
  source: string | null;
}

export async function getLossAnalyticsData(params: Period & { resourceIds?: string[] | null; orderId?: string; productId?: string; operatorName?: string }) {
  const [rows, reasons] = await Promise.all([
    fetchAll<LossAnalyticsRow>('loss_events', 'resource_id,order_id,product_id,reason_id,reason_text,production_date,quantity,unit,weight_kg,machine_operator_name,source', (q) => {
      q = q.gte('production_date', params.startDate).lte('production_date', params.endDate);
      if (params.resourceIds) q = q.in('resource_id', params.resourceIds);
      if (params.orderId) q = q.eq('order_id', params.orderId);
      if (params.productId) q = q.eq('product_id', params.productId);
      if (params.operatorName) q = q.eq('machine_operator_name', params.operatorName);
      return q;
    }),
    fetchAll<{ id: string; name: string; category: string | null }>('loss_reasons', 'id,name,category'),
  ]);
  return { rows, reasons };
}

export interface DowntimeAnalyticsRow {
  resource_id: string | null;
  reason_id: string | null;
  reason: string | null;
  duration_minutes: number | null;
  production_date: string | null;
  started_at: string | null;
  source: string | null;
  status: string | null;
}

export async function getDowntimeAnalyticsData(params: Period & { resourceIds?: string[] | null }) {
  const [rows, reasons, syncs] = await Promise.all([
    fetchAll<DowntimeAnalyticsRow>('downtime_records', 'resource_id,reason_id,reason,duration_minutes,production_date,started_at,source,status', (q) => {
      q = q.gte('production_date', params.startDate).lte('production_date', params.endDate);
      if (params.resourceIds) q = q.in('resource_id', params.resourceIds);
      return q;
    }),
    fetchAll<{ id: string; name: string; category: string | null; is_planned: boolean | null }>('downtime_reasons', 'id,name,category,is_planned'),
    // Quantas paradas o Iniflex enviou no período (diagnóstico de cobertura do apontamento)
    fetchAll<{ fetched_count: number | null }>('sync_runs', 'fetched_count', (q) =>
      q.eq('command', 'EXP_AP_PARADA_V1').gte('started_at', `${params.startDate}T00:00:00-03:00`).lte('started_at', `${params.endDate}T23:59:59-03:00`),
    ),
  ]);
  return {
    rows,
    reasons,
    sync: { runs: syncs.length, received: syncs.reduce((s, r) => s + Number(r.fetched_count ?? 0), 0) },
  };
}

/** Etapas de OP para a Diretoria (aderência ao programado e carga em fila). */
export async function getBoardOperations(): Promise<import('../analytics/board').BoardOperation[]> {
  return fetchAll('production_order_operations', 'order_number,resource_id,resource_code,planned_weight_kg,planned_minutes,status,scheduled_end,actual_end',q=>q.eq('source','iniflex_api').order('id'));
}

/** Máquinas com turnos do operador cadastrados (onde existe IEO / eficiência por OP) — hoje a 101. */
export async function getMachinesWithOperatorShifts(): Promise<string[]> {
  const { data, error } = await db().from('operator_shift_schedules').select('resource_id');
  if (error) return [];
  return [...new Set((data ?? []).map((r: any) => r.resource_id as string).filter(Boolean))];
}

/** Nomes dos operadores que apontaram no período (o Iniflex identifica o operador pelo nome). */
export async function getOperatorNames(period: { startDate?: string; endDate?: string } = {}): Promise<string[]> {
  const rows = await fetchAll<{ operator_name: string | null }>('production_events', 'operator_name', (q) => {
    q = q.not('operator_name', 'is', null);
    if (period.startDate) q = q.gte('production_date', period.startDate);
    if (period.endDate) q = q.lte('production_date', period.endDate);
    return q;
  });
  return [...new Set(rows.map((r) => r.operator_name?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Índice de Eficiência do Operador: ranking da equipe + ficha de cada operador (ver ./operators.ts). */
export async function getOperatorEfficiency(filters: Partial<DashboardFilters> = {}): Promise<OperatorEfficiencyResult> {
  const data = await loadIrogSourceData(filters);
  const start = filters.startDate || '0000-01-01';
  const end = filters.endDate || '9999-12-31';
  const resources = new Set(
    data.resources
      .filter((r) => r.active && (!filters.sectorId || r.sector_id === filters.sectorId) && (!filters.lineId || r.line_id === filters.lineId) && (!filters.machineId || r.id === filters.machineId))
      .map((r) => r.id),
  );
  const keep = (src: string | null | undefined) => src !== 'demo';
  const events = data.events.filter((e) => resources.has(e.resource_id) && e.production_date >= start && e.production_date <= end && keep(e.source));
  const losses = data.losses.filter((l) => resources.has(l.resource_id) && l.production_date >= start && l.production_date <= end && keep(l.source));
  // IEO só da extrusora por enquanto (máquinas com turnos do operador) — ver ieoScope
  const scoped = ieoScope(events, losses, data.operatorShifts);
  return { ...analyzeOperators(scoped.events, scoped.losses, data), scopeResourceIds: scoped.resourceIds };
}

/**
 * Eficiência da Produção por equipamento (máquinas com turnos do operador cadastrados — extrusora 101).
 * `machines` lista as máquinas disponíveis; vazio = turnos do operador ainda não cadastrados.
 */
export async function getEquipmentEfficiency(params: { resourceId?: string; startDate: string; endDate: string }): Promise<{
  machines: Array<{ id: string; name: string }>;
  result: EquipmentEfficiency | null;
}> {
  // turnos e apontamentos que cruzam a meia-noite: carrega 1 dia de margem e filtra no cálculo
  const pad = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const data = await loadIrogSourceData({ startDate: pad(params.startDate, -1), endDate: pad(params.endDate, 1) });
  const ids = [...new Set((data.operatorShifts ?? []).map((s) => s.resource_id))];
  const machines = data.resources.filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, name: r.name }));
  const resourceId = params.resourceId ? (ids.includes(params.resourceId) ? params.resourceId : undefined) : machines[0]?.id;
  return { machines, result: resourceId ? analyzeEquipment(data, resourceId, { startDate: params.startDate, endDate: params.endDate }) : null };
}

/**
 * Painel do Recurso: turno atual (ou o escolhido) da máquina, a OP em andamento e o IROG do dia.
 * Só máquinas com turnos cadastrados (operator_shift_schedules — hoje a extrusora 101).
 */
/** OPs de cada máquina para o painel/cartão: as apontadas no período carregado + a fila do Iniflex (F/P). */
async function loadPanelOrders(data: IrogSourceData, resourceIds: string[]): Promise<Map<string, PanelOrderDetail[]>> {
  const out = new Map<string, PanelOrderDetail[]>(resourceIds.map((r) => [r, []]));
  if (resourceIds.length === 0) return out;
  const numberById = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));
  const numbersInData = [...new Set(data.events.filter((e) => resourceIds.includes(e.resource_id) && e.order_id).map((e) => numberById.get(e.order_id as string)).filter((x): x is string => !!x))];
  const opRows = await fetchAll<any>(
    'production_order_operations',
    'order_number,step_code,resource_id,planned_quantity,planned_weight_kg,planned_minutes,scheduled_start,scheduled_end,actual_start,actual_end,status,status_label',
    (q: any) => q.in('resource_id', resourceIds).or(`status.in.(F,P)${numbersInData.length ? `,order_number.in.(${numbersInData.join(',')})` : ''}`),
  );
  const numbers = [...new Set(opRows.map((o) => o.order_number as string))];
  const orderRows = numbers.length ? await fetchAll<any>('production_orders', 'id,order_number,product_id,due_date,customer_code,customer_name', (q: any) => q.in('order_number', numbers)) : [];
  const steps = await fetchAll<any>('process_steps', 'code,name').catch(() => [] as any[]);
  const stepName = new Map(steps.map((x: any) => [String(x.code), String(x.name)]));
  const orderIds = orderRows.map((o) => o.id as string);
  const [opEvents, opLosses] = orderIds.length
    ? await Promise.all([
        fetchAll<any>('production_events', 'order_id,resource_id,quantity,unit,net_weight_kg,started_at,ended_at', (q: any) => q.in('resource_id', resourceIds).in('order_id', orderIds)),
        fetchAll<any>('loss_events', 'order_id,resource_id,weight_kg', (q: any) => q.in('resource_id', resourceIds).in('order_id', orderIds)),
      ])
    : [[], []];
  const productName = new Map(data.products.map((p) => [p.id, p.name]));
  for (const o of opRows) {
    const rid = o.resource_id as string;
    const rows = orderRows.filter((r) => r.order_number === o.order_number);
    const idSet = new Set(rows.map((r) => r.id));
    const evs = opEvents.filter((e) => e.resource_id === rid && idSet.has(e.order_id));
    const head = rows[0];
    const iv = evs
      .map((e) => [Date.parse(e.started_at), Date.parse(e.ended_at)] as [number, number])
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a && (b - a) / 60000 <= MAX_EVENT_MINUTES);
    const firstMs = iv.length ? Math.min(...iv.map((x) => x[0])) : null;
    const lastMs = iv.length ? Math.max(...iv.map((x) => x[1])) : null;
    out.get(rid)?.push({
      order_number: o.order_number, product_name: head?.product_id ? productName.get(head.product_id) ?? null : null, due_date: head?.due_date ?? null,
      planned_quantity: o.planned_quantity === null ? null : Number(o.planned_quantity), planned_weight_kg: o.planned_weight_kg === null ? null : Number(o.planned_weight_kg),
      planned_minutes: o.planned_minutes === null ? null : Number(o.planned_minutes),
      scheduled_start: o.scheduled_start, scheduled_end: o.scheduled_end, actual_start: o.actual_start, actual_end: o.actual_end,
      status: o.status, status_label: o.status_label,
      produced_quantity: evs.reduce((acc, e) => acc + Number(e.quantity ?? 0), 0),
      produced_kg: evs.reduce((acc, e) => acc + Number(e.net_weight_kg ?? 0), 0),
      loss_kg: opLosses.filter((l) => l.resource_id === rid && idSet.has(l.order_id)).reduce((acc, l) => acc + Number(l.weight_kg ?? 0), 0),
      unit: evs[0]?.unit ?? null,
      customer_code: rows.find((r) => r.customer_code)?.customer_code ?? null,
      customer_name: rows.find((r) => r.customer_name)?.customer_name ?? null,
      step_label: o.step_code ? `${o.step_code}-${stepName.get(String(o.step_code)) ?? ''}`.replace(/-$/, '') : null,
      first_record_at: firstMs === null ? null : new Date(firstMs).toISOString(),
      last_record_at: lastMs === null ? null : new Date(lastMs).toISOString(),
      recorded_minutes: firstMs === null || lastMs === null ? 0 : unionMinutes(iv, firstMs, lastMs),
    });
  }
  return out;
}

const panelPad = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const brtToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
/** Máquinas com turno: turno próprio (101) ou calendário aprovado do IROG. Na ordem do código. */
function panelMachines(data: IrogSourceData) {
  const ids = new Set([...(data.operatorShifts ?? []).map((s) => s.resource_id), ...data.calendars.map((c) => c.resource_id)]);
  return data.resources
    .filter((r) => ids.has(r.id) && (r as any).active !== false)
    .map((r) => ({ id: r.id, name: r.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
}

export async function getResourcePanel(params: { resourceId?: string; shiftKey?: string | null }): Promise<{
  machines: Array<{ id: string; name: string }>;
  panel: ResourcePanel | null;
  day: { availability: number | null; performance: number | null; quality: number | null; irog: number | null; target: number | null } | null;
}> {
  const keyDate = params.shiftKey?.split('|')[1];
  const date = keyDate && /^\d{4}-\d{2}-\d{2}$/.test(keyDate) ? keyDate : brtToday();
  const data = await loadIrogSourceData({ startDate: panelPad(date, -1), endDate: panelPad(date, 1) });
  const machines = panelMachines(data);
  const resourceId = params.resourceId && machines.some((m) => m.id === params.resourceId) ? params.resourceId : machines[0]?.id;
  if (!resourceId) return { machines, panel: null, day: null };

  const orders = (await loadPanelOrders(data, [resourceId])).get(resourceId) ?? [];
  const panel = buildResourcePanel(data, orders, resourceId, { shiftKey: params.shiftKey ?? null });
  let day = null;
  if (panel) {
    const o = buildIrogOverview(data, { startDate: panel.shift.date, endDate: panel.shift.date, machineId: resourceId, includeDemo: false });
    const m = o.machines.find((x) => x.id === resourceId);
    const f = (v: number | null | undefined) => (v === null || v === undefined ? null : v / 100);
    // dia ainda aberto (o último turno dele termina às 06:00 do dia seguinte): o IROG do dia só aparece fechado
    const dayClosed = Date.now() >= Date.parse(`${panelPad(panel.shift.date, 1)}T06:00:00-03:00`);
    if (m && dayClosed) day = { availability: f(m.availabilityPercent), performance: f(m.performancePercent), quality: f(m.qualityPercent), irog: f(m.irogPercent), target: f(m.targetIrogPercent) };
  }
  return { machines, panel, day };
}

/** Cartão de TODAS as máquinas com turno (TV): turno atual de cada uma, numa carga só. */
export async function getMachineCards(): Promise<{ panels: ResourcePanel[] }> {
  const today = brtToday();
  const data = await loadIrogSourceData({ startDate: panelPad(today, -1), endDate: panelPad(today, 1) });
  const machines = panelMachines(data);
  const orders = await loadPanelOrders(data, machines.map((m) => m.id));
  const panels = machines
    .map((m) => buildResourcePanel(data, orders.get(m.id) ?? [], m.id))
    .filter((p): p is ResourcePanel => p !== null);
  return { panels };
}

// ---------------------------------------------------------------------------
// Paradas
// ---------------------------------------------------------------------------
export async function getDowntimes(filters?: { contingency?:boolean; machineId?: string; status?: 'open' | 'closed' }): Promise<{ downtimes: DowntimeEvent[] }> {
  const rows = await fetchAll(
    'downtime_records',
    '*, resource:resources(code,name,sector_id,line_id), shift:shifts(name), reason_ref:downtime_reasons(name,category,is_planned), recorder:profiles!downtime_records_recorded_by_fkey(full_name)',
    (q) => {
      q = q.not('resource_id', 'is', null).order('created_at', { ascending: false });
      if (filters?.machineId) q = q.eq('resource_id', filters.machineId);
      if (filters?.status) q = q.eq('status', filters.status);
      return q;
    },filters?.contingency?'manual':'api',
  );
  const [sectors, lines] = await Promise.all([fetchAll('sectors', 'id,name'), fetchAll('production_lines', 'id,name')]);
  const sName = new Map(sectors.map((s: any) => [s.id, s.name]));
  const lName = new Map(lines.map((l: any) => [l.id, l.name]));
  return {
    downtimes: rows.map((d: any) => {
      const sector = d.sector_id ?? d.resource?.sector_id ?? null;
      const line = d.resource?.line_id ?? null;
      const planned = d.reason_ref?.is_planned ?? false;
      return {
        id: d.id, source: d.source ?? null, production_record_id: d.production_record_id, machine_id: d.resource_id, machine_code: d.resource?.code, machine_name: d.resource?.name,
        sector_id: sector, sector_name: sector ? sName.get(sector) : null, line_id: line, line_name: line ? lName.get(line) : null,
        shift_id: d.shift_id, shift_name: d.shift?.name ?? 'Turno não informado', reason_id: d.reason_id, reason: d.reason_ref?.name ?? d.reason,
        category: d.reason_ref?.category ?? (d.reason_id ? null : 'Sem classificação'), is_planned: planned, counts_for_availability: !planned,
        duration_minutes: d.duration_minutes, production_date: d.production_date, start_at: d.started_at, end_at: d.ended_at, status: d.status, description: d.description,
        recorded_by: d.recorded_by, recorded_by_name: d.recorder?.full_name ?? iniflexOrigin(d.source, 'RPCP019') ?? null, created_at: d.created_at,
      } satisfies DowntimeEvent;
    }),
  };
}

export async function createDowntime(payload: {
  machine_id: string; shift_id: string; reason_id?: string | null; reason?: string; category?: string;
  start_at?: string; end_at?: string; duration_minutes?: number; description?: string; mode?: 'open' | 'closed';
}): Promise<{ id: string; status: 'open' | 'closed' }> {
  const { data: res } = await db().from('resources').select('sector_id').eq('id', payload.machine_id).single();
  let reasonName = payload.reason ?? '';
  if (payload.reason_id) {
    const { data: r } = await db().from('downtime_reasons').select('name').eq('id', payload.reason_id).single();
    reasonName = r?.name ?? reasonName;
  }
  const mode = payload.mode ?? 'closed';
  const startedAt = payload.start_at ?? new Date().toISOString();
  const duration = mode === 'open' ? 0 : Number(payload.duration_minutes ?? 0);
  if (mode === 'closed' && !(duration > 0)) throw new Error('Informe a duração da parada em minutos.');
  const { data, error } = await db()
    .from('downtime_records')
    .insert({
      resource_id: payload.machine_id, sector_id: res?.sector_id ?? null, shift_id: payload.shift_id || null, reason_id: payload.reason_id || null,
      reason: reasonName || 'Parada sem motivo informado', description: payload.description || null, duration_minutes: duration,
      production_date: todayBrt(), started_at: startedAt, ended_at: mode === 'closed' ? payload.end_at ?? new Date(Date.parse(startedAt) + duration * 60000).toISOString() : null,
      status: mode, source: 'manual',
    })
    .select('id,status')
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string; status: 'open' | 'closed' };
}

export async function closeDowntime(id: string, payload?: { end_at?: string; duration_minutes?: number; description?: string }) {
  const { data: cur, error: e1 } = await db().from('downtime_records').select('started_at,description').eq('source','manual').eq('id', id).single();
  if (e1 || !cur) throw new Error(e1?.message ?? 'Parada não encontrada.');
  const end = payload?.end_at ?? new Date().toISOString();
  const minutes = payload?.duration_minutes ?? Math.max(1, Math.round((Date.parse(end) - Date.parse(cur.started_at)) / 60000));
  const { error } = await db()
    .from('downtime_records')
    .update({ status: 'closed', ended_at: end, duration_minutes: minutes, description: payload?.description ?? cur.description })
    .eq('id', id).eq('source','manual').eq('status','open').select('id').single();
  if (error) throw new Error(error.message);
  return { closed: true, duration_minutes: minutes };
}

/** Rótulo de origem para registros sem usuário: planilha (relatório) ou API do Iniflex. */
function iniflexOrigin(source: string | null | undefined, report: string): string | undefined {
  if (source === 'iniflex_report') return `Iniflex (${report})`;
  if (source === 'iniflex_api') return 'Iniflex (integração automática)';
  return undefined;
}

// ---------------------------------------------------------------------------
// Perdas
// ---------------------------------------------------------------------------
export async function getLosses(filters?: { contingency?:boolean; includeDemo?: boolean }): Promise<{ losses: LossRecord[] }> {
  const rows = await fetchAll(
    'loss_events',
    '*, resource:resources(code,name,sector_id,line_id), shift:shifts(name), product:products(name,sku), reason:loss_reasons(name,category), order:production_orders(order_number), recorder:profiles!loss_events_recorded_by_fkey(full_name)',
    (q) => {
      q = q.order('production_date', { ascending: false });
      if (filters?.includeDemo === false) q = q.neq('source', 'demo');
      return q;
    },filters?.contingency?'manual':'api',
  );
  const [sectors, lines] = await Promise.all([fetchAll('sectors', 'id,name'), fetchAll('production_lines', 'id,name')]);
  const sName = new Map(sectors.map((s: any) => [s.id, s.name]));
  const lName = new Map(lines.map((l: any) => [l.id, l.name]));
  return {
    losses: rows.map((l: any) => ({
      id: l.id, production_record_id: null, loss_date: l.production_date, shift_id: l.shift_id ?? '', shift_name: l.shift?.name ?? 'Turno não informado',
      sector_id: l.resource?.sector_id ?? '', sector_name: sName.get(l.resource?.sector_id), line_id: l.resource?.line_id ?? null,
      line_name: l.resource?.line_id ? lName.get(l.resource.line_id) : null, machine_id: l.resource_id, machine_name: l.resource?.name,
      product_id: l.product_id ?? '', product_name: l.product?.name ?? (l.source === 'iniflex_report' ? 'Vários (perda diária do recurso)' : undefined),
      product_sku: l.product?.sku, production_order_id: l.order_id, order_number: l.order?.order_number ?? null, reason_id: l.reason_id,
      category: l.reason?.category ?? 'Sem classificação', reason_name: l.reason?.name ?? l.reason_text ?? (l.source === 'iniflex_report' ? 'Perda apontada no Iniflex (RPCP019)' : l.source === 'iniflex_api' ? 'Perda apontada no Iniflex' : 'Sem motivo'),
      quantity: Number(l.weight_kg ?? l.quantity ?? 0), unit_of_measure: l.weight_kg !== null ? 'kg' : l.unit ?? '', notes: l.notes,
      is_demo: l.source === 'demo', recorded_by: l.recorded_by ?? '',
      // Iniflex: responsável = operador que estava na máquina no horário da perda; quem lançou vem à parte
      recorded_by_name: l.recorder?.full_name ?? l.machine_operator_name ?? iniflexOrigin(l.source, 'RPCP019'),
      logged_by_name: l.source === 'iniflex_api' ? l.operator_name ?? null : null,
      responsible_unidentified: l.source === 'iniflex_api' && !l.recorder?.full_name && !l.machine_operator_name,
      created_at: l.created_at,
    })),
  };
}

export async function createLoss(payload: {
  loss_date: string; shift_id: string; sector_id: string; line_id?: string | null; machine_id?: string | null; product_id: string;
  production_order_id?: string | null; reason_id?: string | null; category?: string; reason_name?: string; quantity: number; unit_of_measure?: string; notes?: string;
}): Promise<{ id: string }> {
  if (!payload.machine_id) throw new Error('Selecione a máquina/recurso da perda: o IROG é calculado por recurso.');
  if (!(payload.quantity > 0)) throw new Error('Informe a quantidade perdida.');
  const { data: auth } = await db().auth.getUser();
  const unit = (payload.unit_of_measure || 'kg').toLowerCase();
  const { data, error } = await db()
    .from('loss_events')
    .insert({
      resource_id: payload.machine_id, production_date: payload.loss_date, shift_id: payload.shift_id || null, product_id: payload.product_id || null,
      order_id: payload.production_order_id || null, reason_id: payload.reason_id || null, reason_text: payload.reason_name || null,
      quantity: payload.quantity, unit, weight_kg: unit === 'kg' ? payload.quantity : null, notes: payload.notes || null,
      source: 'manual', recorded_by: auth.user?.id,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string };
}

// ---------------------------------------------------------------------------
// Alertas (regras do administrador; nenhum limite vem pré-definido)
// ---------------------------------------------------------------------------
const ALERT_MAP: Record<string, { metric: string; scope_type: string; comparator: 'lt' | 'gt' }> = {
  machine_irog_below_goal: { metric: 'irog', scope_type: 'resource', comparator: 'lt' },
  sector_irog_below_goal: { metric: 'irog', scope_type: 'sector', comparator: 'lt' },
  downtime_above_limit: { metric: 'downtime_minutes', scope_type: 'resource', comparator: 'gt' },
  loss_above_limit: { metric: 'loss_percent', scope_type: 'resource', comparator: 'gt' },
};
const typeOf = (r: any) =>
  Object.entries(ALERT_MAP).find(([, v]) => v.metric === r.metric && v.scope_type === r.scope_type)?.[0] ?? `${r.metric}_${r.scope_type}`;

export async function getAlerts(includeDemo = false, filters: Partial<DashboardFilters> = {}): Promise<{ rules: IrogAlertRule[]; activeAlerts: IrogActiveAlert[] }> {
  const rules = await fetchAll('alert_rules', '*', (q) => q.order('created_at'));
  const mapped: IrogAlertRule[] = rules.map((r: any) => ({
    id: r.id, alert_type: typeOf(r), name: r.name, threshold_value: Number(r.threshold), comparison: r.comparator,
    recipients: r.recipients ?? null, enabled: r.active, created_at: r.created_at,
  }));
  const activeAlerts: IrogActiveAlert[] = [];
  const enabled = rules.filter((r: any) => r.active);
  if (enabled.length > 0) {
    const ov = await getIrogOverview({ ...filters, includeDemo });
    for (const r of enabled) {
      const pool = r.scope_type === 'sector' ? ov.sectors : r.scope_type === 'line' ? ov.lines : r.scope_type === 'plant' ? [ov.factory] : ov.machines;
      for (const e of pool.filter((x) => !r.scope_id || x.id === r.scope_id)) {
        const value =
          r.metric === 'irog' ? e.irogPercent : r.metric === 'availability' ? e.availabilityPercent : r.metric === 'performance' ? e.performancePercent
            : r.metric === 'quality' ? e.qualityPercent : r.metric === 'downtime_minutes' ? e.downtimeMinutes
            : r.metric === 'loss_percent' ? (e.producedQuantity > 0 ? (e.lossQuantity / e.producedQuantity) * 100 : null) : null;
        if (value === null) continue; // indicador pendente não dispara alerta
        const hit = r.comparator === 'lt' ? value < Number(r.threshold) : value > Number(r.threshold);
        if (!hit) continue;
        const unit = r.metric === 'downtime_minutes' ? ' min' : '%';
        activeAlerts.push({
          id: `${r.id}-${e.id}`, ruleName: r.name, severity: Math.abs(value - Number(r.threshold)) > Math.abs(Number(r.threshold)) * 0.1 ? 'critical' : 'warning',
          entityLevel: e.level, entityName: e.name, message: `${r.name}: ${e.name}`, currentValue: `${value.toFixed(1)}${unit}`, thresholdValue: `${Number(r.threshold).toFixed(1)}${unit}`,
        });
      }
    }
  }
  return { rules: mapped, activeAlerts };
}

export async function createAlertRule(payload: { alert_type: string; name: string; threshold_value: number; comparison?: 'lt' | 'gt'; recipients?: string }) {
  const m = ALERT_MAP[payload.alert_type];
  if (!m) throw new Error(`Tipo de alerta desconhecido: ${payload.alert_type}`);
  const { data, error } = await db()
    .from('alert_rules')
    .insert({ name: payload.name, metric: m.metric, scope_type: m.scope_type, comparator: payload.comparison ?? m.comparator, threshold: payload.threshold_value, period: 'day', recipients: payload.recipients || null })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string };
}

export async function updateAlertRule(id: string, payload: { enabled?: boolean; threshold_value?: number; recipients?: string }) {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (payload.enabled !== undefined) patch.active = payload.enabled;
  if (payload.threshold_value !== undefined) patch.threshold = payload.threshold_value;
  if (payload.recipients !== undefined) patch.recipients = payload.recipients;
  const { error } = await db().from('alert_rules').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
  return { updated: true };
}

// ---------------------------------------------------------------------------
// Auditoria (audit_log, preenchido por trigger)
// ---------------------------------------------------------------------------
const PARAM_TABLES = new Set(['resource_standards', 'work_calendars', 'calendar_exceptions', 'production_goals', 'alert_rules', 'downtime_reasons', 'loss_reasons']);
const IGNORE_FIELDS = new Set(['updated_at', 'created_at', 'updated_by', 'created_by']);

export async function getAuditLogs(): Promise<{ logs: AuditLogEntry[]; parameterHistory: ParameterHistoryEntry[] }> {
  const { data, error } = await db().from('audit_log').select('*').order('changed_at', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const people = await fetchAll('profiles', 'id,full_name');
  const who = new Map(people.map((p: any) => [p.id, p.full_name]));
  const rows = data ?? [];
  const logs: AuditLogEntry[] = rows.map((r: any) => {
    const changed =
      r.action === 'UPDATE' && r.old_data && r.new_data
        ? Object.keys(r.new_data).filter((k) => !IGNORE_FIELDS.has(k) && JSON.stringify(r.old_data[k]) !== JSON.stringify(r.new_data[k]))
        : [];
    return {
      id: String(r.id), actor_id: r.changed_by, actor_name: r.changed_by ? who.get(r.changed_by) ?? 'Usuário' : 'Sistema / carga',
      action: r.action, entity_type: r.table_name, entity_id: r.record_id,
      details: changed.length ? `Campos alterados: ${changed.join(', ')}` : r.action === 'INSERT' ? 'Registro criado' : r.action === 'DELETE' ? 'Registro excluído' : null,
      created_at: r.changed_at,
    };
  });
  const parameterHistory: ParameterHistoryEntry[] = [];
  for (const r of rows.filter((x: any) => PARAM_TABLES.has(x.table_name) && x.action === 'UPDATE' && x.old_data && x.new_data)) {
    for (const k of Object.keys(r.new_data)) {
      if (IGNORE_FIELDS.has(k) || JSON.stringify(r.old_data[k]) === JSON.stringify(r.new_data[k])) continue;
      parameterHistory.push({
        id: `${r.id}-${k}`, entity_type: r.table_name, entity_id: r.record_id, field_name: k,
        old_value: r.old_data[k] === null ? null : String(r.old_data[k]), new_value: String(r.new_data[k]),
        effective_from: r.new_data.valid_from ?? r.changed_at, changed_by_name: r.changed_by ? who.get(r.changed_by) : 'Sistema', created_at: r.changed_at,
      });
    }
  }
  return { logs, parameterHistory };
}

/** Somente leitura, sob as políticas da sessão. Erro de consulta não equivale a fila vazia. */
export async function readPlanningData(): Promise<import('../analytics/aps').PlanningData> {
  const [operations, calendars, exceptions] = await Promise.all([
    fetchAll('production_order_operations',
      'order_number,step_code,step_seq,resource_id,resource_code,planned_minutes,actual_start,scheduled_start,scheduled_end,status',
      q=>q.in('status',['F','P']).is('actual_end',null).eq('source','iniflex_api')
        .order('order_number').order('step_code').order('resource_code')),
    fetchAll('work_calendars','resource_id,weekday,shift_id,planned_minutes,valid_from,valid_to',q=>q.order('id')),
    fetchAll('calendar_exceptions','resource_id,exception_date,shift_id,kind,minutes',q=>q.order('id')),
  ]);
  return { operations, calendars, exceptions };
}

/** Espelho do agente da fábrica. Nunca inicia sincronização nem lê segredos do agente. */
export async function readMesDay(date: string): Promise<import('../mes/iniflex').Feed> {
  const fields = 'id,resource_id,order_id,production_date,source,source_ref';
  const day = (q: any) => q.eq('source', 'iniflex_api').eq('production_date', date).order('id');
  const [production, loss, stops, runs] = await Promise.all([
    fetchAll('production_events', fields + ',step_id,started_at,ended_at,quantity,unit,net_weight_kg', day),
    fetchAll('loss_events', fields + ',quantity,unit,weight_kg,reason_text', day),
    fetchAll('downtime_records', fields + ',started_at,ended_at,duration_minutes,reason,status', day),
    Promise.all(APONTAMENTO_COMMANDS.map(async command => {
      const { data, error } = await db().from('sync_runs')
        .select('command,status,started_at,finished_at').eq('command', command)
        .order('started_at', { ascending: false }).limit(1);
      return error ? [] : data ?? [];
    })).then(groups => groups.flat()).catch(() => null),
  ]);
  const ids = [...production, ...loss, ...stops].map(e => e.order_id).filter(Boolean);
  const orders = await fetchIn<{ id: string; order_number: string }>('production_orders', 'id,order_number', 'id', ids);
  return { 'Produção': production, Perda: loss, Parada: stops, runs, orders: new Map(orders.map(o => [o.id, o.order_number])) };
}

export async function readShiftStops(resource: string, start: number, end: number) {
  return fetchAll<import('../mes/iniflex').Entry>('downtime_records',
    'id,source,source_ref,production_date,resource_id,order_id,started_at,ended_at,reason,status',
    q => q.eq('source','iniflex_api').eq('resource_id',resource)
      .lt('started_at',new Date(end).toISOString())
      .or('ended_at.gt.' + new Date(start).toISOString() + ',and(ended_at.is.null,status.eq.open)')
      .order('started_at').order('id'));
}


export async function loadExtruderHistory(id: string,startDate: string,endDate: string){
  const data=await loadIrogSourceData({startDate,endDate,includeDemo:false},id);
  const matches = data.resources.filter(r => r.active && r.code.trim() === '101');
  if(matches.length!==1||matches[0].id!==id) throw new Error('Extrusora 101 indisponível.');
  return data;
}


export async function auditPeriod(start: string, end: string) {
  const range = (q: any) => q.gte('production_date', start).lte('production_date', end);
  const [events, stops, losses] = await Promise.all([
    fetchAll<IrogSourceData['events'][number]>('production_events',
      'id,resource_id,product_id,production_date,started_at,ended_at,net_weight_kg,operator_name,source', range),
    fetchAll<IrogSourceData['downtime'][number]>('downtime_records',
      'id,resource_id,production_date,duration_minutes,reason_id,source,status,ended_at', range),
    fetchAll<IrogSourceData['losses'][number]>('loss_events',
      'id,resource_id,production_date,weight_kg,machine_operator_name,source', range),
  ]);
  return { events, stops, losses };
}

export async function loadMachineReview(id:string,startDate:string,endDate:string) {
  const data=await loadIrogSourceData({startDate,endDate,includeDemo:false},id);
  if(!data.resources.some(r=>r.id===id && r.active)) throw Error('Recurso indisponível');
  return data;
}

export async function loadPortfolio(){
 const [orders,operations]=await Promise.all([
 fetchAll<import('../analytics/board').PortfolioOrder>('production_orders','order_number,customer_name,due_date',q=>q.eq('source','iniflex_api').order('id')),
 fetchAll<Pick<import('../analytics/board').BoardOperation,'order_number'|'status'|'actual_end'>>('production_order_operations','order_number,status,actual_end',q=>q.eq('source','iniflex_api').order('id'))]);
 return {orders,operations,today:todayBrt()};
}
