/**
 * Paradas que atravessam dias (ex.: "FALTA DE PEDIDO" de 4 dias na 101 em 01/05/2026) chegam do
 * Iniflex com uma data só — a do início. Somar tudo no primeiro dia faz a parada passar do tempo
 * programado daquele dia (PARADAS_EXCEDEM_CALENDARIO) e deixa os dias seguintes sem parada.
 *
 * Aqui cada parada é dividida pelos dias (horário de Brasília) que ela realmente atravessou, pelo
 * início e fim apontados. Os minutos totais não mudam: cada dia recebe a parte proporcional ao tempo
 * que a parada ocupou nele. Parada de um dia só (ou sem horário) fica como está.
 */
const DAY_MS = 86400000;
const BRT_OFFSET_MS = 3 * 3600000;
const brtDate = (ms: number) => new Date(ms - BRT_OFFSET_MS).toISOString().slice(0, 10);
const dayStartMs = (date: string) => Date.parse(`${date}T00:00:00Z`) + BRT_OFFSET_MS;

export interface SplittableDowntime {
  id: string;
  production_date: string | null;
  duration_minutes: number;
  started_at: string | null;
  ended_at?: string | null;
}

/**
 * Janelas programadas (ms) de uma máquina num dia — os turnos do calendário que começam nesse dia.
 * O 3º valor (opcional) é a fração programada da janela: o intervalo/refeição não é tempo programado,
 * então parada que atravessa o turno inteiro conta (duração − intervalo), igual ao calendário.
 */
export type ScheduleWindow = [number, number] | [number, number, number];
export type ScheduleWindows = (resourceId: string, date: string) => ScheduleWindow[] | null;

const overlap = (a: number, b: number, wins: ScheduleWindow[]) => {
  // janelas podem se sobrepor (turno extra): o trecho já contado não conta de novo
  const sorted = wins
    .map((w) => [Math.max(a, w[0]), Math.min(b, w[1]), w[2] ?? 1] as [number, number, number])
    .filter(([x, y]) => y > x)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let covered = -Infinity;
  for (const [x, y, weight] of sorted) {
    const from = Math.max(x, covered);
    if (y > from) total += (y - from) * weight;
    covered = Math.max(covered, y);
  }
  return total;
};

/**
 * Parada LONGA (atravessa dias): com `windows`, conta só o que caiu dentro dos turnos programados
 * da máquina — parada de madrugada sem turno programado não é perda de disponibilidade. As janelas
 * são as dos turnos que começam no dia anterior, no próprio dia e no seguinte (3º turno cruza a
 * meia-noite), e cada pedaço vai para a data em que o turno começou.
 */
export function splitDowntimeByDay<T extends SplittableDowntime & { resource_id?: string | null }>(rows: T[], windows?: ScheduleWindows): T[] {
  const out: T[] = [];
  for (const r of rows) {
    const total = Number(r.duration_minutes);
    const a = r.started_at ? Date.parse(r.started_at) : NaN;
    const b = r.ended_at ? Date.parse(r.ended_at) : Number.isFinite(a) && total > 0 ? a + total * 60000 : NaN;
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || !(total > 0) || brtDate(a) === brtDate(b - 1)) {
      out.push(r);
      continue;
    }
    // null = máquina sem calendário (ex.: sob demanda): divide só pelos dias, sem recortar
    if (windows && r.resource_id && windows(r.resource_id, brtDate(a)) !== null) {
      // fator: minutos apontados ÷ duração do intervalo (normalmente 1)
      const factor = total / ((b - a) / 60000);
      const pieces: T[] = [];
      let date = brtDate(dayStartMs(brtDate(a)) - DAY_MS);
      while (dayStartMs(date) < b) {
        const wins = windows(r.resource_id, date);
        if (wins && wins.length) {
          const mins = (overlap(a, b, wins) / 60000) * factor;
          if (mins > 0) pieces.push({ ...r, id: `${r.id}#${date}`, production_date: date, duration_minutes: Math.round(mins * 100) / 100 });
        }
        date = brtDate(dayStartMs(date) + DAY_MS);
      }
      out.push(...pieces);
      continue;
    }
    const span = b - a;
    let date = brtDate(a);
    let assigned = 0;
    const pieces: T[] = [];
    while (dayStartMs(date) < b) {
      const from = Math.max(a, dayStartMs(date));
      const to = Math.min(b, dayStartMs(date) + DAY_MS);
      if (to > from) pieces.push({ ...r, id: `${r.id}#${date}`, production_date: date, duration_minutes: Math.round((total * (to - from)) / span * 100) / 100 });
      date = brtDate(dayStartMs(date) + DAY_MS);
    }
    // arredondamento: o resto vai para a última parte, para a soma bater com o total apontado
    for (const p of pieces) assigned += p.duration_minutes;
    if (pieces.length) pieces[pieces.length - 1].duration_minutes = Math.round((pieces[pieces.length - 1].duration_minutes + total - assigned) * 100) / 100;
    out.push(...pieces);
  }
  return out;
}
