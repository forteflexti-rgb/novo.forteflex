import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { CatalogData, UserProfile } from '../types';
import { isAdminUser } from '../lib/access';
import { todayBrt } from '../lib/periods';

const types = {
  inspection: 'Inspeção',
  nonconformity: 'Não conformidade',
  preventive: 'Preventiva',
  corrective: 'Corretiva',
};
type Kind = keyof typeof types;
type Case = {
  id: string;
  kind: Kind;
  resource_id: string;
  order_number: string | null;
  lot: string | null;
  detail: string;
  due: string | null;
  created_at: string;
  industrial_resolutions: { detail: string; created_at: string } | null;
};
const stamp = (s: string) => new Date(s).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const field = 'border rounded-lg p-2 block w-full mt-1 bg-white text-slate-800';
const box = 'border rounded-xl bg-white p-4 space-y-3';
const button = 'rounded-lg bg-teal-700 px-4 py-2 text-white font-semibold disabled:opacity-50';

export default function IndustrialCases({
  quality,
  catalog,
  user,
}: {
  quality: boolean;
  catalog: CatalogData;
  user: UserProfile;
}) {
  const [rows, setRows] = useState<Case[]>([]);
  const [kind, setKind] = useState<Kind>(quality ? 'inspection' : 'corrective');
  const [status, setStatus] = useState('open');
  const [query, setQuery] = useState('');
  const [machine, setMachine] = useState('');
  const [reload, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const admin = isAdminUser(user);
  const machines = catalog.machines.filter(
    (m) => m.active && (admin || !user.sector_id || m.sector_id === user.sector_id),
  );
  const kinds: Kind[] = quality ? ['inspection', 'nonconformity'] : ['preventive', 'corrective'];
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      if (!supabase) throw Error();
      const result: Case[] = [];
      for (let k = 0; ; k += 500) {
        const { error, data } = await supabase
          .from('industrial_cases')
          .select(
            'id,kind,resource_id,order_number,lot,detail,due,created_at,industrial_resolutions(detail,created_at)',
          )
          .in('kind', kinds)
          .order('created_at', { ascending: false })
          .order('id')
          .range(k, k + 499);
        if (!active) return;
        if (error) throw error;
        result.push(
          ...(data.map((r) => ({
            ...r,
            industrial_resolutions: Array.isArray(r.industrial_resolutions)
              ? (r.industrial_resolutions[0] ?? null)
              : r.industrial_resolutions,
          })) as Case[]),
        );
        if (data.length < 500) break;
      }
      if (active) setRows(result);
    }
    load()
      .catch(() => {
        if (active) setError('Consulta indisponível. Atualize antes de registrar.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [quality, reload]);
  async function save(e: React.FormEvent<HTMLFormElement>, id?: string) {
    e.preventDefault();
    if (!supabase || busy || error) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const get = (k: string) => String(data.get(k) ?? '').trim() || null;
    const detail = get('detail');
    if (!detail || detail.length < 4) {
      setMessage('Informe pelo menos quatro caracteres na descrição.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const { error } = id
        ? await supabase.from('industrial_resolutions').insert({ case_id: id, detail })
        : await supabase
            .from('industrial_cases')
            .insert({
              resource_id: get('resource'),
              kind,
              order_number: get('order'),
              lot: get('lot'),
              due: get('due'),
              detail,
            });
      if (error) throw error;
      form.reset();
      setStatus(id ? 'closed' : 'open');
      setQuery('');
      setMachine('');
      setMessage(id ? 'Encerramento registrado.' : 'Registro criado.');
    } catch {
      setMessage(
        'Gravação não confirmada. Confira a combinação de OP e máquina no Iniflex, a permissão e o histórico antes de repetir.',
      );
    } finally {
      setBusy(false);
      refresh((n) => n + 1);
    }
  }
  const list = rows.filter(
    (r) =>
      (!machine || r.resource_id === machine) &&
      [r.order_number, r.lot, r.detail, r.industrial_resolutions?.detail]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const open = list.filter((r) => !r.industrial_resolutions);
  const today = todayBrt();
  const overdue = (c: Case) => !c.industrial_resolutions && c.due && c.due < today;
  const visible =
    status === 'open'
      ? open
      : status === 'late'
        ? open.filter(overdue)
        : status === 'closed'
          ? list.filter((c) => c.industrial_resolutions)
          : list;
  return (
    <div className="space-y-4 text-sm text-slate-800">
      <section className={box}>
        <h2 className="font-bold text-lg">{quality ? 'Qualidade e lotes' : 'Manutenção industrial'}</h2>
        <p>
          {admin ? 'Ocorrências da equipe.' : 'Seus registros.'} A abertura e o encerramento ficam no
          histórico interno. A OP e os tempos do Iniflex permanecem inalterados.
        </p>
        {user.permissions.can_create_records && (
          <details>
            <summary className="font-semibold text-teal-800 cursor-pointer">Novo registro</summary>
            <form onSubmit={(e) => save(e)} className="space-y-3 mt-3">
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
                <label>
                  Tipo
                  <select className={field} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                    {kinds.map((k) => (
                      <option value={k} key={k}>
                        {types[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Máquina
                  <select required name="resource" className={field}>
                    <option value="">Selecione</option>
                    {machines.map((m) => (
                      <option value={m.id} key={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  OP Iniflex {quality ? '' : '(opcional)'}
                  <input name="order" required={quality} maxLength={80} className={field} />
                </label>
                {quality && (
                  <label>
                    Lote ou bobina (se identificado)
                    <input name="lot" maxLength={100} className={field} />
                  </label>
                )}
                <label>
                  Prazo {kind === 'preventive' ? 'obrigatório' : '(opcional)'}
                  <input type="date" name="due" required={kind === 'preventive'} className={field} />
                </label>
              </div>
              <label className="block">
                {quality ? 'Característica, medição, unidade e resultado' : 'Descrição do serviço ou falha'}
                <textarea name="detail" className={field} required minLength={4} maxLength={1200} />
              </label>
              <button className={button} disabled={busy || loading || !!error}>
                Salvar registro
              </button>
            </form>
          </details>
        )}
        {message && <p role="status">{message}</p>}
      </section>
      <section className={box}>
        <div className="flex gap-3 flex-wrap items-end">
          <label>
            Máquina
            <select value={machine} onChange={(e) => setMachine(e.target.value)} className={field}>
              <option value="">Todas</option>
              {machines.map((m) => (
                <option value={m.id} key={m.id}>
                  {m.code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Situação
            <select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">Em aberto</option>
              <option value="late">Em atraso</option>
              <option value="closed">Encerradas</option>
              <option value="all">Todas</option>
            </select>
          </label>
          <label>
            Pesquisar
            <input
              className={field}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="OP, lote ou descrição"
            />
          </label>
          <button className="p-2 font-semibold text-teal-800" onClick={() => refresh((n) => n + 1)}>
            Atualizar
          </button>
        </div>
        {loading ? (
          <p>Consultando…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : (
          <>
            <p className="font-semibold">
              {open.length} em aberto · {open.filter(overdue).length} em atraso · {list.length - open.length}{' '}
              encerradas
            </p>
            {!visible.length && <p>Nenhuma ocorrência nesta seleção.</p>}
            {visible.map((r) => (
              <article className="space-y-2 border-t pt-3 break-words" key={r.id}>
                <h3 className="font-semibold">
                  {types[r.kind]} · {catalog.machines.find((m) => m.id === r.resource_id)?.name}{' '}
                  {r.order_number && ' · OP ' + r.order_number} {r.lot && ' · Lote ' + r.lot}
                </h3>
                <p className="text-xs">
                  {stamp(r.created_at)} {r.due && ' · Prazo ' + r.due.split('-').reverse().join('/')}{' '}
                  {overdue(r) && <strong className="text-red-700">Em atraso</strong>}
                </p>
                <p>{r.detail}</p>
                {r.industrial_resolutions ? (
                  <p className="text-teal-800">
                    Encerrada em {stamp(r.industrial_resolutions.created_at)} ·{' '}
                    {r.industrial_resolutions.detail}
                  </p>
                ) : (
                  admin && (
                    <details>
                      <summary className="cursor-pointer font-semibold text-teal-800">
                        Registrar solução
                      </summary>
                      <form onSubmit={(e) => save(e, r.id)} className="space-y-2">
                        <textarea
                          required
                          name="detail"
                          aria-label="Solução"
                          minLength={4}
                          maxLength={1200}
                          className={field}
                        />
                        <button disabled={busy} className={button}>
                          Confirmar encerramento
                        </button>
                      </form>
                    </details>
                  )
                )}
              </article>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
