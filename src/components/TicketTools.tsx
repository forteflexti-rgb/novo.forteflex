import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { active, late, stamp, type Ticket } from '../lib/tickets';
type Solution = { ticket_id: string; protocol: string; subject: string; answer: string; finished: string };
export const urgent = (t: Ticket) => active(t) && (late(t) || t.priority === 'critical');
export default function TicketTools({
  tickets,
  go,
  attention,
  configured,
}: {
  tickets: Ticket[];
  go: (id: string) => void;
  attention: () => void;
  configured: number;
}) {
  const [query, change] = useState('');
  const [answers, show] = useState<Solution[]>();
  const [busy, set] = useState(false);
  const [error, fail] = useState(false);
  const [asset, pick] = useState('');
  const assets = Array.from(new Set(tickets.map((t) => t.equipment?.trim() || '').filter(Boolean))).sort(
    (a, b) => a.localeCompare(b, 'pt-BR'),
  );
  const history = asset ? tickets.filter((t) => t.equipment?.trim() === asset) : [];
  const escalation = tickets.filter(urgent);
  async function search(e: React.FormEvent) {
    e.preventDefault();
    set(true);
    fail(false);
    show(undefined);
    try {
      if (!supabase) throw Error();
      const { data, error } = await supabase.rpc('search_ti_solutions', { term: query.trim() });
      if (error || !Array.isArray(data)) throw Error();
      show(data);
    } catch {
      fail(true);
    } finally {
      set(false);
    }
  }
  return (
    <div className="space-y-3 text-sm">
      {escalation.length > 0 && (
        <button
          onClick={attention}
          className="text-left w-full p-3 bg-red-50 text-red-900 border rounded-xl font-semibold"
        >
          Atenção da TI · {escalation.length} chamado(s) críticos ou atrasados ·{' '}
          {escalation.filter((t) => !t.assigned_to_id).length} sem responsável · Ver fila
        </button>
      )}
      <div className="grid md:grid-cols-2 gap-3 items-start">
        <details className="rounded-xl border bg-white p-4">
          <summary className="cursor-pointer font-bold">Soluções confirmadas</summary>
          <p className="text-xs my-2">
            Até 50 chamados encerrados, dos mais recentes aos mais antigos. Uso interno da TI.
          </p>
          <form onSubmit={search} className="flex flex-wrap gap-2">
            <input
              className="rounded-lg p-2 border flex-1 min-w-0"
              aria-label="Buscar solução"
              placeholder="Assunto, equipamento ou solução"
              value={query}
              maxLength={150}
              disabled={busy}
              onChange={(e) => {
                change(e.target.value);
                show(undefined);
              }}
            />
            <button disabled={busy} className="rounded-lg p-2 bg-teal-800 text-white">
              {busy ? 'Buscando…' : 'Pesquisar'}
            </button>
          </form>
          {error && <p role="alert">Consulta indisponível. Tente novamente.</p>}
          {answers?.length === 0 && <p className="mt-3">Nenhuma solução confirmada encontrada.</p>}
          <div className="max-h-80 overflow-auto">
            {answers?.map((x) => (
              <article key={x.ticket_id} className="border-t py-3 mt-2">
                <button
                  className="font-semibold text-teal-800 underline text-left"
                  onClick={() => go(x.ticket_id)}
                >
                  {x.protocol} · {x.subject}
                </button>
                <p className="text-xs">{stamp(x.finished)}</p>
                <p className="whitespace-pre-wrap break-words mt-1">{x.answer}</p>
              </article>
            ))}
          </div>
        </details>
        <details className="rounded-xl border bg-white p-4">
          <summary className="cursor-pointer font-bold">Histórico por equipamento</summary>
          <select
            aria-label="Equipamento"
            value={asset}
            onChange={(e) => pick(e.target.value)}
            className="border p-2 rounded-lg mt-3 max-w-full"
          >
            <option value="">
              {assets.length ? 'Selecione um equipamento' : 'Sem equipamento informado nos chamados'}
            </option>
            {assets.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          {asset && (
            <div className="mt-3 overflow-auto max-h-80">
              <p>
                {history.length} chamados · {history.filter(active).length} ativos
              </p>
              {history.map((t) => (
                <button
                  className="block w-full text-left border-t py-2 text-teal-800"
                  key={t.id}
                  onClick={() => go(t.id)}
                >
                  {t.ticket_number} · {t.title}
                  <span className="block text-xs">
                    {t.sector} · {stamp(t.created_at)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </details>
      </div>
      {configured === 0 && (
        <p className="text-xs text-slate-600">
          A administração ainda não definiu prazos por prioridade. A fila de atenção identifica os chamados
          críticos.
        </p>
      )}
    </div>
  );
}
