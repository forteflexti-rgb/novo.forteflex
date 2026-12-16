import TicketTools, {urgent} from './TicketTools';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, Paperclip, Plus, RefreshCw, Search, LifeBuoy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  active,
  actions,
  attachment,
  category,
  deadline,
  downloadFile,
  exportTickets,
  late,
  listTickets,
  portal,
  priority,
  stamp,
  status,
  type Action,
  type Detail,
  type Settings,
  type Ticket,
  type State,
} from '../lib/tickets';

const box = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-sm min-w-0';
const input =
  'block w-full min-w-0 rounded-lg border border-slate-300 bg-white text-slate-900 px-3 py-2.5 mt-1 focus:ring-2 focus:ring-teal-500';
const btn =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-40';
const plain =
  'inline-flex items-center justify-center gap-2 rounded-lg border bg-white px-3 py-2 text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40';
const options = (map: Record<string, string>) =>
  Object.entries(map).map(([k, v]) => (
    <option key={k} value={k}>
      {v}
    </option>
  ));
const text = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível confirmar a operação.');
const norm = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const waiting = (s: State) =>
  s === 'waiting'
    ? 'bg-amber-100 text-amber-900'
    : s === 'completed' || s === 'closed'
      ? 'bg-emerald-100 text-emerald-900'
      : 'bg-slate-100 text-slate-700';
const notify = () => window.dispatchEvent(new Event('tickets:change'));
function Upload() {
  return (
    <label className="block text-xs text-slate-600">
      Anexo opcional · PNG, JPEG ou PDF até 2 MB
      <input
        type="file"
        name="file"
        accept="image/png,image/jpeg,application/pdf"
        className="block mt-2 max-w-full file:border-0 file:p-2 file:rounded-lg file:mr-2 file:bg-teal-50 file:text-teal-800"
      />
    </label>
  );
}
function Due({ t }: { t: Ticket }) {
  const due = deadline(t);
  if (!active(t)) return <span>{stamp(t.closed_at || t.resolved_at)}</span>;
  return (
    <span className={late(t) ? 'font-semibold text-red-700' : ''}>
      {!due
        ? 'Sem prazo definido'
        : (late(t) ? 'Atrasado · ' : '') + (!t.first_response_at ? 'Resposta ' : 'Resolução ') + stamp(due)}
    </span>
  );
}
function stats(rows: Ticket[], key: 'first_response_at' | 'resolved_at' | 'rating') {
  const values = rows
    .filter((t) => t[key] != null)
    .map((t) => (key === 'rating' ? t.rating! : (Date.parse(t[key]!) - Date.parse(t.created_at)) / 3600000));
  return values.length
    ? (values.reduce((a, b) => a + b, 0) / values.length).toLocaleString('pt-BR', {
        maximumFractionDigits: 1,
      }) + (key === 'rating' ? '/5' : ' h')
    : '—';
}
export function ServiceOrdersView() {
  const { user } = useAuth();
  const [cfg, setCfg] = useState<Settings>();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [detail, setDetail] = useState<Detail>();
  const [page, setPage] = useState('queue');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action>('reply');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sector, setSector] = useState('');
  const [cat, setCat] = useState('');
  const [pr, setPr] = useState('');
  const [assignee, setAssignee] = useState('');
  const [state, setState] = useState('');
  const [limit, setLimit] = useState(30);
  const seq = useRef(0);
  const nonce = useRef('');
  const current = useRef('queue');
  const reload = useCallback(async (where: string, silent = false) => {
    const n = ++seq.current;
    if (!silent) setLoading(true);
    try {
      const [settings, rows, d] = await Promise.all([
        portal<Settings>('settings'),
        listTickets(),
        !['queue', 'new', 'sla'].includes(where)
          ? portal<Detail>('detail', { id: where })
          : Promise.resolve(undefined),
      ]);
      if (seq.current !== n) return;
      setCfg(settings);
      setTickets(rows);
      setDetail(d);
      setError('');
      if (d) notify();
    } catch (e) {
      if (seq.current === n) setError(text(e));
    } finally {
      if (seq.current === n) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload('queue');
    const timer = setInterval(() => {
      if (current.current === 'queue' && !document.hidden) void reload('queue', true);
    }, 30000);
    return () => {
      seq.current++;
      clearInterval(timer);
    };
  }, [reload]);
  const go = (where: string, info = '') => {
    setError('');
    setNotice(info);
    setAction('reply');
    nonce.current = '';
    current.current = where;
    setPage(where);
    setDetail(undefined);
    if (where === 'new' || where === 'sla') {
      seq.current++;
      setLoading(false);
    } else void reload(where);
    window.scrollTo({ top: 0 });
  };
  async function submit(e: React.FormEvent<HTMLFormElement>, op: Action | 'targets') {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const f = new FormData(form);
    const params = Object.fromEntries(f.entries());
    delete params.file;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (op === 'targets') {
        await portal('targets', params);
        setNotice('Prazos atualizados para novas solicitações.');
        await reload('sla');
        return;
      }
      if (!nonce.current) nonce.current = crypto.randomUUID();
      const file = await attachment(f.get('file') as File | null);
      const result = await portal<{ id: string; protocol: string }>(op, {
        ...params,
        ...file,
        nonce: nonce.current,
        id: detail?.ticket.id,
        revision: detail?.ticket.revision,
      });
      notify();
      go(
        result.id,
        op === 'open'
          ? 'Chamado ' + result.protocol + ' recebido pela central de TI.'
          : 'Atualização confirmada.',
      );
    } catch (e) {
      setError(text(e));
    } finally {
      setBusy(false);
    }
  }
  const staff = !!cfg?.staff;
  const queue = tickets
    .filter((t) => {
      if (
        (pr && pr !== t.priority) ||
        (state && state !== t.status) ||
        (cat && cat !== t.category) ||
        (sector && sector !== t.sector) ||
        (assignee && (t.assigned_to_id || 'none') !== assignee)
      )
        return false;
      if (
        (filter === 'attention' && !urgent(t)) ||
        (filter === 'active' && !active(t)) ||
        (filter === 'late' && !late(t)) ||
        (filter === 'mine' && t.requester_id !== user?.id) ||
        (filter === 'assigned' && t.assigned_to_id !== user?.id) ||
        (filter === 'unread' && !t.unread) ||
        (filter === 'free' && (!active(t) || t.assigned_to_id)) ||
        (filter === 'critical' && (!active(t) || t.priority !== 'critical'))
      )
        return false;
      return norm(
        [t.ticket_number, t.title, t.requester, t.sector, t.equipment, t.agent_name, t.line_or_location].join(
          ' ',
        ),
      ).includes(norm(query));
    })
    .sort(
      (a, b) =>
        Number(active(b)) - Number(active(a)) ||
        Number(late(b)) - Number(late(a)) ||
        Number(urgent(b)) - Number(urgent(a)) ||
        Number(b.unread) - Number(a.unread) ||
        Object.keys(priority).indexOf(a.priority) - Object.keys(priority).indexOf(b.priority) ||
        Date.parse(b.updated_at) - Date.parse(a.updated_at),
    );
  const tabs = [
    ['all', 'Todos', tickets.length],
    ['active', 'Ativos', tickets.filter(active).length],
    ['unread', 'Novidades', tickets.filter((t) => t.unread).length],
    ['critical', 'Críticos', tickets.filter((t) => active(t) && t.priority === 'critical').length],
    ['late', 'Atrasados', tickets.filter(late).length],
    ...(staff
      ? [['free', 'Sem responsável', tickets.filter((t) => active(t) && !t.assigned_to_id).length]]
      : []),
  ] as [string, string, number][];
  function reset(k = 'all') {
    setQuery('');
    setFilter(k);
    setState('');
    setPr('');
    setCat('');
    setSector('');
    setAssignee('');
    setLimit(30);
  }
  const t = detail?.ticket;
  const item = tickets.find((x) => x.id === t?.id);
  const mine = t?.requester_id === user?.id;
  const choices: Action[] = t
    ? ([
        ...(active(t)
          ? ['reply', ...(staff ? ['manage'] : []), 'cancel']
          : ['reopen', ...(mine && t.status === 'completed' ? ['close'] : [])]),
        ...(staff ? ['note'] : []),
      ] as Action[])
    : [];
  const mode = choices.includes(action) ? action : choices[0];
  const labels = {
    ...actions,
    reply: 'Responder',
    manage: 'Atender',
    reopen: 'Reabrir',
    close: 'Confirmar solução',
    cancel: 'Cancelar chamado',
  };
  const formChange = () => {
    nonce.current = '';
  };
  return (
    <div className="max-w-7xl mx-auto space-y-4 text-sm text-slate-800">
      <div className="flex gap-3 justify-between flex-wrap items-center">
        <div>
          <h2 className="text-xl font-bold flex gap-2 items-center">
            <LifeBuoy className="text-teal-700" />
            Central de TI
          </h2>
          <p className="mt-1 text-slate-600">
            {staff
              ? 'Fila de atendimento de todos os setores'
              : 'Acompanhe suas solicitações ao setor de tecnologia.'}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {page !== 'queue' ? (
            <button className={plain} disabled={busy} onClick={() => go('queue')}>
              <ArrowLeft size={16} />
              Voltar à fila
            </button>
          ) : (
            <>
              <button className={plain} onClick={() => reload('queue')} disabled={loading}>
                <RefreshCw size={15} />
                Atualizar
              </button>
              {user?.role === 'admin' && cfg && (
                <button className={plain} onClick={() => go('sla')}>
                  Prazos
                </button>
              )}
              <button className={btn} disabled={!cfg} onClick={() => go('new')}>
                <Plus size={16} />
                Novo chamado
              </button>
            </>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="bg-teal-50 p-3 text-teal-900 rounded-xl">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 text-red-800 p-3">
          {error}
        </p>
      )}
      {loading && !detail && <p>Consultando a central…</p>}
      {cfg && page === 'queue' && (
        <>
          {staff && <TicketTools tickets={tickets} go={go} attention={()=>reset('attention')} configured={cfg.targets.length}/>}
          {filter==='attention'&&<button className={plain} onClick={()=>reset()}>Fila de atenção · Limpar filtro</button>}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
            {tabs.map(([key, label, count]) => (
              <button
                key={key}
                onClick={() => reset(key)}
                aria-pressed={filter === key}
                className={
                  'text-left rounded-xl border p-3 ' +
                  (filter === key ? 'bg-teal-800 text-white' : 'bg-white hover:border-teal-500')
                }
              >
                <span className="text-xs">{label}</span>
                <strong className="block text-xl">{count}</strong>
              </button>
            ))}
          </div>
          <section className={box}>
            <div className="flex flex-wrap gap-2 items-center">
              <label className="flex flex-1 min-w-40 items-center gap-2 border rounded-lg p-2.5">
                <Search size={16} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full min-w-0 bg-transparent outline-none"
                  aria-label="Pesquisar chamados"
                  placeholder="Protocolo, assunto, pessoa ou equipamento"
                />
              </label>
              {staff && (
                <>
                  <button onClick={() => reset('assigned')} className={plain}>
                    Atribuídos a mim
                  </button>
                  <button onClick={() => reset('mine')} className={plain}>
                    Meus pedidos
                  </button>
                </>
              )}
              <button className={plain} onClick={() => reset()}>
                Limpar filtros
              </button>
            </div>
            <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-2">
              <select
                className={input}
                aria-label="Situação"
                value={state}
                onChange={(e) => setState(e.target.value)}
              >
                <option value="">Todas as situações</option>
                {options(status)}
              </select>
              <select
                className={input}
                aria-label="Categoria"
                value={cat}
                onChange={(e) => setCat(e.target.value)}
              >
                <option value="">Categorias</option>
                {options(category)}
              </select>
              <select
                className={input}
                aria-label="Prioridade"
                value={pr}
                onChange={(e) => setPr(e.target.value)}
              >
                <option value="">Prioridades</option>
                {options(priority)}
              </select>
              <select
                className={input}
                aria-label="Setor"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              >
                <option value="">Setores</option>
                {[...new Set(tickets.map((x) => x.sector))].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              {staff && (
                <select
                  className={input}
                  aria-label="Responsável"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                >
                  <option value="">Responsáveis</option>
                  <option value="none">Sem responsável</option>
                  {cfg.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
              <span>
                {queue.length} chamado(s) ·{' '}
                {filter === 'mine'
                  ? 'Meus pedidos'
                  : filter === 'assigned'
                    ? 'Atribuídos a mim'
                    : tabs.find((v) => v[0] === filter)?.[1]}{' '}
                · Atualização a cada 30 s
              </span>
              {staff && (
                <button className={plain} disabled={!queue.length} onClick={() => exportTickets(queue)}>
                  <Download size={15} />
                  Exportar CSV
                </button>
              )}
            </div>
            {staff && queue.length > 0 && (
              <p className="text-xs bg-slate-50 p-3 rounded-lg">
                Médias da seleção · Primeira resposta {stats(queue, 'first_response_at')} · Resolução{' '}
                {stats(queue, 'resolved_at')} · Avaliação {stats(queue, 'rating')}
              </p>
            )}
            {!queue.length && !error && (
              <div className="py-10 text-center">
                <LifeBuoy className="mx-auto mb-3 text-teal-700" size={32} />
                <strong>
                  {tickets.length ? 'Nenhum chamado corresponde à seleção.' : 'Nenhum chamado recebido.'}
                </strong>
                <p className="mt-1 text-slate-500">Use Novo chamado para solicitar atendimento.</p>
              </div>
            )}
            <div className="divide-y">
              {queue.slice(0, limit).map((x) => (
                <button
                  key={x.id}
                  onClick={() => go(x.id)}
                  className="w-full text-left grid gap-2 items-center xl:grid-cols-[2fr_1fr_1fr] py-4 px-1 hover:bg-teal-50"
                >
                  <span className="min-w-0">
                    <span className="text-xs text-teal-800 font-semibold">
                      {x.unread ? '● Nova atividade · ' : ''}
                      {x.ticket_number} · {x.sector}
                    </span>
                    <strong className="block break-words">{x.title}</strong>
                    <span className="text-xs text-slate-500">
                      {x.requester} · {category[x.category]} · {stamp(x.created_at)}
                    </span>
                  </span>
                  <span className="space-y-1">
                    <span
                      className={
                        'inline-block text-xs font-semibold rounded-full px-2 py-1 ' + waiting(x.status)
                      }
                    >
                      {status[x.status]}
                    </span>
                    <span className="block text-xs">{x.agent_name || 'Sem responsável'}</span>
                  </span>
                  <span className="text-xs">
                    <strong className={'block mb-1 ' + (x.priority === 'critical' ? 'text-red-700' : '')}>
                      {priority[x.priority]}
                    </strong>
                    <Due t={x} />
                  </span>
                </button>
              ))}
            </div>
            {queue.length > limit && (
              <button className={plain} onClick={() => setLimit((v) => v + 30)}>
                Mostrar mais
              </button>
            )}
          </section>
        </>
      )}
      {cfg && page === 'new' && (
        <form
          onSubmit={(e) => submit(e, 'open')}
          onChange={formChange}
          className={box + ' max-w-3xl mx-auto'}
        >
          <h3 className="font-bold text-lg">Novo chamado</h3>
          <fieldset disabled={busy} className="grid md:grid-cols-2 gap-4">
            <label className="md:col-span-2">
              Assunto
              <input className={input} required minLength={4} maxLength={140} name="title" autoFocus />
            </label>
            <label>
              Setor atendido
              <select className={input} name="sector" required defaultValue={user?.sector_id || ''}>
                <option value="">Selecionar setor</option>
                {cfg.sectors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Categoria
              <select className={input} name="category" required defaultValue="">
                <option value="">Selecionar categoria</option>
                {options(category)}
              </select>
            </label>
            <label>
              Prioridade
              <select className={input} name="priority" defaultValue="medium">
                {options(priority)}
              </select>
              <small>Use crítica para interrupção de uma operação essencial.</small>
            </label>
            <label>
              Contato ou ramal
              <input className={input} name="contact" maxLength={120} />
            </label>
            <label>
              Local ou linha
              <input className={input} name="location" maxLength={160} />
            </label>
            <label>
              Equipamento ou patrimônio
              <input className={input} name="equipment" maxLength={120} />
            </label>
            <label className="md:col-span-2">
              Descrição
              <textarea
                className={input}
                rows={5}
                name="message"
                required
                minLength={8}
                maxLength={5000}
                placeholder="O que aconteceu, desde quando e quem está sendo afetado?"
              />
            </label>
            <Upload />
            <p className="text-xs text-slate-600">
              Não informe senhas, códigos de acesso ou dados confidenciais nas mensagens e imagens.
            </p>
          </fieldset>
          <button className={btn} disabled={busy}>
            {busy ? 'Enviando…' : 'Enviar à TI'}
          </button>
        </form>
      )}
      {cfg && page === 'sla' && user?.role === 'admin' && (
        <section className={box}>
          <h3 className="font-bold">Prazos de atendimento (SLA)</h3>
          <p>
            Horas corridas desde a abertura, inclusive na espera pelo solicitante. A reabertura reinicia os
            prazos. O prazo de resolução inclui a primeira resposta. Sem configuração, o ticket fica sem
            prazo.
          </p>
          {Object.entries(priority).map(([k, v]) => {
            const a = cfg.targets.find((r) => r.priority === k);
            return (
              <form
                key={k}
                onSubmit={(e) => submit(e, 'targets')}
                className="flex flex-wrap items-end gap-3 border-t pt-3"
              >
                <strong className="w-24">{v}</strong>
                <input type="hidden" name="priority" value={k} />
                <label>
                  Resposta (h)
                  <input
                    className={input}
                    name="response"
                    type="number"
                    required
                    min={1}
                    max={8760}
                    defaultValue={a?.response}
                  />
                </label>
                <label>
                  Resolução (h)
                  <input
                    className={input}
                    name="resolve"
                    type="number"
                    required
                    min={1}
                    max={8760}
                    defaultValue={a?.resolve}
                  />
                </label>
                <button disabled={busy} className={btn}>
                  Salvar
                </button>
              </form>
            );
          })}
        </section>
      )}
      {cfg && detail && t && item && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] items-start">
          <div className={box}>
            <div className="flex justify-between flex-wrap gap-2 items-start">
              <div className="min-w-0">
                <strong className="text-teal-800">{t.ticket_number}</strong>
                <h3 className="font-bold text-lg break-words">{t.title}</h3>
              </div>
              <button type="button" disabled={busy || loading} className={plain} onClick={() => reload(page)}>
                <RefreshCw size={16} />
                Atualizar
              </button>
            </div>
            <div className="space-y-3 max-h-[48vh] overflow-y-auto">
              {!detail.events.some((v) => v.action === 'open') && (
                <p className="whitespace-pre-wrap break-words">{t.description}</p>
              )}
              {detail.events.map((v) => {
                const c = v.changes;
                const changes = [
                  c.status && status[c.status],
                  c.agent && 'Responsável · ' + c.agent,
                  c.priority && priority[c.priority],
                  c.category && category[c.category],
                  c.rating && c.rating + '/5',
                ].filter(Boolean);
                return (
                  <article
                    key={v.id}
                    className={
                      'p-3 rounded-xl ' +
                      (v.internal
                        ? 'bg-amber-50 border border-amber-300'
                        : v.staff && v.author !== t.requester_id
                          ? 'bg-teal-50'
                          : 'bg-slate-50')
                    }
                  >
                    <div className="text-xs flex justify-between gap-2 flex-wrap">
                      <strong>
                        {v.author_name} · {v.author === t.requester_id ? 'Solicitante' : 'TI'}
                      </strong>
                      <time>{stamp(v.at_time)}</time>
                    </div>
                    <p className="text-xs my-1 font-semibold">
                      {v.internal ? 'Privado · somente TI e administração' : actions[v.action]}{' '}
                      {changes.length ? ' · ' + changes.join(' · ') : ''}
                    </p>
                    <p className="whitespace-pre-wrap break-words">{v.message}</p>
                    {v.file_name && (
                      <button
                        className="flex items-center gap-1 mt-2 font-semibold text-teal-800"
                        onClick={() => downloadFile(t.id, v.id).catch((e) => setError(text(e)))}
                      >
                        <Paperclip size={14} />
                        Baixar anexo ({v.file_name.split('.').pop()})
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              {choices.map((a) => (
                <button
                  key={a}
                  type="button"
                  disabled={busy}
                  className={mode === a ? btn : plain}
                  onClick={() => {
                    setAction(a);
                    setError('');
                    setNotice('');
                    formChange();
                  }}
                >
                  {labels[a]}
                </button>
              ))}
            </div>
            <form key={t.id + mode + t.revision} onSubmit={(e) => submit(e, mode)} onChange={formChange}>
              <fieldset disabled={busy || loading} className="space-y-3">
                {mode === 'manage' && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label>
                      Responsável
                      <select name="agent" className={input} defaultValue={t.assigned_to_id || user?.id}>
                        <option value="">Sem responsável</option>
                        {cfg.agents.map((a) => (
                          <option value={a.id} key={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Situação
                      <select
                        name="status"
                        className={input}
                        defaultValue={t.status === 'open' ? 'in_progress' : t.status}
                      >
                        {options({
                          open: status.open,
                          in_progress: status.in_progress,
                          waiting: status.waiting,
                          completed: status.completed,
                        })}
                      </select>
                    </label>
                    <label>
                      Prioridade
                      <select name="priority" className={input} defaultValue={t.priority}>
                        {options(priority)}
                      </select>
                    </label>
                    <label>
                      Categoria
                      <select name="category" className={input} defaultValue={t.category}>
                        {options(category)}
                      </select>
                    </label>
                  </div>
                )}
                {mode === 'close' && (
                  <label>
                    Avaliação do atendimento
                    <select className={input} name="rating" defaultValue="" required>
                      <option value="">Selecione</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n} / 5
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block">
                  {mode === 'note'
                    ? 'Nota interna · somente TI e administração'
                    : mode === 'manage'
                      ? 'Mensagem ao solicitante · obrigatória para aguardar ou resolver'
                      : mode === 'reopen' || mode === 'cancel'
                        ? 'Motivo'
                        : mode === 'close'
                          ? 'Comentário sobre a solução'
                          : 'Resposta pública no chamado'}
                  <textarea
                    name="message"
                    rows={3}
                    className={input}
                    required={mode !== 'manage'}
                    maxLength={5000}
                  />
                </label>
                <Upload />
                <button className={btn} disabled={busy}>
                  {busy
                    ? 'Salvando…'
                    : mode === 'reply'
                      ? 'Enviar resposta'
                      : mode === 'manage'
                        ? 'Salvar atendimento'
                        : mode === 'note'
                          ? 'Salvar nota privada'
                          : labels[mode]}
                </button>
              </fieldset>
            </form>
          </div>
          <aside className={box}>
            <span
              className={'inline-block rounded-full px-3 py-1 font-semibold text-xs ' + waiting(t.status)}
            >
              {status[t.status]}
            </span>
            <dl className="space-y-3">
              {[
                ['Solicitante', item.requester],
                ['Setor', item.sector],
                ['Ramal ou contato', t.contact],
                ['Local', t.line_or_location],
                ['Equipamento', t.equipment],
                ['Categoria', category[t.category]],
                ['Prioridade', priority[t.priority]],
                ['Responsável', item.agent_name || 'Sem responsável'],
                ['Abertura', stamp(t.created_at)],
                ['Primeira resposta', stamp(t.first_response_at)],
                ['Prazo de resposta', stamp(t.response_due)],
                ['Prazo de resolução', stamp(t.resolve_due)],
                ['Resolução', stamp(t.resolved_at)],
                ['Encerramento', stamp(t.closed_at)],
              ].map(([k, v]) =>
                v && v !== '—' ? (
                  <div key={k}>
                    <dt className="text-xs text-slate-500">{k}</dt>
                    <dd className="break-words font-medium">{v}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            {active(t) && <Due t={t} />}
          </aside>
        </div>
      )}
    </div>
  );
}
