import { buildOpMetaIndex } from './opMeta';
/**
 * Painel do Recurso (modelo de tela inspirado no Autoflex, adaptado ao IROG ForteFlex — 09/12/2026).
 * Mostra um TURNO da máquina (o atual ou um anterior) e a OP em andamento nele:
 *
 *  - Disponibilidade = tempo apontado no turno ÷ tempo decorrido do turno (turnos da máquina, sem intervalo);
 *  - Desempenho = minutos-meta ÷ tempo apontado com meta. Minutos-meta de cada trecho = kg ÷ meta da OP
 *    (kg planejado ÷ tempo previsto no Iniflex). Apontamento que cruza o turno entra pela parte do tempo
 *    que caiu nele (kg proporcional ao tempo);
 *  - Qualidade = (kg − perdas) ÷ kg do DIA do turno (o Iniflex registra perdas por dia, sem horário);
 *  - IROG = D × P × Q.
 *
 * Mapeamento para o Autoflex: ITO = Disponibilidade, IPO = Desempenho, IAP = Qualidade, OEE = IROG.
 * Função pura, sem acesso a banco. Só máquinas com turnos cadastrados (operator_shift_schedules).
 */
import { MAX_EVENT_MINUTES, unionMinutes } from './engine';
import { machineShiftWindows, opRateKgPerHour, type MachineShiftWindow } from './extrusion';
import type { IrogSourceData } from './overview';

const BRT_OFFSET_MS = 3 * 3600000;
const brtDate = (ms: number) => new Date(ms - BRT_OFFSET_MS).toISOString().slice(0, 10);

export interface PanelOrderDetail {
  order_number: string;
  product_name: string | null;
  due_date: string | null;
  planned_quantity: number | null;
  planned_weight_kg: number | null;
  planned_minutes: number | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  status: string | null;
  status_label: string | null;
  /** Tudo o que já foi apontado da OP NESTA máquina (todos os dias). */
  produced_quantity: number;
  produced_kg: number;
  loss_kg: number;
  unit: string | null;
  /** Cliente do pedido da OP (EXP_PEDIDO_V1) e etapa da OP nesta máquina. */
  customer_code?: number | null;
  customer_name?: string | null;
  step_label?: string | null;
  /**
   * Tempo REAL da OP nesta máquina, pelos apontamentos (todos os dias): início do 1º, fim do último e minutos
   * apontados (sem contar sobreposição). Os campos data_hora_ini/fim da OP no Iniflex NÃO são a hora em que a
   * máquina começou (ex.: OP 11515 em 09/12: Iniflex 11:26, apontamentos desde 06:40).
   */
  first_record_at?: string | null;
  last_record_at?: string | null;
  recorded_minutes?: number;
}

export interface PanelSlice {
  orderNumber: string | null;
  product: string;
  operator: string;
  a: number;
  b: number;
  minutes: number;
  /** kg do apontamento proporcional ao tempo que caiu no turno. */
  kg: number;
  quantity: number;
  unit: string;
  targetKgPerHour: number | null;
  /** kg ÷ meta (min); null sem meta. */
  targetMinutes: number | null;
  kgPerHour: number | null;
}

export interface ResourcePanel {
  resourceId: string;
  resourceName: string;
  shift: MachineShiftWindow & {
    running: boolean;
    /** Minutos do turno que entram na conta (no turno em andamento, até o último apontamento encerrado). */
    elapsedMinutes: number;
    /** Tempo disponível até onde está medido: decorrido sem o intervalo do calendário. */
    availableMinutes: number;
    /** Até onde o turno foi medido (ms). No turno em andamento = fim do último apontamento encerrado. */
    measuredUntil: number;
    /** Turno em andamento ainda sem nenhum apontamento encerrado: indicadores aguardando dados. */
    waitingData: boolean;
  };
  /** Turnos para o seletor (mais recente primeiro). */
  shiftOptions: Array<{ key: string; date: string; code: string; a: number; b: number; running: boolean }>;
  slices: PanelSlice[];
  operators: Array<{ name: string; minutes: number; kg: number; kgPerHour: number | null; from: number; to: number }>;
  workedMinutes: number;
  workedWithTargetMinutes: number;
  targetMinutes: number;
  shiftKg: number;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  irog: number | null;
  /** Base da qualidade: kg e perdas do dia do turno. */
  dayKg: number;
  dayLossKg: number;
  daySetupLossKg: number;
  downtimeCount: number;
  downtimeMinutes: number;
  /** Tempo decorrido sem apontamento nem parada lançada. */
  unrecordedMinutes: number;
  /** Último apontamento encerrado desta máquina (ms) — o painel só vê apontamentos encerrados. */
  lastRecordEndMs: number | null;
  /**
   * Apontamento ABERTO agora no Iniflex: a OP desta máquina com início e sem fim (EXP_ORDEM_PRODUCAO_V1,
   * data_hora_ini/data_hora_fim do recurso). Só existe quando o operador inicia o apontamento no começo.
   * "Desde" = o mais recente entre o início da OP na máquina e o fim do último apontamento encerrado dela.
   * Não entra nos indicadores (sem kg ainda): entra quando o apontamento for encerrado.
   */
  live: { orderNumber: string; sinceMs: number } | null;
  order: {
    role: 'running' | 'last' | 'next';
    detail: PanelOrderDetail;
    targetKgPerHour: number | null;
    /** Média da OP: kg ÷ horas apontadas dela nesta máquina. */
    realKgPerHour: number | null;
    /** Ritmo e operador do último apontamento encerrado da OP. */
    lastKgPerHour: number | null;
    lastOperator: string | null;
  } | null;
  warnings: string[];
}

type Ev = IrogSourceData['events'][number];

const DAY = 86400000;
const hmMin = (t: string | null | undefined) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const inRange = (d: string, from: string, to: string | null) => d >= from && (!to || d <= to);

/**
 * Turnos da máquina. Com turno próprio cadastrado (operator_shift_schedules, hoje a 101) usa ele; senão usa
 * o CALENDÁRIO APROVADO do IROG (work_calendars × turnos padrão, por dia da semana, + turno extra das
 * exceções). Minutos líquidos = planned_minutes do calendário. Máquina sem calendário: sem turno (sem cartão).
 */
export function panelShiftWindows(data: IrogSourceData, resourceId: string, fromMs: number, toMs: number): MachineShiftWindow[] {
  if ((data.operatorShifts ?? []).some((s) => s.resource_id === resourceId)) return machineShiftWindows(data.operatorShifts ?? [], resourceId, fromMs, toMs);
  const shiftDef = new Map(data.shifts.map((x) => [x.id, x]));
  const out: MachineShiftWindow[] = [];
  for (let t = fromMs - DAY; t <= toMs + DAY; t += DAY) {
    const date = new Date(t - 3 * 3600000).toISOString().slice(0, 10);
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    const planned = new Map<string, number>();
    for (const c of data.calendars) if (c.resource_id === resourceId && c.weekday === wd && inRange(date, c.valid_from, c.valid_to)) planned.set(c.shift_id, Number(c.planned_minutes));
    for (const x of data.exceptions) if (x.kind === 'extra_shift' && x.shift_id && x.resource_id === resourceId && x.exception_date === date && !planned.has(x.shift_id)) planned.set(x.shift_id, Number(x.minutes ?? 0));
    const base = Date.parse(`${date}T00:00:00-03:00`);
    for (const [id, net] of planned) {
      const d = shiftDef.get(id);
      const a = hmMin(d?.start_time);
      const b0 = hmMin(d?.end_time);
      if (!d || a === null || b0 === null) continue;
      const b = b0 > a ? b0 : b0 + 1440;
      const code = d.code || d.name;
      out.push({ key: `${resourceId}|${date}|${code}`, resourceId, date, code, a: base + a * 60000, b: base + b * 60000, net: Math.min(net, b - a) });
    }
  }
  const seen = new Set<string>();
  return out.filter((w) => !seen.has(w.key) && seen.add(w.key)).sort((x, y) => x.a - y.a);
}

/** Turno que contém `ms`, senão o último que já começou. */
function pickShift(windows: MachineShiftWindow[], ms: number): MachineShiftWindow | null {
  return windows.find((w) => w.a <= ms && ms < w.b) ?? [...windows].reverse().find((w) => w.a <= ms) ?? null;
}

export function buildResourcePanel(
  data: IrogSourceData,
  orders: PanelOrderDetail[],
  resourceId: string,
  opts: { shiftKey?: string | null; nowMs?: number } = {},
): ResourcePanel | null {
  const now = opts.nowMs ?? Date.now();
  const res = data.resources.find((r) => r.id === resourceId);
  const index = buildOpMetaIndex(data.orderOperations??[]);
  const rateFor=(num:string|null|undefined)=>res?.code.trim()==='101'?opRateKgPerHour(data.orderOperations??[],num,resourceId):index.rate(num,resourceId);
  const all = panelShiftWindows(data, resourceId, now - 40 * 86400000, now + 86400000).filter((w) => w.a <= now);
  if (all.length === 0) return null;
  const chosen = (opts.shiftKey && all.find((w) => w.key === opts.shiftKey)) || pickShift(all, now);
  if (!chosen) return null;
  const running = chosen.a <= now && now < chosen.b;

  const orderNumber = new Map((data.orders ?? []).map((o) => [o.id, o.order_number]));
  const productName = new Map(data.products.map((p) => [p.id, p.name]));
  const ops = data.orderOperations ?? [];

  const evs = data.events.filter(
    (e): e is Ev & { started_at: string; ended_at: string } =>
      e.resource_id === resourceId && e.source !== 'demo' && !!e.started_at && !!e.ended_at,
  );
  const valid = evs
    .map((e) => ({ e, s: Date.parse(e.started_at), f: Date.parse(e.ended_at) }))
    .filter(({ s, f }) => Number.isFinite(s) && Number.isFinite(f) && f > s && (f - s) / 60000 <= MAX_EVENT_MINUTES);

  // O Iniflex só envia o apontamento quando ele é encerrado. No turno em andamento, o tempo depois do
  // último apontamento encerrado é desconhecido (não é parada): a conta vai só até ele.
  const lastEnd = valid.length ? Math.max(...valid.filter(({ f }) => f <= now).map(({ f }) => f), 0) : 0;
  const end = running ? Math.max(chosen.a, Math.min(now, lastEnd)) : chosen.b;
  const elapsed = Math.max(0, (end - chosen.a) / 60000);
  const waitingData = running && end <= chosen.a;

  const slices: PanelSlice[] = valid
    .filter(({ s, f }) => s < end && f > chosen.a)
    .map(({ e, s, f }) => {
      const a = Math.max(s, chosen.a);
      const b = Math.min(f, end);
      const share = (b - a) / (f - s);
      const kg = Number(e.net_weight_kg ?? 0) * share;
      const num = e.order_id ? orderNumber.get(e.order_id) ?? null : null;
      const rate = rateFor(num);
      const minutes = (b - a) / 60000;
      return {
        orderNumber: num, product: (e.product_id && productName.get(e.product_id)) || '—', operator: e.operator_name?.trim() || '—',
        a, b, minutes, kg, quantity: Number(e.quantity ?? 0) * share, unit: e.unit,
        targetKgPerHour: rate, targetMinutes: rate ? (kg / rate) * 60 : null, kgPerHour: minutes > 0 ? kg / (minutes / 60) : null,
      };
    })
    .sort((x, y) => x.a - y.a);

  const iv = (list: PanelSlice[]) => list.map((x) => [x.a, x.b] as [number, number]);
  const worked = slices.length ? unionMinutes(iv(slices), chosen.a, end) : 0;
  const withTarget = slices.filter((x) => x.targetMinutes !== null);
  const workedWithTarget = withTarget.length ? unionMinutes(iv(withTarget), chosen.a, end) : 0;
  const targetMinutes = withTarget.reduce((s, x) => s + (x.targetMinutes as number), 0);
  const shiftKg = slices.reduce((s, x) => s + x.kg, 0);

  // qualidade: dia do turno (perdas do Iniflex não têm horário)
  const dayKg = data.events.filter((e) => e.resource_id === resourceId && e.source !== 'demo' && e.production_date === chosen.date).reduce((s, e) => s + Number(e.net_weight_kg ?? 0), 0);
  const dayLosses = data.losses.filter((l) => l.resource_id === resourceId && l.source !== 'demo' && l.production_date === chosen.date);
  const dayLossKg = dayLosses.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0);
  const setupIds = new Set(data.lossReasons.filter((r) => r.counts_for_operator === false).map((r) => r.id));
  const daySetupLossKg = dayLosses.filter((l) => l.reason_id && setupIds.has(l.reason_id)).reduce((s, l) => s + Number(l.weight_kg ?? 0), 0);

  // tempo disponível = decorrido × (minutos líquidos ÷ duração do turno): desconta o intervalo do calendário
  // (a 101 não tem intervalo: fica igual ao decorrido)
  const capacity = elapsed * Math.min(1, chosen.net / ((chosen.b - chosen.a) / 60000));
  const availability = capacity > 0 && !waitingData ? Math.min(1, worked / capacity) : null;
  const performance = workedWithTarget > 0 ? targetMinutes / workedWithTarget : null;
  const quality = dayKg > 0 ? (dayKg - dayLossKg) / dayKg : null;
  const irog = availability !== null && performance !== null && quality !== null ? availability * performance * quality : null;

  // paradas lançadas que cruzam o turno
  const stops = data.downtime
    .filter((d) => d.resource_id === resourceId && d.started_at)
    .map((d) => {
      const s = Date.parse(d.started_at as string);
      const f = d.ended_at ? Date.parse(d.ended_at) : s + Number(d.duration_minutes ?? 0) * 60000;
      return [Math.max(s, chosen.a), Math.min(f, end)] as [number, number];
    })
    .filter(([a, b]) => b > a);
  const downtimeMinutes = stops.length ? unionMinutes(stops, chosen.a, end) : 0;
  const covered = unionMinutes([...iv(slices), ...stops], chosen.a, end);

  const byOp = new Map<string, PanelSlice[]>();
  for (const x of slices) byOp.set(x.operator, [...(byOp.get(x.operator) ?? []), x]);
  const operators = [...byOp].map(([name, list]) => {
    const m = unionMinutes(iv(list), chosen.a, end);
    const kg = list.reduce((s, x) => s + x.kg, 0);
    return { name, minutes: m, kg, kgPerHour: m > 0 ? kg / (m / 60) : null, from: Math.min(...list.map((x) => x.a)), to: Math.max(...list.map((x) => x.b)) };
  }).sort((x, y) => x.from - y.from);

  const lastRecordEndMs = lastEnd || null;

  // apontamento aberto no Iniflex (só no turno em andamento; aberto há mais de 24 h = esquecido, vira aviso)
  const openOps = running
    ? orders
        .filter((o) => o.actual_start && !o.actual_end && o.status !== 'E' && Date.parse(o.actual_start) <= now)
        .sort((x, y) => Date.parse(y.actual_start!) - Date.parse(x.actual_start!))
    : [];
  const staleOpen = openOps.filter((o) => now - Date.parse(o.actual_start!) > 24 * 3600000);
  const liveOp = openOps.find((o) => now - Date.parse(o.actual_start!) <= 24 * 3600000) ?? null;
  let live: ResourcePanel['live'] = null;
  if (liveOp) {
    // o próximo apontamento começa onde o último encerrado da OP terminou; sem nenhum (ou com o último há mais
    // de 24 h), vale o início da OP no Iniflex
    const lastLoaded = Math.max(0, ...valid.filter(({ e }) => e.order_id && orderNumber.get(e.order_id) === liveOp.order_number).map(({ f }) => f));
    const lastOfOp = Math.min(now, Math.max(lastLoaded, liveOp.last_record_at ? Date.parse(liveOp.last_record_at) : 0));
    live = { orderNumber: liveOp.order_number, sinceMs: lastOfOp > 0 && now - lastOfOp <= 24 * 3600000 ? lastOfOp : Date.parse(liveOp.actual_start!) };
  }

  // OP: a que está rodando (último trecho do turno), senão a próxima da fila do Iniflex
  const detail = (num: string | null) => (num ? orders.find((o) => o.order_number === num) ?? null : null);
  let order: ResourcePanel['order'] = null;
  const lastSlice = slices.at(-1);
  const lastDetail = lastSlice?.orderNumber ? detail(lastSlice.orderNumber) : null;
  // turno em andamento e a última OP já encerrada no Iniflex: mostra a próxima da fila
  if (liveOp) {
    order = { role: 'running', detail: liveOp, targetKgPerHour: rateFor(liveOp.order_number), realKgPerHour: null, lastKgPerHour: null, lastOperator: null };
  } else if (lastSlice && lastDetail && !(running && lastDetail.status === 'E' && orders.some((x) => x.status === 'F' || x.status === 'P'))) {
    const stillRunning = running && lastDetail.status !== 'E';
    order = { role: stillRunning ? 'running' : 'last', detail: lastDetail, targetKgPerHour: lastSlice.targetKgPerHour, realKgPerHour: null, lastKgPerHour: null, lastOperator: null };
  } else if (running) {
    const queue = orders
      .filter((o) => o.status === 'F' || o.status === 'P')
      .sort((x, y) => Date.parse(x.scheduled_start ?? '9999') - Date.parse(y.scheduled_start ?? '9999'));
    const next = queue.find((o) => o.scheduled_end && Date.parse(o.scheduled_end) > now) ?? queue[0];
    if (next) order = { role: 'next', detail: next, targetKgPerHour: rateFor(next.order_number), realKgPerHour: null, lastKgPerHour: null, lastOperator: null };
  }
  if (order) {
    const d = order.detail;
    // ritmo real da OP = kg apontado ÷ horas apontadas da OP nesta máquina (dados carregados)
    const opIv = valid.filter(({ e }) => e.order_id && orderNumber.get(e.order_id) === d.order_number).map(({ s: a, f: b }) => [a, b] as [number, number]);
    const h = opIv.length ? unionMinutes(opIv, Math.min(...opIv.map((x) => x[0])), Math.max(...opIv.map((x) => x[1]))) / 60 : 0;
    const kgLoaded = valid.filter(({ e }) => e.order_id && orderNumber.get(e.order_id) === d.order_number).reduce((acc, { e }) => acc + Number(e.net_weight_kg ?? 0), 0);
    const lastOfOrder = valid
      .filter(({ e, f: b }) => e.order_id && orderNumber.get(e.order_id) === d.order_number && b <= now)
      .sort((x, y) => y.f - x.f)[0];
    if (lastOfOrder) {
      order.lastKgPerHour = Number(lastOfOrder.e.net_weight_kg ?? 0) / ((lastOfOrder.f - lastOfOrder.s) / 3600000);
      order.lastOperator = lastOfOrder.e.operator_name?.trim() || null;
    }
    // média da OP: todo o apontado dela na máquina (kg ÷ horas apontadas); sem esse total, só o que foi carregado
    order.realKgPerHour = d.recorded_minutes && d.recorded_minutes > 0 && d.produced_kg > 0
      ? d.produced_kg / (d.recorded_minutes / 60)
      : h > 0 ? kgLoaded / h : null;
  }

  const warnings: string[] = [];
  if (running) {
    const gap = (now - Math.max(lastRecordEndMs ?? 0, chosen.a)) / 60000;
    if (gap > 60 && live)
      warnings.push(
        `OP ${live.orderNumber} em produção desde ${hhmmBrt(live.sinceMs)} (apontamento aberto no Iniflex). Os números do turno estão medidos até ${hhmmBrt(end)} e o trecho aberto entra quando o apontamento for encerrado.`,
      );
    else if (gap > 60)
      warnings.push(
        `Nenhum apontamento encerrado há ${fmtMin(gap)}. O Iniflex só envia o apontamento quando o operador o encerra: o turno está medido até ${hhmmBrt(end)}. Se a máquina estiver parada, a parada precisa ser lançada no Iniflex.`,
      );
  }
  if (order?.targetKgPerHour && order.realKgPerHour && order.detail.produced_kg >= 100) {
    const r = order.realKgPerHour / order.targetKgPerHour;
    if (r < 0.7 || r > 1.4)
      warnings.push(`A OP ${order.detail.order_number} rodou a ${fmtNum(order.realKgPerHour)} kg/h contra a meta de ${fmtNum(order.targetKgPerHour)} kg/h do Iniflex (${Math.round(r * 100)}%). Conferir o tempo previsto da OP.`);
  }
  for (const o of staleOpen) warnings.push(`A OP ${o.order_number} está com apontamento aberto nesta máquina desde ${new Date(Date.parse(o.actual_start!)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}: conferir no Iniflex se ficou esquecido.`);
  if (performance !== null && performance > 1)
    warnings.push(`Desempenho de ${fmtNum(performance * 100)}%: a máquina produziu acima da meta das OPs. A meta (kg planejado ÷ tempo previsto do Iniflex) pode estar subestimada para esta máquina.`);
    if (dayLosses.length > 0 && dayLosses.every((l) => !l.machine_operator_name)) warnings.push('As perdas do dia chegaram sem o operador da máquina: a qualidade é da máquina no dia, não de cada operador.');
  const noTarget = [...new Set(slices.filter((x) => x.targetMinutes === null && x.orderNumber).map((x) => x.orderNumber))];
  if (noTarget.length) warnings.push(`Sem meta válida no Iniflex: OP ${noTarget.join(', ')} (fica fora do desempenho).`);

  return {
    resourceId, resourceName: res?.name ?? resourceId,
    shift: { ...chosen, running, elapsedMinutes: elapsed, availableMinutes: capacity, measuredUntil: end, waitingData },
    shiftOptions: [...all].reverse().slice(0, 9).map((w) => ({ key: w.key, date: w.date, code: w.code, a: w.a, b: w.b, running: w.a <= now && now < w.b })),
    slices, operators,
    workedMinutes: worked, workedWithTargetMinutes: workedWithTarget, targetMinutes, shiftKg,
    availability, performance, quality, irog,
    dayKg, dayLossKg, daySetupLossKg,
    downtimeCount: stops.length, downtimeMinutes,
    unrecordedMinutes: Math.max(0, elapsed - covered),
    lastRecordEndMs, live, order, warnings,
  };
}

export const fmtNum = (v: number, d = 1) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export function fmtMin(min: number): string {
  const m = Math.round(min);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h${String(m % 60).padStart(2, '0')}` : `${m} min`;
}
export const brtDay = brtDate;
const hhmmBrt = (ms: number) => new Date(ms - BRT_OFFSET_MS).toISOString().slice(11, 16);
