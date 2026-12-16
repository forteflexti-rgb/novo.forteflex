import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
type Scenario = {
  horizon: number;
  factor: number;
  priority: string | null;
  resource_id: string | null;
  first_day: number;
  last_day: number;
};
type Saved = Scenario & { id: string; created_at: string; title: string };
export default function SharedScenarios({
  scenario,
  apply,
}: {
  scenario: Scenario;
  apply: (value: Scenario) => boolean;
}) {
  const { user } = useAuth();
  const [list, setList] = useState<Saved[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [seq, refresh] = useState(0);
  const write = !!user && ['admin', 'ti', 'industrial_manager'].includes(user.role);
  const read = write || user?.role === 'director';
  useEffect(() => {
    if (!read || !supabase) return;
    let active = true;
    void supabase
      .from('aps_scenarios')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(40)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage('Não foi possível consultar os cenários.');
        else setList(data);
      });
    return () => {
      active = false;
    };
  }, [read, seq]);
  if (!read) return null;
  async function save() {
    if (!title.trim() || !supabase || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('aps_scenarios').insert({ ...scenario, title: title.trim() });
      if (error) throw error;
      setTitle('');
      setMessage('Parâmetros salvos.');
      refresh((v) => v + 1);
    } catch {
      setMessage('Não foi possível salvar os parâmetros. Confira o histórico antes de repetir.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-4 text-sm border-t pt-3">
      <summary className="text-teal-800 font-semibold cursor-pointer">Cenários compartilhados</summary>
      <p className="my-3">
        Os parâmetros são reaplicados à fila atual. Os dias de parada contam a partir de hoje. As previsões
        podem mudar a cada consulta.
      </p>
      <div className="flex items-center gap-3 flex-wrap">
        {write && (
          <>
            <input
              className="p-2 border rounded-md"
              placeholder="Nome do cenário"
              maxLength={80}
              aria-label="Nome do cenário"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button
              disabled={busy || !title.trim()}
              className="p-2 bg-teal-700 text-white rounded-lg disabled:opacity-50"
              onClick={save}
            >
              Salvar parâmetros
            </button>
          </>
        )}
        <button
          onClick={() => {
            setMessage('');
            refresh((v) => v + 1);
          }}
        >
          Atualizar lista
        </button>
      </div>
      {message && (
        <p role="status" className="my-2">
          {message}
        </p>
      )}
      <div className="max-h-60 overflow-y-auto mt-2">
        {list.map((r) => (
          <button
            key={r.id}
            className="w-full border-t text-left p-2 hover:bg-teal-50"
            onClick={() =>
              setMessage(
                apply(r)
                  ? 'Parâmetros aplicados à fila atual.'
                  : 'Máquina ou OP indisponível. O cenário foi mantido.',
              )
            }
          >
            <strong>{r.title}</strong> · {r.horizon} dias · {Math.round(r.factor * 100)}% ·{' '}
            {new Date(r.created_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
          </button>
        ))}
      </div>
    </details>
  );
}
