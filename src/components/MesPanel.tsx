import React, { useEffect, useState } from 'react';
import { Play, Pause, Square, RefreshCw, Download, Timer } from 'lucide-react';
import { elapsedTimes, newSession, updateJournal, type Session, type SessionEvent } from '../lib/mes/session';
import { journal } from '../lib/mes/journal';
import { SectionCard } from './ui/EnterprisePrimitives';
import type { CatalogData, UserProfile } from '../types';

const stamp = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'medium',
});
function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
const input = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900';
const button =
  'inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold disabled:opacity-50';
const labels = { iniciar: 'Início', pausar: 'Pausa', retomar: 'Retomada', encerrar: 'Encerramento' };

function Meter({ session }: { session: Session }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const times = elapsedTimes(session, now);
  return (
    <div className="grid grid-cols-2 gap-3 mt-5">
      {[
        ['Em operação', clock(times.worked)],
        ['Em pausa', clock(times.paused)],
      ].map(([name, value]) => (
        <div key={name} className="rounded-xl bg-white/10 p-3">
          <div className="text-xs text-slate-200">{name}</div>
          <div className="font-mono text-lg sm:text-3xl mt-1">{value}</div>
        </div>
      ))}
    </div>
  );
}

export default function MesPanel({ catalog, user }: { catalog: CatalogData; user: UserProfile }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState(true),
    [ready, setReady] = useState(false),
    [error, setError] = useState('');
  const [machine, setMachine] = useState(''),
    [order, setOrder] = useState(''),
    [step, setStep] = useState('');
  const [reason, setReason] = useState(''),
    [confirm, setConfirm] = useState(false);
  const active = sessions.find((s) => s.state !== 'encerrada') ?? null;
  const machines = catalog.machines.filter((m) => m.active && (!user.sector_id || m.sector_id === user.sector_id));
  const selected = machines.find((m) => m.id === machine);
  const stages = catalog.stages.filter((s) => s.active && (!s.sector_id || s.sector_id === selected?.sector_id));
  const allowed = selected && stages.some((s) => s.id === step) && order.trim().length > 0;
  const machineName = (id: string) => catalog.machines.find((m) => m.id === id)?.name ?? id;
  const stageName = (id: string) => catalog.stages.find((s) => s.id === id)?.name ?? id;

  async function run(action?: SessionEvent['action']) {
    setBusy(true);
    setError('');
    try {
      if (action === 'iniciar' && !allowed) throw new Error('Confira máquina, OP e etapa.');
      const key = user.id;
      const event = action
        ? {
            id: crypto.randomUUID(),
            action,
            at: Date.now(),
            operator: key,
            reason: action === 'pausar' ? reason : undefined,
          }
        : null;
      const list = await journal(
        key,
        event
          ? (history) =>
              updateJournal(
                history,
                active,
                event,
                active ?? newSession(crypto.randomUUID(), machine, order.trim(), step),
              )
          : undefined,
      );
      setSessions(list);
      setReady(true);
      setReason('');
      setConfirm(false);
      if (action === 'encerrar') setOrder('');
    } catch (e) {
      setReady(false);
      setError(e instanceof Error ? e.message : 'Falha ao acessar o histórico local.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run();
  }, [user.id]);
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ mode: 'piloto-local', exportedAt: new Date().toISOString(), sessions }, null, 2)],
        { type: 'application/json' },
      ),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'forteflex-mes-piloto.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold tracking-widest text-blue-700 uppercase">MES / Piloto local</div>
          <h2 className="text-2xl font-bold text-slate-900 mt-1">Apontamento por ordem</h2>
        </div>
        <button
          className={button + ' bg-white border border-slate-200 text-slate-700'}
          disabled={busy}
          onClick={() => run()}
        >
          <RefreshCw size={16} />
          Atualizar histórico
        </button>
      </div>
      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        Treinamento com dados de teste. O histórico fica neste navegador, inclusive após sair. Use um perfil de
        navegador individual. Nenhum lançamento é enviado ao Iniflex ou Supabase.
      </p>
      {error && (
        <p role="alert" className="text-rose-700">
          {error} Atualize o histórico antes de continuar.
        </p>
      )}
      {!ready && busy && <p role="status">Abrindo histórico…</p>}
      {ready && (
        <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr] items-start">
          <SectionCard
            title={active ? 'Sessão em andamento' : 'Nova sessão'}
            subtitle={'Operador • ' + user.full_name}
          >
            <fieldset disabled={busy} className="space-y-4 min-w-0 text-sm text-slate-700">
              {!active ? (
                <>
                  <label className="block">
                    Máquina
                    <select
                      className={input}
                      value={machine}
                      onChange={(e) => {
                        setMachine(e.target.value);
                        setStep('');
                        setOrder('');
                      }}
                    >
                      <option value="">Selecione a máquina</option>
                      {machines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} · {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    Ordem de produção
                    <input
                      className={input}
                      value={order}
                      maxLength={50}
                      onChange={(e) => setOrder(e.target.value)}
                      placeholder="Número da OP de teste"
                      disabled={!selected}
                    />
                  </label>
                  <label className="block">
                    Etapa
                    <select
                      className={input}
                      value={step}
                      disabled={!selected}
                      onChange={(e) => setStep(e.target.value)}
                    >
                      <option value="">Selecione a etapa</option>
                      {stages.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-xs">A OP é digitada manualmente e não é validada no ERP.</p>
                  <button
                    className={button + ' w-full bg-blue-700 text-white'}
                    disabled={!allowed}
                    onClick={() => run('iniciar')}
                  >
                    <Play size={17} />
                    Iniciar apontamento
                  </button>
                </>
              ) : (
                <>
                  <div className="bg-navy-900 text-white rounded-xl p-4">
                    <div className="flex gap-2 items-center text-sm">
                      <Timer size={18} />
                      {active.state === 'ativa' ? 'Em operação' : 'Em pausa'}
                    </div>
                    <div className="font-bold text-xl mt-3 break-words">OP {active.order}</div>
                    <p className="text-sm">
                      {machineName(active.resource)} · {stageName(active.step)}
                    </p>
                    <Meter session={active} />
                  </div>
                  {confirm ? (
                    <div className="space-y-3" role="group" aria-label="Confirmar encerramento">
                      <p>Encerrar a sessão da OP {active.order}? Ela ficará disponível para consulta.</p>
                      <button className={button + ' bg-rose-700 text-white'} onClick={() => run('encerrar')}>
                        Confirmar encerramento
                      </button>
                      <button className={button} onClick={() => setConfirm(false)}>
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <>
                      {active.state === 'ativa' ? (
                        <>
                          <label className="block">
                            Motivo da pausa
                            <select className={input} value={reason} onChange={(e) => setReason(e.target.value)}>
                              <option value="">Selecione um motivo</option>
                              {catalog.downtimeReasons
                                .filter((r) => r.active)
                                .map((r) => (
                                  <option key={r.id}>
                                    {r.code} · {r.name}
                                  </option>
                                ))}
                              <option>Pausa de treinamento</option>
                            </select>
                          </label>
                          <button
                            className={button + ' bg-amber-100 text-amber-950'}
                            disabled={!reason}
                            onClick={() => run('pausar')}
                          >
                            <Pause size={16} />
                            Pausar
                          </button>
                        </>
                      ) : (
                        <button className={button + ' bg-emerald-700 text-white'} onClick={() => run('retomar')}>
                          <Play size={16} />
                          Retomar
                        </button>
                      )}
                      <button className={button + ' text-rose-700'} onClick={() => setConfirm(true)}>
                        <Square size={15} />
                        Encerrar
                      </button>
                    </>
                  )}
                </>
              )}
            </fieldset>
          </SectionCard>
          <SectionCard
            title="Histórico local"
            subtitle="Horário de São Paulo"
            actions={
              <button
                className="text-blue-700 text-sm flex gap-2 items-center disabled:opacity-50"
                disabled={!sessions.length || busy}
                onClick={download}
              >
                <Download size={16} />
                Exportar JSON
              </button>
            }
          >
            {!sessions.length && (
              <p className="text-sm text-slate-500">Ao iniciar uma ordem, os eventos aparecerão aqui.</p>
            )}
            <div className="max-h-[560px] overflow-auto">
              {sessions.map((s, i) => (
                <details key={s.id} open={i === 0} className="border-b border-slate-200 py-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-slate-800 break-words">
                    OP {s.order} · {machineName(s.resource)} · {s.state}
                  </summary>
                  {s.state === 'encerrada' && (
                    <p className="mt-2 text-xs text-slate-600">
                      Operação {clock(s.workedMs)} · Pausa {clock(s.pausedMs)}
                    </p>
                  )}
                  {s.events.map((e) => (
                    <div key={e.id} className="mt-3 border-l-2 border-blue-400 pl-3">
                      <p className="font-medium">
                        {labels[e.action]} {e.reason && '· ' + e.reason}
                      </p>
                      <time className="text-xs text-slate-500">{stamp.format(e.at)}</time>
                    </div>
                  ))}
                </details>
              ))}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
