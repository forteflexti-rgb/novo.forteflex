import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';

const request = `Assunto — Iniflex | Consumo efetivo e lotes por OP

Solicitamos confirmar se a versão e o contrato da ForteFlex permitem consultar, em modo somente leitura, as requisições, baixas, devoluções e estornos de materiais por OP e lote. Favor indicar o comando oficial no serviço integracao/iniflex/json ou a alternativa documentada e orientar a habilitação no grupo da PINT002 utilizado pelo agente fabrica-01.

Já recebemos componentes em EXP_ORDEM_PRODUCAO_V1. Favor esclarecer o significado e a unidade de quantidade_aplicada e total_aplicado, e se ap_lote em EXP_AP_PRODUCAO_V1 se refere ao produto acabado ou ao insumo. Esse campo veio vazio na amostra consultada.

Precisamos de empresa, OP, etapa, item, lote de origem, lote produzido quando disponível, depósito, quantidade, unidade, tipo de movimento, data e hora, identificador único e referência do estorno. Favor enviar filtros de período, paginação, limites de consulta e exemplo anonimizado de requisição e resposta, sem credenciais. Informar se há licença ou configuração adicional.`;
const fields = {
  etapa: 'Etapa',
  sequencia: 'Seq.',
  item: 'Componente',
  versao: 'Versão',
  deposito: 'Depósito',
  quantidade: 'Qtd. aplicada',
  total: 'Total aplicado',
};
type Row = Record<keyof typeof fields, string | null>;
export function Materials({ allowed }: { allowed: boolean }) {
  const [result, setResult] = useState<{ op: string; rows: Row[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const op = String(new FormData(e.currentTarget).get('op')).trim();
    if (busy || !allowed) return;
    setBusy(true);
    setResult(undefined);
    setError('');
    try {
      if (!supabase) throw Error();
      const { data, error } = await supabase.rpc('componentes_op', { p_op: op });
      if (error || !Array.isArray(data)) throw Error();
      setResult({ op, rows: data });
    } catch {
      setError('Consulta indisponível. Verifique a conexão, a permissão e a OP no Iniflex.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-sm text-slate-700">
      <h3 className="font-bold text-slate-900 text-base">Materiais por ordem de produção</h3>
      <p>
        Composição da OP na empresa 1 do Iniflex. Os valores seguem a unidade original do ERP. A composição
        não comprova baixa de estoque nem identifica o lote consumido.
      </p>
      {allowed ? (
        <>
          <form onSubmit={search} className="flex flex-wrap items-end gap-3">
            <label className="font-medium">
              Número da OP
              <input
                name="op"
                required
                pattern="[0-9]{1,20}"
                inputMode="numeric"
                maxLength={20}
                disabled={busy}
                onChange={() => {
                  setResult(undefined);
                  setError('');
                }}
                className="mt-1 block rounded-lg border px-3 py-2"
              />
            </label>
            <button
              disabled={busy}
              className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-60"
            >
              {busy ? 'Consultando…' : 'Consultar composição'}
            </button>
          </form>
          <div aria-live="polite">
            {error ||
              (result && (
                <>
                  <strong>OP {result.op}</strong>
                  {result.rows.length ? (
                    <div className="overflow-auto mt-2">
                      <table className="w-full text-left text-xs whitespace-nowrap">
                        <thead className="bg-slate-100">
                          <tr>
                            {Object.values(fields).map((label) => (
                              <th className="p-2" key={label}>
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {result.rows.map((row, i) => (
                            <tr key={i} className="border-b">
                              {(Object.keys(fields) as (keyof Row)[]).map((k) => (
                                <td className="p-2" key={k}>
                                  {row[k] ?? '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p>Sem componentes importados para esta OP. Confira o número e a sincronização.</p>
                  )}
                </>
              ))}
          </div>
        </>
      ) : (
        <p>Consulta de composição disponível para administração e diretoria.</p>
      )}
      <details className="rounded-lg bg-slate-50 p-3">
        <summary className="cursor-pointer font-semibold text-blue-800">
          Como liberar o consumo real e os lotes?
        </summary>
        <p className="mt-3">
          Peça ao administrador do Iniflex que confira o grupo de integração na PINT002. Após confirmar o
          comando com a Projedata, a TI precisa integrá-lo e conferir os movimentos de uma OP com o estoque.
        </p>
        <p className="whitespace-pre-wrap my-3 select-text">{request}</p>
        <button
          className="rounded-lg border bg-white px-3 py-2"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(request);
              setFeedback('Texto copiado.');
            } catch {
              setFeedback('Selecione e copie o texto acima.');
            }
          }}
        >
          Copiar solicitação
        </button>{' '}
        <span role="status">{feedback}</span>
      </details>
    </section>
  );
}
