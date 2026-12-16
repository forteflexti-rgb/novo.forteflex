/**
 * Situação dos dados mostrada em todas as telas de indicadores: última atualização, origem,
 * período analisado e falhas de sincronização.
 *
 * Fonte: public.sync_runs, gravada pelo agente Iniflex da fábrica (iniflex_ingest / iniflex_log_run)
 * a cada ciclo — hoje a cada ~20 min. Função pura: recebe as execuções e o instante atual.
 */

export interface SyncRunRow {
  fetched_count?: number | null;
  command: string | null;
  status: string; // running | success | partial | failed
  started_at: string;
  finished_at: string | null;
  inserted_count?: number | null;
  updated_count?: number | null;
  removed_count?: number | null;
  error_detail?: unknown;
}

/** Apontamentos que alimentam os indicadores (produção, perdas, paradas). */
export const APONTAMENTO_COMMANDS = ['EXP_AP_PRODUCAO_V1', 'EXP_AP_PERDA_V1', 'EXP_AP_PARADA_V1'] as const;

export const COMMAND_LABEL: Record<string, string> = {
  EXP_AP_PRODUCAO_V1: 'Apontamentos de produção',
  EXP_AP_PERDA_V1: 'Perdas',
  EXP_AP_PARADA_V1: 'Paradas',
  EXP_ORDEM_PRODUCAO_V1: 'Ordens de produção',
  EXP_PRODUTOS_V1: 'Produtos',
  EXP_MOTIVO_PARADA_V1: 'Motivos de parada',
  REGISTROS_DIARIOS: 'Registros diários',
};

/** Ciclo do agente: ~20 min. Acima de 45 min (dois ciclos perdidos) = atrasada; acima de 2 h = parada. */
export const SYNC_LATE_MINUTES = 45;
export const SYNC_STOPPED_MINUTES = 120;

export type SyncHealth = 'ok' | 'atrasada' | 'parada' | 'falha' | 'sem_dados';

export interface CommandStatus {
  command: string;
  label: string;
  lastSuccessAt: string | null;
  lastRunAt: string;
  lastStatus: string;
  /** Mensagem da última execução, quando ela falhou. */
  lastError: string | null;
}

export interface SyncSummary {
  health: SyncHealth;
  /** Instante mais antigo entre os últimos sucessos dos apontamentos: os dados estão completos até aqui. */
  dataUpToDateAt: string | null;
  /** Última execução bem-sucedida de qualquer comando. */
  lastSuccessAt: string | null;
  minutesSinceUpdate: number | null;
  commands: CommandStatus[];
  /** Comandos cuja execução MAIS RECENTE falhou (falha ainda não superada). */
  activeFailures: CommandStatus[];
  optionalWarning?: CommandStatus;
  /** Falhas nas últimas 24 h, mesmo que já superadas. */
  failuresLast24h: number;
  /** Há apontamento novo gravado depois de `loadedAtMs` (a tela pode ser atualizada). */
  newDataSinceLoad: boolean;
  /** Todas as falhas ativas são o limite por hora do Iniflex (mostrar um aviso só). */
  rateLimited: boolean;
}

/** Iniflex recusa a chave quando ela é usada muitas vezes na última hora (HTTP 429). */
const RATE_LIMIT_RE = /HTTP 429|Muitas requisi/i;
export const RATE_LIMIT_MESSAGE =
  'O Iniflex limitou a chave de integração por excesso de consultas na última hora. A sincronização tenta de novo sozinha a cada 20 minutos; os dados já gravados continuam valendo.';

const at = (r: SyncRunRow) => r.finished_at ?? r.started_at;
const ms = (s: string) => Date.parse(s);

function errorMessage(detail: unknown): string | null {
  if (detail === null || detail === undefined) return null;
  const raw = typeof detail === 'object' && detail !== null && 'erro' in detail ? String((detail as { erro: unknown }).erro) : JSON.stringify(detail);
  if (/fetch failed|ECONN|ETIMEDOUT|network/i.test(raw)) return 'Falha de rede entre o agente da fábrica e o servidor.';
  if (RATE_LIMIT_RE.test(raw)) return RATE_LIMIT_MESSAGE;
  return raw.length > 180 ? `${raw.slice(0, 177)}…` : raw;
}

export function summarizeSync(runs: SyncRunRow[], nowMs: number, loadedAtMs?: number | null): SyncSummary {
  const real = runs.filter((r) => r.command && r.command !== 'TESTE');
  const byCommand = new Map<string, SyncRunRow[]>();
  for (const r of real) byCommand.set(r.command!, [...(byCommand.get(r.command!) ?? []), r]);

  const commands: CommandStatus[] = [...byCommand]
    .map(([command, list]) => {
      const sorted = [...list].sort((x, y) => ms(at(y)) - ms(at(x)));
      const last = sorted[0];
      const lastOk = sorted.find((r) => r.status === 'success' || r.status === 'partial');
      return {
        command,
        label: COMMAND_LABEL[command] ?? command,
        lastSuccessAt: lastOk ? at(lastOk) : null,
        lastRunAt: at(last),
        lastStatus: last.status,
        lastError: last.status === 'failed' ? errorMessage(last.error_detail) ?? 'Falha sem detalhe.' : null,
      };
    })
    .sort((x, y) => x.label.localeCompare(y.label));

  const okTimes = commands.map((c) => c.lastSuccessAt).filter((x): x is string => !!x);
  const lastSuccessAt = okTimes.length ? okTimes.reduce((a, b) => (ms(b) > ms(a) ? b : a)) : null;
  const apont = commands.filter((c) => (APONTAMENTO_COMMANDS as readonly string[]).includes(c.command) && c.lastSuccessAt);
  const dataUpToDateAt = apont.length ? apont.map((c) => c.lastSuccessAt!).reduce((a, b) => (ms(b) < ms(a) ? b : a)) : lastSuccessAt;
  const minutesSinceUpdate = dataUpToDateAt ? Math.max(0, (nowMs - ms(dataUpToDateAt)) / 60000) : null;
  // Uma falha antiga no catálogo opcional não interrompe os apontamentos.
  const optionalWarning = commands.find(c => c.command === 'EXP_MOTIVO_PARADA_V1' &&
    c.lastStatus === 'failed' && nowMs - ms(c.lastRunAt) > 24 * 3600000 &&
    apont.length === APONTAMENTO_COMMANDS.length && apont.every(a => ms(a.lastSuccessAt!) > ms(c.lastRunAt)));
  const activeFailures = commands.filter((c) => c.lastStatus === 'failed' && c !== optionalWarning);
  const failuresLast24h = real.filter((r) => r.status === 'failed' && nowMs - ms(at(r)) <= 24 * 3600000).length;

  const health: SyncHealth =
    minutesSinceUpdate === null ? 'sem_dados'
    : minutesSinceUpdate > SYNC_STOPPED_MINUTES ? 'parada'
    : activeFailures.length > 0 ? 'falha'
    : minutesSinceUpdate > SYNC_LATE_MINUTES ? 'atrasada'
    : 'ok';

  const newDataSinceLoad =
    loadedAtMs !== undefined && loadedAtMs !== null &&
    real.some(
      (r) =>
        (APONTAMENTO_COMMANDS as readonly string[]).includes(r.command!) &&
        r.status !== 'failed' &&
        ms(at(r)) > loadedAtMs &&
        (Number(r.inserted_count ?? 0) + Number(r.updated_count ?? 0) + Number(r.removed_count ?? 0)) > 0,
    );

  const rateLimited = activeFailures.length > 0 && activeFailures.every((c) => c.lastError === RATE_LIMIT_MESSAGE);

  return { health, dataUpToDateAt, lastSuccessAt, minutesSinceUpdate, commands, activeFailures, optionalWarning, failuresLast24h, newDataSinceLoad, rateLimited };
}

/** Origem dos apontamentos no período (contagem por `source` de production_events). */
export interface SourceCounts {
  iniflexApi: number;
  iniflexReport: number;
  other: number;
}

export function describeSources(c: SourceCounts | null): string[] {
  if (!c) return [];
  const out: string[] = [];
  if (c.iniflexApi > 0) out.push('Iniflex — integração automática (API)');
  if (c.iniflexReport > 0) out.push('Histórico de relatório excluído da API · período parcial');
  if (c.other > 0) out.push('Contingência excluída');
  return out;
}

/** "agora", "há 12 min", "há 3 h 05 min", "há 2 dias". */
export function formatAge(minutes: number | null): string {
  if (minutes === null) return '—';
  const m = Math.floor(minutes);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 48 * 60) return `há ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  return `há ${Math.floor(m / 1440)} dias`;
}
