/**
 * Regras do IEO para máquinas com TURNOS DO OPERADOR cadastrados (operator_shift_schedules) —
 * hoje só a extrusora 101. Aprovadas pelo administrador em 02/12/2026 e válidas SOMENTE para o
 * Índice de Eficiência do Operador; o IROG da máquina não usa nada daqui.
 *
 *  - Meta = meta da OP do Iniflex naquela máquina: kg planejado ÷ tempo previsto
 *    (EXP_ORDEM_PRODUCAO_V1, etapa × recurso). Fora de 20–300 kg/h = dado da OP suspeito → sem meta
 *    (o apontamento fica fora do desempenho; nenhum valor é inventado).
 *  - Turnos da máquina (ex.: 06:00–14:21, 14:21–21:31, 21:31–06:00, sem intervalo). Turno dividido
 *    entre operadores é repartido pelo tempo que cada um apontou nele: a soma da equipe nunca passa
 *    das horas da máquina e o mesmo turno não conta duas vezes.
 *  - Qualidade = (kg − perdas de processo, manutenção e setup) ÷ kg. A perda vai para quem estava
 *    na máquina no horário; o setup é mostrado à parte (detalhe), mas entra na conta.
 *
 * Funções puras, sem acesso a banco.
 */
import { unionMinutes } from './engine';
import type { IrogSourceData } from './overview';

const DAY_MS = 86400000;
const BRT_OFFSET_MS = 3 * 3600000;
export const OP_RATE_MIN_KG_H = 20;
export const OP_RATE_MAX_KG_H = 300;

const dayStartMs = (date: string) => Date.parse(`${date}T00:00:00Z`) + BRT_OFFSET_MS;
const brtDate = (ms: number) => new Date(ms - BRT_OFFSET_MS).toISOString().slice(0, 10);
const inRange = (date: string, from: string, to: string | null) => date >= from && (to === null || date <= to);
const hm = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

type Ops = NonNullable<IrogSourceData['orderOperations']>;
type Schedules = NonNullable<IrogSourceData['operatorShifts']>;

/** Meta em kg/h da OP na máquina, ou null (sem OP, sem tempo previsto ou valor incoerente). */
export function opRateKgPerHour(ops: Ops, orderNumber: string | null | undefined, resourceId: string): number | null {
  if (!orderNumber) return null;
  const op = ops.find((o) => o.order_number === orderNumber && o.resource_id === resourceId);
  if (!op) return null;
  const kg = Number(op.planned_weight_kg);
  let min = Number(op.planned_minutes);
  // O histórico da 101 recebe a programação original. Nunca usar o tempo realizado como meta.
  if (min === 0 && op.source === 'iniflex_api' && op.resource_code === '101' &&
      op.setup_minutes != null && Number(op.setup_minutes) === 0 &&
      op.scheduled_start && op.scheduled_end &&
      ops.filter(o => o.order_number === orderNumber && o.resource_id === resourceId).length === 1) {
    min = (Date.parse(op.scheduled_end) - Date.parse(op.scheduled_start)) / 60000;
  }
  if (!(kg > 0) || !(min > 0)) return null;
  const rate = (kg / min) * 60;
  return rate >= OP_RATE_MIN_KG_H && rate <= OP_RATE_MAX_KG_H ? rate : null;
}

/** Máquinas que usam a regra da extrusora (têm turnos do operador cadastrados). */
export function scheduledResources(schedules: Schedules | undefined): Set<string> {
  return new Set((schedules ?? []).map((s) => s.resource_id));
}

export interface MachineShiftWindow {
  key: string;
  resourceId: string;
  /** Data do turno (dia em que ele começa). */
  date: string;
  code: string;
  a: number;
  b: number;
  /** Minutos do turno, líquidos do intervalo cadastrado. */
  net: number;
}

/** Janelas dos turnos de uma máquina entre dois instantes, respeitando a vigência de cada turno. */
export function machineShiftWindows(schedules: Schedules, resourceId: string, fromMs: number, toMs: number): MachineShiftWindow[] {
  const defs = schedules.filter((s) => s.resource_id === resourceId);
  const out: MachineShiftWindow[] = [];
  for (let t = fromMs - DAY_MS; t <= toMs + DAY_MS; t += DAY_MS) {
    const date = brtDate(t);
    const base = dayStartMs(date);
    for (const d of defs) {
      if (!inRange(date, d.valid_from, d.valid_to)) continue;
      const a = hm(d.start_time);
      const b0 = hm(d.end_time);
      if (a === null || b0 === null) continue;
      const b = b0 > a ? b0 : b0 + 1440;
      out.push({ key: `${resourceId}|${date}|${d.code}`, resourceId, date, code: d.code, a: base + a * 60000, b: base + b * 60000, net: Math.max(0, b - a - (d.break_minutes ?? 0)) });
    }
  }
  return out.sort((x, y) => x.a - y.a);
}

export interface CreditedShift extends MachineShiftWindow {
  /** Minutos que o operador apontou dentro do turno. */
  worked: number;
  /** Parte do turno que é dele (0–1) = seus minutos ÷ minutos de todos os operadores no turno. */
  share: number;
  /** Minutos de turno atribuídos a ele = net × share. */
  credited: number;
}

/**
 * Reparte cada turno da máquina entre os operadores que apontaram nele.
 * `ivByOperator`: intervalos [início, fim] (ms) de cada operador NESTA máquina.
 * Turno sem nenhum apontamento não vai para ninguém (é disponibilidade da máquina, IROG).
 */
export function splitShifts(windows: MachineShiftWindow[], ivByOperator: Map<string, Array<[number, number]>>): Map<string, CreditedShift[]> {
  const out = new Map<string, CreditedShift[]>();
  for (const w of windows) {
    const parts: Array<{ name: string; worked: number }> = [];
    for (const [name, iv] of ivByOperator) {
      const worked = unionMinutes(iv, w.a, w.b);
      if (worked > 0) parts.push({ name, worked });
    }
    const total = parts.reduce((s, p) => s + p.worked, 0);
    if (total <= 0) continue;
    for (const p of parts) {
      const share = p.worked / total;
      const list = out.get(p.name) ?? [];
      list.push({ ...w, worked: p.worked, share, credited: w.net * share });
      out.set(p.name, list);
    }
  }
  return out;
}

/**
 * A perda é de SETUP (inicial, transição, partida)? Usa a classificação do motivo
 * (loss_reasons.counts_for_operator = false ⇒ setup). Desde 02/12/2026 o setup ENTRA na qualidade
 * do IEO junto com processo e manutenção; a classificação serve para mostrá-lo à parte.
 */
export function isSetupLoss(reasonId: string | null | undefined, lossReasons: IrogSourceData['lossReasons']): boolean {
  if (!reasonId) return false;
  const r = lossReasons.find((x) => x.id === reasonId);
  return r?.counts_for_operator === false;
}
