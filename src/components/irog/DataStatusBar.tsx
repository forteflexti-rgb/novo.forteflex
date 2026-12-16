import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Database, RefreshCw, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { describeSources, formatAge, RATE_LIMIT_MESSAGE, summarizeSync, SYNC_LATE_MINUTES, SYNC_STOPPED_MINUTES, type SourceCounts, type SyncRunRow } from '../../lib/irog/dataStatus';

/**
 * Faixa de situação dos dados (todas as telas de indicadores): última atualização vinda do Iniflex,
 * origem dos apontamentos no período, período analisado e falhas de sincronização.
 * Consulta só sync_runs (leve) a cada minuto; quando chega apontamento novo depois de a tela ter
 * carregado, oferece "Atualizar" em vez de recarregar sozinha.
 */
interface Props {
  startDate?: string;
  endDate?: string;
  /** Quando a tela carregou os dados (ms). */
  loadedAt?: number | null;
  stopsAlreadyReported?: boolean;
  onRefresh?: () => void;
}

const POLL_MS = 60000;
const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtDay = (d?: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

const HEALTH = {
  ok: { label: 'Sincronização em dia', cls: 'bg-emerald-50 border-emerald-200 text-emerald-800', Icon: CheckCircle2 },
  atrasada: { label: 'Sincronização atrasada', cls: 'bg-amber-50 border-amber-200 text-amber-800', Icon: Clock },
  falha: { label: 'Falha na sincronização', cls: 'bg-red-50 border-red-200 text-red-800', Icon: XCircle },
  parada: { label: 'Sincronização parada', cls: 'bg-red-50 border-red-200 text-red-800', Icon: AlertTriangle },
  sem_dados: { label: 'Sem registro de sincronização', cls: 'bg-slate-50 border-slate-200 text-slate-700', Icon: AlertTriangle },
} as const;

export const DataStatusBar: React.FC<Props> = ({ startDate, endDate, loadedAt, onRefresh, stopsAlreadyReported }) => {
  const [runs, setRuns] = useState<SyncRunRow[] | null>(null);
  const [sources, setSources] = useState<SourceCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);

  const poll = useCallback(async () => {
    try {
      const r = await api.getDataStatus({ startDate, endDate });
      setRuns(r.runs);
      setSources(r.sources);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Não foi possível ler a situação da sincronização.');
    } finally {
      setNow(Date.now());
    }
  }, [startDate, endDate]);

  useEffect(() => {
    poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => window.clearInterval(id);
  }, [poll]);

  const s = useMemo(() => (runs ? summarizeSync(runs, now, loadedAt ?? null) : null), [runs, now, loadedAt]);
  const origin = describeSources(sources);

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <Database className="w-3.5 h-3.5" /> Situação da sincronização indisponível: {error}
      </div>
    );
  }
  if (!s) return <div className="h-9 rounded-lg border border-slate-200 bg-slate-50 animate-pulse" />;

  const h = HEALTH[s.health];
  const recent = (runs ?? []).filter(r => r.status === 'success' && Date.parse(r.started_at) >= now - 86400000);
  const stops = recent.filter(r => r.command === 'EXP_AP_PARADA_V1');
  const emptyStops = stops.length > 0 && stops.every(r => r.fetched_count === 0) &&
    recent.some(r => r.command === 'EXP_AP_PRODUCAO_V1' && Number(r.fetched_count) > 0);
  const count = Number(emptyStops) + Number(!!s.optionalWarning) + s.activeFailures.length;
  return (
    <div className={`rounded-lg border text-xs ${h.cls}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <h.Icon className="w-3.5 h-3.5" /> {h.label}
        </span>
        {emptyStops && !stopsAlreadyReported && <span className="text-amber-900">Paradas sem retorno em 24 h</span>}
        <span title="Última sincronização dos comandos industriais">
          Atualizado {formatAge(s.minutesSinceUpdate)} ({fmtDateTime(s.dataUpToDateAt)})
        </span>
        {startDate && endDate && (
          <span>
            Período: {fmtDay(startDate)} a {fmtDay(endDate)}
          </span>
        )}
        <span>
          Origem: {origin.length ? origin.join(' + ') : sources ? 'nenhum apontamento no período' : 'Iniflex'}
        </span>
        {open && s.failuresLast24h > 0 && s.activeFailures.length === 0 && (
          <span className="opacity-80">{s.failuresLast24h} falha(s) nas últimas 24 h, já superada(s)</span>
        )}
        <span className="ml-auto inline-flex items-center gap-2">
          {s.newDataSinceLoad && onRefresh && (
            <button
              onClick={onRefresh}
              className="inline-flex items-center gap-1 rounded-md bg-[#0f2544] px-2 py-1 font-semibold text-white hover:bg-[#1a3a66]"
            >
              <RefreshCw className="w-3 h-3" /> Dados novos — atualizar
            </button>
          )}
          <button aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline">
            {open ? 'Recolher detalhes' : count ? `Ver avisos da sincronização (${count})` : 'Detalhes'} <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </span>
      </div>
      {open && <>
        {emptyStops && <span className="block w-full bg-amber-50 text-amber-950 px-2 py-1 rounded" role="status">
          Nas últimas 24 h, {stops.length} consulta(s) de paradas retornaram vazias apesar da produção. Confira o Iniflex antes de avaliar a disponibilidade.
        </span>}
      {s.optionalWarning && (
        <div className="border-t border-amber-200 bg-amber-50 text-amber-900 px-3 py-2">
          <b>Motivos de parada · {fmtDateTime(s.optionalWarning.lastRunAt)}</b> — {s.optionalWarning.lastError} Sem novo sucesso registrado para o cadastro opcional. Confira a classificação das paradas.
        </div>
      )}
      {s.rateLimited && (
        <div className="border-t border-black/10 px-3 py-1.5">
          <b>Iniflex limitou as consultas:</b> {RATE_LIMIT_MESSAGE}
        </div>
      )}
      {!s.rateLimited && s.activeFailures.map((f) => (
        <div key={f.command} className="border-t border-black/10 px-3 py-1.5">
          <b>{f.label}:</b> última tentativa falhou em {fmtDateTime(f.lastRunAt)} — {f.lastError}
          {f.lastSuccessAt ? ` Último sucesso: ${fmtDateTime(f.lastSuccessAt)}.` : ''}
        </div>
      ))}
      </>}
      {open && (
        <div className="border-t border-black/10 bg-white/60 px-3 py-2 text-slate-700">
          <table className="w-full">
            <thead className="text-slate-500">
              <tr>
                <th className="text-left font-semibold py-0.5">Dado</th>
                <th className="text-left font-semibold">Última sincronização com sucesso</th>
                <th className="text-left font-semibold">Última tentativa</th>
              </tr>
            </thead>
            <tbody>
              {s.commands.map((c) => (
                <tr key={c.command}>
                  <td className="py-0.5">{c.label}</td>
                  <td>{fmtDateTime(c.lastSuccessAt)}</td>
                  <td className={c.lastStatus === 'failed' ? 'text-red-700 font-semibold' : ''}>
                    {fmtDateTime(c.lastRunAt)} {c.lastStatus === 'failed' ? '(falhou)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-slate-500">
            O agente da fábrica lê a API do Iniflex a cada ~20 min. Mais de {SYNC_LATE_MINUTES} min sem atualizar = atrasada; mais de{' '}
            {SYNC_STOPPED_MINUTES / 60} h = parada. Indicadores mostram “—” quando faltam dados, nunca zero.
          </p>
        </div>
      )}
    </div>
  );
};
