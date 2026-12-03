/**
 * Turno de um apontamento pelo horário de início — a mesma regra de public.iniflex_shift_for no
 * banco: hora do dia em Brasília dentro do turno ativo do cadastro geral; turno que passa da
 * meia-noite (início > fim) vale das [início, 24h) e [0h, fim). Os apontamentos da API do Iniflex
 * chegam sem shift_id; sem isto o filtro e o gráfico "por turno" descartavam toda a API.
 */
export interface ShiftDef {
  id: string;
  start_time?: string | null;
  end_time?: string | null;
}

const hm = (t: string | null | undefined) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export function shiftIdAt(startedAt: string | null | undefined, shifts: ShiftDef[]): string | null {
  if (!startedAt) return null;
  const ms = Date.parse(startedAt);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms - 3 * 3600000);
  const t = d.getUTCHours() * 60 + d.getUTCMinutes();
  const sorted = shifts
    .map((s) => ({ id: s.id, a: hm(s.start_time), b: hm(s.end_time) }))
    .filter((s): s is { id: string; a: number; b: number } => s.a !== null && s.b !== null && s.a !== s.b)
    .sort((x, y) => x.a - y.a);
  for (const s of sorted) {
    if (s.a < s.b ? t >= s.a && t < s.b : t >= s.a || t < s.b) return s.id;
  }
  return null;
}

/** Turno do apontamento: o gravado, ou o derivado do horário de início. */
export const shiftOfEvent = (e: { shift_id?: string | null; started_at?: string | null }, shifts: ShiftDef[]) =>
  e.shift_id ?? shiftIdAt(e.started_at, shifts);
