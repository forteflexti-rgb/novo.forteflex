import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { machineReview, reviewTotals } from '../lib/analytics/machineReview';
import { lastClosed } from '../lib/irog/extruderHistory';
import type { IrogSourceData } from '../lib/irog/overview';
type Directory = {
  accounts: { id: string; login: string; name: string; code: string | null; erp: string | null }[];
  people: { code: string; name: string }[];
};
type Mine = Pick<IrogSourceData, 'events' | 'orders' | 'orderOperations' | 'resources'> & {
  linked: boolean;
  medians: Record<string, number>;
};
const card = 'bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-slate-800';
const input = 'rounded-lg border border-slate-300 p-2 max-w-full';
const btn = 'bg-teal-800 text-white font-semibold rounded-lg px-4 py-2 disabled:opacity-40';
const fmt = (n: number | null, u = '') =>
  n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + u;
const day = (d: string) => d.split('-').reverse().join('/');
async function read<T>(args: Record<string, string>): Promise<T> {
  if (!supabase) throw Error();
  const { data, error } = await supabase.rpc('my_machine_view', args);
  if (error || !data) throw Error();
  return data;
}
import {PilotStatus101} from './irog/PilotStatus101';
import {matchingAccount} from '../lib/irog/pilotStatus';
export function LinkOperators({onCreate}:{onCreate:(name:string)=>void}) {
  const [list, setList] = useState<Directory>();
  const [id, select] = useState('');
  const [code, choose] = useState('');
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let stop = false;
    read<Directory>({ action: 'list' })
      .then((d) => {
        if (!stop) setList(d);
      })
      .catch(() => {
        if (!stop) setStatus('Falha ao consultar vínculos. Reabra esta página.');
      })
      .finally(() => {
        if (!stop) setBusy(false);
      });
    return () => {
      stop = true;
    };
  }, []);
  const account = list?.accounts.find((a) => a.id === id);
  const person = list?.people.find((p) => p.code === code);
  async function save() {
    if (!account || busy || (!account.code && !person)) return;
    const linked = !!account.code;
    if (
      !window.confirm(
        (linked ? 'Remover o acesso de ' : 'Liberar o histórico individual para ') +
          account.login +
          ' — ' +
          (account.erp || person?.name) +
          ' (' +
          (account.code || code) +
          ')?',
      )
    )
      return;
    setBusy(true);
    try {
      setList(
        await read<Directory>({
          action: linked ? 'detach' : 'attach',
          account: id,
          employee: account.code || code,
        }),
      );
      select('');
      choose('');
      setStatus(linked ? 'Vínculo encerrado.' : 'Vínculo confirmado.');
    } catch {
      setStatus('Não foi possível confirmar a alteração. Reabra a página para conferir os vínculos.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={card}>
      <h2 className="text-xl font-bold">Contas dos operadores</h2>
      <p>
        Confira a identidade com o cadastro da empresa. Cada conta pode consultar o histórico de um único
        código do Iniflex. As alterações ficam registradas.
      </p>
      {list && <PilotStatus101>{({roster})=><>
        <p>Histórico completo da empresa 1 · {list.accounts.length} contas disponíveis. Confira o nome e a matrícula antes de liberar o histórico.</p>
        {!roster?.length && <p>Nenhuma matrícula disponível.</p>}
        {roster?.map(b=>{
          const linked=b.code && list.accounts.find(a=>a.code===b.code);
          const people=list.people.filter(p=>p.code===b.code);
          const name=people[0]?.name;
          const valid=b.code && b.code!=='0' && b.names===1 && people.length===1 && name?.trim();
          const suggested=valid?matchingAccount(name,list.accounts):'';
          return <div key={b.code??'missing'} className="flex flex-wrap justify-between items-center gap-2 border-t pt-2">
            <div><strong>{b.code||'Sem código'} · {valid?name:'Conferir cadastro no Iniflex'}</strong>
              <p>{b.records} apontamentos · último em {day(b.last_day)}</p></div>
            {linked?<span>Vinculada a {linked.login}</span>:valid?<div className="flex gap-3 items-center flex-wrap">
              <span>Pendente</span>
              {list.accounts.some(a=>!a.code) && <button disabled={busy} className={btn} onClick={()=>{
                select(suggested); choose(b.code!); setStatus('Confira a conta e a matrícula '+b.code+' abaixo.');
              }}>{code===b.code?'Selecionada':'Selecionar matrícula'}</button>}
              {!suggested && <button disabled={busy} className="underline text-teal-800" onClick={()=>onCreate(name)}>Cadastrar operador</button>}
            </div>:<span>Requer revisão</span>}
          </div>
        })}
      </>}</PilotStatus101>}
      {list && (
        <div className="flex flex-col items-start gap-3">
          <label>
            Conta do ForteFlex
            <select
              className={'block ' + input}
              value={id}
              disabled={busy}
              onChange={(e) => {
                select(e.target.value);
                if(id) choose('');
                setStatus('');
              }}
            >
              <option value="">Selecione uma conta</option>
              {list.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.login}) · {a.code || 'Sem vínculo'}
                </option>
              ))}
            </select>
          </label>
          {account &&
            (account.code ? (
              <p>
                Vinculado a {account.erp} · {account.code}
              </p>
            ) : (
              <label>
                Operador no Iniflex
                <select
                  className={'block ' + input}
                  disabled={busy}
                  value={code}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Selecione um código</option>
                  {list.people
                    .filter((p) => !list.accounts.some((a) => a.code === p.code))
                    .map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name} · {p.code}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          {account && (
            <button className={btn} disabled={busy || (!account.code && !person)} onClick={save}>
              {account.code ? 'Encerrar vínculo' : 'Confirmar identidade e vincular'}
            </button>
          )}
        </div>
      )}
      <p role="status">{busy ? 'Consultando…' : status}</p>
    </section>
  );
}
export function PersonalProduction() {
  const [end, setEnd] = useState(lastClosed());
  const [data, setData] = useState<Mine>();
  const [error, setError] = useState(false);
  const valid = !!end && end <= lastClosed() && end >= '2000-01-14';
  useEffect(() => {
    let stop = false;
    if (valid)
      read<Mine>({ action: 'mine', until_day: end })
        .then((d) => {
          if (!stop) setData(d);
        })
        .catch(() => {
          if (!stop) setError(true);
        });
    return () => {
      stop = true;
    };
  }, [end, valid]);
  const shift = (days: number) => new Date(Date.parse(end) - days * 86400000).toISOString().slice(0, 10);
  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-bold text-xl">Minha produção</h2>
        <label>
          Último dia encerrado{' '}
          <input
            type="date"
            className={input}
            min="2000-01-14"
            max={lastClosed()}
            value={end}
            onChange={(e) => {
              if (e.target.value !== end) {
                setData(undefined);
                setError(false);
                setEnd(e.target.value);
              }
            }}
          />
        </label>
        {valid && (
          <p>
            De {day(shift(6))} a {day(end)} · comparação com os sete dias anteriores. O atingimento compara a
            produção à meta das OPs nos minutos trabalhados. O IEO também depende de turnos e qualidade.
          </p>
        )}
        {!valid ? (
          <p>Escolha uma data encerrada.</p>
        ) : error ? (
          <p role="alert">Falha na consulta. Confira a conexão e a data.</p>
        ) : !data ? (
          <p>Consultando Iniflex…</p>
        ) : !data.linked ? (
          <p>
            Conta sem vínculo confirmado. Peça à administração para conferir seu código em Contas dos
            operadores.
          </p>
        ) : !data.events.length ? (
          <p>Sem apontamentos pessoais nos dois períodos.</p>
        ) : null}
      </section>
      {valid &&
        data?.linked &&
        data.resources.map((m) => {
          const source = { ...data, products: [], losses: [] };
          const rows = machineReview(source, m.id, shift(6), end, data.medians[m.id]).rows;
          const now = reviewTotals(rows);
          const old = reviewTotals(machineReview(source, m.id, shift(13), shift(7), data.medians[m.id]).rows);
          const metrics: [string, number | null, number | null, string][] = [
            ['Produção', now.kg, old.kg, ' kg'],
            ['Ritmo', now.rate, old.rate, ' kg/h'],
            ['Atingimento', now.attainment, old.attainment, '%'],
            ['Cobertura', now.coverage, old.coverage, '%'],
          ];
          return (
            <section className={card} key={m.id}>
              <h3 className="font-bold">Máquina {m.code}</h3>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {metrics.map(([label, n, b, u]) => (
                  <div key={label} className="bg-teal-50 p-3 rounded-lg">
                    <p>{label}</p>
                    <strong className="block text-xl text-teal-900">{fmt(n, u)}</strong>
                    <small>Anterior · {fmt(b, u)}</small>
                  </div>
                ))}
              </div>
              {now.pending > 0 && (
                <p>Apontamentos excluídos da comparação com a meta por dados incompletos — {now.pending}.</p>
              )}
              {!rows.length ? (
                <p>Sem produção no período atual.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead>
                      <tr>
                        {[
                          'Dia',
                          'OP',
                          'Produção (kg)',
                          'Ritmo (kg/h)',
                          'Meta (kg/h)',
                          'Base ou pendência',
                        ].map((h) => (
                          <th className="p-2" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-t">
                          {[day(r.day), r.op, fmt(r.kg), fmt(r.rate), fmt(r.target), r.issue || r.basis].map(
                            (v, i) => (
                              <td className="p-2" key={i}>
                                {v}
                              </td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
    </div>
  );
}
