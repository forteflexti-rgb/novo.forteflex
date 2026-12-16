import React, { useState, useEffect } from 'react';
import { portfolio } from '../../lib/analytics/board';
import { loadPortfolio } from '../../lib/irog/supabaseApi';
const date = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const field = 'border rounded-lg px-3 py-2 max-w-full bg-white';
export default function Portfolio() {
  const [items, set] = useState<ReturnType<typeof portfolio>>();
  const [filter, select] = useState('all');
  const [term, search] = useState('');
  const [start, from] = useState('');
  const [end, to] = useState('');
  const [version, refresh] = useState(0);
  const [error, fail] = useState(false);
  const [limit, expand] = useState(60);
  useEffect(() => {
    let alive = true;
    set(undefined);
    fail(false);
    loadPortfolio()
      .then((d) => {
        if (alive) set(portfolio(d.orders, d.operations, d.today));
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [version]);
  const base = (items ?? []).filter(
    (o) =>
      (!start || (o.due_date && o.due_date >= start)) &&
      (!end || (o.due_date && o.due_date <= end)) &&
      [o.order_number, o.customer_name || ''].join(' ').toLowerCase().includes(term.trim().toLowerCase()),
  );
  const tabs = [
    ['all', 'OPs', base],
    ['active', 'Em fila ou produção', base.filter((o) => o.open)],
    ['late', 'Prazo vencido', base.filter((o) => o.late)],
    ['unlinked', 'Sem cliente', base.filter((o) => !o.customer_name?.trim())],
    ['nodate', 'Sem prazo', base.filter((o) => !o.due_date)],
  ] as const;
  const rows = tabs.find((t) => t[0] === filter)?.[2] ?? base;
  return (
    <div className="space-y-4 text-sm">
      <section className="space-y-3 p-5 bg-white border rounded-xl">
        <h2 className="font-bold text-lg">Prazos de produção por cliente</h2>
        <p>
          Ordens da API do Iniflex. A data de entrega da OP é comparada com o encerramento da última etapa
          importada. A entrega física e o faturamento dependem de outras fontes.
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          <label>
            Cliente ou OP
            <input
              className={field + ' block'}
              type="search"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label>
            Prazo de
            <input
              type="date"
              className={field + ' block'}
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            Até
            <input
              type="date"
              className={field + ' block'}
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          <button
            className={field}
            onClick={() => {
              from('');
              to('');
              select('all');
              search('');
            }}
          >
            Limpar
          </button>
          <button className="p-2 text-teal-800 font-bold" onClick={() => refresh((v) => v + 1)}>
            Atualizar
          </button>
        </div>
      </section>
      {error ? (
        <p role="alert">Não foi possível consultar a carteira. Confira a conexão e atualize.</p>
      ) : !items ? (
        <p>Consultando Iniflex…</p>
      ) : start && end && start > end ? (
        <p role="alert">Confira as datas do filtro.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            {tabs.map(([key, title, list]) => (
              <button
                aria-pressed={filter === key}
                key={key}
                onClick={() => {
                  select(key);
                  expand(60);
                }}
                className={
                  'p-3 rounded-xl border text-left ' +
                  (filter === key ? 'bg-teal-800 text-white' : 'bg-white')
                }
              >
                {title}
                <b className="block text-xl">{list.length}</b>
              </button>
            ))}
          </div>
          <div className="bg-white rounded-xl overflow-auto border p-3">
            {rows.length === 0 ? (
              <p>Nenhuma OP nesta seleção.</p>
            ) : (
              <table className="w-full whitespace-nowrap text-left text-xs">
                <thead className="bg-slate-100">
                  <tr>
                    {[
                      'OP',
                      'Cliente',
                      'Prazo',
                      'Encerradas',
                      'Situação',
                      'Fim da produção',
                      'Conferência',
                    ].map((h) => (
                      <th className="p-3" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((r, i) => (
                    <tr key={i} className={'border-t ' + (r.late ? 'bg-amber-50' : '')}>
                      {[
                        r.order_number,
                        r.customer_name || 'Não informado',
                        date(r.due_date),
                        r.closed + ' / ' + r.steps,
                        r.stage,
                        date(r.finished),
                        r.timing,
                      ].map((v, j) => (
                        <td key={j} className="p-3">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {rows.length > limit && (
              <button className={field} onClick={() => expand((v) => v + 60)}>
                Exibir mais OPs
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
