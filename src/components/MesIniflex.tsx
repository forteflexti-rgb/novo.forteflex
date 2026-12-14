import { ShiftStops } from './ShiftStops';
import { MachineMonitor } from './MachineMonitor';
import React, { useState, useEffect, useMemo } from 'react';
import { RefreshCw } from 'lucide-react';
import type { CatalogData } from '../types';
import { readMesDay } from '../lib/irog/supabaseApi';
import { todayBrt } from '../lib/periods';
import { kinds, summarizeFeed, type Feed } from '../lib/mes/iniflex';
import { APONTAMENTO_COMMANDS, summarizeSync, SYNC_LATE_MINUTES } from '../lib/irog/dataStatus';
import { KpiCard, SectionCard } from './ui/EnterprisePrimitives';

const stamp = (v: string | number | null | undefined) =>
  v == null
    ? '—'
    : new Date(v).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'short',
      });
const number = (n: number | null | undefined, unit: string) =>
  n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + ' ' + unit;
const field = 'block rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 w-full mt-1 text-sm';
const states: Record<string, string> = {
  success: 'Concluída',
  partial: 'Parcial',
  failed: 'Falhou',
  running: 'Em andamento',
};

export default function MesIniflex({ catalog }: { catalog: CatalogData }) {
  const [date, setDate] = useState(() => todayBrt()),
    [machine, setMachine] = useState(''),
    [query, setQuery] = useState('');
  const [refresh, setRefresh] = useState(0),
    [limit, setLimit] = useState(50);
  const [data, setData] = useState<{ date: string; feed: Feed; at: number }>();
  const [loading, setLoading] = useState(true),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!date) {
      setLoading(false);
      return;
    }
    setLoading(true);
    readMesDay(date)
      .then((feed) => {
        if (active) setData({ date, feed, at: Date.now() });
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, refresh]);
  useEffect(() => {
    if (loading || date !== todayBrt()) return;
    const id = setInterval(() => {
      if (date === todayBrt() && document.visibilityState === 'visible') setRefresh((v) => v + 1);
    }, 300000);
    return () => clearInterval(id);
  }, [loading, date]);
  useEffect(() => setLimit(50), [date, machine, query]);
  const current = data?.date === date ? data : null;
  const summary = useMemo(
    () => (current ? summarizeFeed(current.feed, date, machine, query) : null),
    [current, date, machine, query],
  );
  const sync = useMemo(
    () => (current?.feed.runs ? summarizeSync(current.feed.runs, current.at) : null),
    [current],
  );
  const names = new Map(catalog.machines.map((m) => [m.id, m.code + ' · ' + m.name]));
  return (
    <div className="space-y-5 text-slate-800">
      <SectionCard
        title="Apontamentos do Iniflex"
        subtitle="Somente leitura • Dia de produção • Horário de São Paulo"
        actions={
          <button
            disabled={loading || !date}
            onClick={() => setRefresh((v) => v + 1)}
            className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Atualizar consulta
          </button>
        }
      >
        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <label>
            Dia de produção
            <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Máquina
            <select className={field} value={machine} onChange={(e) => setMachine(e.target.value)}>
              <option value="">Todas as máquinas</option>
              {[...names].map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ordem de produção
            <input
              className={field}
              type="search"
              placeholder="Buscar número da OP"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Consulta ao Supabase {current ? 'em ' + stamp(current.at) : 'pendente'}. Hoje, a tela consulta a cada 5
          minutos enquanto estiver visível. Atualizar não executa a coleta no ERP.
        </p>
      </SectionCard>
      {!date && <p>Selecione uma data.</p>}
      {loading && <p role="status">Consultando apontamentos…</p>}
      {failed && (
        <p role="alert" className="bg-rose-50 p-3 text-rose-800 rounded-lg">
          Falha ao consultar o Supabase. Confira a conexão e as permissões.{' '}
          {current && 'Exibindo a última consulta disponível, que pode estar desatualizada.'}
        </p>
      )}
      {current && summary && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {APONTAMENTO_COMMANDS.map((command, i) => {
              const info = sync?.commands.find((c) => c.command === command);
              const late = info && Date.now() - Date.parse(info.lastRunAt) > SYNC_LATE_MINUTES * 60000;
              return (
                <div key={command} className="rounded-xl border border-slate-200 p-3 bg-white text-xs">
                  <strong>{kinds[i]} · Última coleta</strong>
                  <p
                    className={
                      info?.lastStatus === 'success' && !late ? 'text-emerald-700 mt-1' : 'text-amber-700 mt-1'
                    }
                  >
                    {info ? (states[info.lastStatus] ?? info.lastStatus) : 'Histórico indisponível'}{' '}
                    {late ? '· Atrasada' : ''} {stamp(info?.lastRunAt)}
                  </p>
                </div>
              );
            })}
          </div>
          <MachineMonitor
            key={current.at}
            catalog={catalog}
            feed={current.feed}
            date={date}
            machine={machine}
            query={query}
            select={(id) => {
              setMachine(id);
              if (id) requestAnimationFrame(() => document.getElementById('mes-records')?.focus());
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Produção encerrada"
              value={number(summary.production, 'kg')}
              subtitle="Peso líquido informado"
              tone="info"
            />
            <KpiCard label="Perdas" value={number(summary.loss, 'kg')} subtitle="Peso registrado em perdas" />
            <KpiCard
              label="Paradas"
              value={summary.stops}
              subtitle={summary.open + ' em aberto no dia selecionado'}
              tone={summary.open ? 'warning' : 'default'}
            />
            <KpiCard
              label="Sem OP identificada"
              value={summary.unknown}
              subtitle="Registros sem vínculo visível"
              tone={summary.unknown ? 'warning' : 'default'}
            />
          </div>
          <div id="mes-records" tabIndex={-1} className="scroll-mt-24">
            {machine && !query.trim() && (
              <ShiftStops
                key={JSON.stringify([date, machine, current.at])}
                machine={machine}
                date={date}
                shifts={catalog.shifts ?? []}
              />
            )}
            <SectionCard
              title={'Registros visíveis · ' + summary.rows.length}
              subtitle="Abra um registro para conferir a origem. O traço indica dado ausente ou total sem todos os pesos. Perdas não são descontadas da produção."
            >
              {!summary.rows.length && (
                <p className="text-sm">
                  Nenhum apontamento da API visível para esses filtros. Verifique a coleta, o período e o acesso do
                  perfil.
                </p>
              )}
              {summary.rows.slice(0, limit).map((r) => (
                <details key={r.key} className="border-b border-slate-200 py-3 text-sm">
                  <summary className="cursor-pointer">
                    <span className="inline-grid align-middle w-[92%] gap-1 sm:grid-cols-2 lg:grid-cols-4">
                      <strong>
                        {r.kind} {r.pending ? '· Em aberto' : ''}
                      </strong>
                      <span>{names.get(r.resource_id ?? '') ?? 'Máquina sem cadastro'}</span>
                      <span>{r.order ? 'OP ' + r.order : 'Sem OP identificada'}</span>
                      <span className="font-semibold">
                        {r.kind === 'Parada'
                          ? r.pending
                            ? 'Em aberto'
                            : number(r.duration_minutes, 'min')
                          : number(r.kg, 'kg')}
                      </span>
                    </span>
                  </summary>
                  <div className="mt-3 bg-slate-50 rounded-lg p-3 space-y-1 text-xs break-all">
                    {r.kind !== 'Perda' && (
                      <p>
                        Início {stamp(r.started_at)} · Fim {stamp(r.ended_at)}
                      </p>
                    )}
                    {r.kind !== 'Parada' && (
                      <p>Quantidade original {number(r.quantity, r.unit ?? 'unidade ausente')}</p>
                    )}
                    {r.kind === 'Produção' && (
                      <p>Etapa {catalog.stages.find((s) => s.id === r.step_id)?.name ?? 'não identificada'}</p>
                    )}
                    {(r.reason || r.reason_text) && <p>Motivo · {r.reason || r.reason_text}</p>}
                    <p>Referência Iniflex · {r.source_ref ?? '—'}</p>
                    <p>ID local · {r.id}</p>
                  </div>
                </details>
              ))}
              {summary.rows.length > limit && (
                <button
                  className="mt-4 text-sm text-blue-700 font-semibold"
                  onClick={() => setLimit((n) => n + 50)}
                >
                  Mostrar mais registros
                </button>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
}
