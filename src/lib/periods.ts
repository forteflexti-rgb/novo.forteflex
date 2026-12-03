/**
 * Períodos prontos dos filtros globais, sempre no horário de Brasília (a fábrica), com datas
 * AAAA-MM-DD inclusivas. Funções puras: recebem "agora" para poderem ser testadas.
 */
export type PeriodPreset = 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'last_30';

export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  today: 'Hoje',
  yesterday: 'Ontem',
  this_week: 'Esta semana',
  last_week: 'Semana passada',
  this_month: 'Este mês',
  last_month: 'Mês passado',
  last_30: 'Últimos 30 dias',
};

const BRT_OFFSET_MS = 3 * 3600000;
const DAY_MS = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Data de hoje em Brasília (AAAA-MM-DD). */
export const todayBrt = (nowMs = Date.now()) => iso(nowMs - BRT_OFFSET_MS);

const addDays = (date: string, n: number) => iso(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS);
/** Segunda-feira da semana da data (semana de segunda a domingo). */
const monday = (date: string) => {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(date, -((wd + 6) % 7));
};
const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
const monthEnd = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  return iso(Date.UTC(y, m, 0)); // dia 0 do mês seguinte = último dia deste
};

export function presetRange(preset: PeriodPreset, nowMs = Date.now()): { startDate: string; endDate: string } {
  const t = todayBrt(nowMs);
  switch (preset) {
    case 'today':
      return { startDate: t, endDate: t };
    case 'yesterday': {
      const y = addDays(t, -1);
      return { startDate: y, endDate: y };
    }
    case 'this_week':
      return { startDate: monday(t), endDate: t };
    case 'last_week': {
      const m = addDays(monday(t), -7);
      return { startDate: m, endDate: addDays(m, 6) };
    }
    case 'this_month':
      return { startDate: monthStart(t), endDate: t };
    case 'last_month': {
      const prev = addDays(monthStart(t), -1);
      return { startDate: monthStart(prev), endDate: monthEnd(prev) };
    }
    case 'last_30':
      return { startDate: addDays(t, -29), endDate: t };
  }
}

/**
 * Período padrão dos dashboards: o mês atual até hoje; nos 6 primeiros dias do mês (pouca produção
 * ainda), o mês anterior completo — regra que já valia na tela de Operadores.
 */
export function defaultRange(nowMs = Date.now()): { startDate: string; endDate: string } {
  return Number(todayBrt(nowMs).slice(8, 10)) < 7 ? presetRange('last_month', nowMs) : presetRange('this_month', nowMs);
}

/** Qual atalho corresponde ao período (para destacar o botão), ou null se for personalizado. */
export function matchPreset(range: { startDate: string; endDate: string }, nowMs = Date.now()): PeriodPreset | null {
  for (const p of Object.keys(PERIOD_LABEL) as PeriodPreset[]) {
    const r = presetRange(p, nowMs);
    if (r.startDate === range.startDate && r.endDate === range.endDate) return p;
  }
  return null;
}
