import React, { useState, useEffect } from 'react';
import type { CatalogData } from '../types';
import { supabase } from '../lib/supabase';

type Entry = { start: string; end: string; pause: string };
const blank = (): Entry => ({ start: '', end: '', pause: '' });
const field = 'border rounded-lg p-2 mt-1 block bg-white w-full';
export default function ShiftSetup({ catalog }: { catalog: CatalogData }) {
  const machines = catalog.machines.filter((m) => m.active);
  const [machine, pick] = useState('');
  const [first, setFirst] = useState('');
  const [rows, set] = useState([blank()]);
  const [saved, record] = useState<
    {
      resource_id: string;
      code: string;
      start_time: string;
      end_time: string;
      break_minutes: number;
      valid_from: string;
      valid_to: string | null;
    }[]
  >([]);
  const [busy, lock] = useState(true);
  const [ok, ready] = useState(false);
  const [message, tell] = useState('');
  const [version, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    lock(true);
    ready(false);
    async function load() {
      try {
        if (!supabase) throw Error();
        const { data, error } = await supabase
          .from('operator_shift_schedules')
          .select('resource_id,code,start_time,end_time,break_minutes,valid_from,valid_to')
          .order('valid_from')
          .order('code');
        if (error) throw error;
        if (live) {
          record(data || []);
          ready(true);
        }
      } catch {
        if (live) tell('Falha ao consultar as escalas. Atualize a página.');
      } finally {
        if (live) lock(false);
      }
    }
    load();
    return () => {
      live = false;
    };
  }, [version]);
  const existing = saved.filter((r) => r.resource_id === machine);
  const name = machines.find((m) => m.id === machine)?.code;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || busy || !ok || !machine || existing.length) return;
    if (
      !confirm(
        'Cadastrar a escala diária da máquina ' +
          name +
          ' a partir de ' +
          first.split('-').reverse().join('/') +
          '? Confira com a liderança. A escala afeta o IEO desde essa data.',
      )
    )
      return;
    lock(true);
    try {
      const { error } = await supabase.rpc('register_initial_shifts', {
        machine,
        first_day: first,
        shifts: rows.map((r) => ({ ...r, pause: Number(r.pause) })),
      });
      if (error) {
        tell(error.message);
        return;
      }
      tell('Escala cadastrada. Confira a ficha da máquina no IEO.');
      refresh((v) => v + 1);
    } catch {
      tell('Resposta indisponível. Atualize antes de repetir.');
    } finally {
      lock(false);
    }
  }
  return (
    <section className="bg-white rounded-xl p-5 space-y-4 border text-sm">
      <h2 className="font-bold text-xl">Turnos dos operadores</h2>
      <p>
        Escala diária para calcular o IEO. O calendário da máquina usado no IROG permanece separado. Informe
        os horários reais de Brasília, incluindo o intervalo descontado em minutos. Um horário final anterior
        ao inicial indica término no dia seguinte.
      </p>
      <label className="block max-w-lg">
        Máquina
        <select
          required
          className={field}
          disabled={busy || !ok}
          value={machine}
          onChange={(e) => {
            pick(e.target.value);
            setFirst('');
            set([blank()]);
            tell('');
          }}
        >
          <option value="">Selecione</option>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.code} · {m.name} · {saved.some((r) => r.resource_id === m.id) ? 'Cadastrada' : 'Sem escala'}
            </option>
          ))}
        </select>
      </label>
      {machine &&
        ok &&
        (existing.length ? (
          <div className="space-y-2">
            {existing.map((r) => (
              <p className="p-3 bg-teal-50 rounded-lg" key={r.code + r.valid_from}>
                <b>{r.code}</b> · {r.start_time.slice(0, 5)} a {r.end_time.slice(0, 5)} · intervalo{' '}
                {r.break_minutes} min · {r.valid_from.split('-').reverse().join('/')} até{' '}
                {r.valid_to?.split('-').reverse().join('/') || 'prazo aberto'}
              </p>
            ))}
            <p>Para preservar o histórico, esta tela cadastra somente a primeira escala de cada máquina.</p>
          </div>
        ) : (
          <form onSubmit={save}>
            <fieldset className="space-y-4" disabled={busy}>
              <label className="block max-w-xs">
                Vigente a partir de
                <input
                  type="date"
                  min="2000-01-01"
                  className={field}
                  required
                  value={first}
                  onChange={(e) => setFirst(e.target.value)}
                />
              </label>
              {rows.map((r, i) => (
                <div
                  key={i}
                  className="grid grid-cols-2 lg:grid-cols-5 items-end gap-3 rounded-xl bg-slate-50 p-3"
                >
                  <strong>Turno {i + 1}</strong>
                  {(['start', 'end', 'pause'] as const).map((k) => (
                    <label key={k}>
                      {k === 'start' ? 'Início' : k === 'end' ? 'Fim' : 'Intervalo (min)'}
                      <input
                        className={field}
                        type={k === 'pause' ? 'number' : 'time'}
                        min={k === 'pause' ? 0 : undefined}
                        max={k === 'pause' ? 1439 : undefined}
                        required
                        value={r[k]}
                        onChange={(e) =>
                          set(rows.map((v, j) => (j === i ? { ...v, [k]: e.target.value } : v)))
                        }
                      />
                    </label>
                  ))}
                  {rows.length > 1 && (
                    <button type="button" onClick={() => set(rows.filter((_, j) => j !== i))}>
                      Remover
                    </button>
                  )}
                </div>
              ))}
              <div className="flex gap-4">
                <button type="button" disabled={rows.length >= 8} onClick={() => set([...rows, blank()])}>
                  Adicionar turno
                </button>
                <button className="rounded-lg bg-teal-800 text-white p-3">Confirmar escala</button>
              </div>
            </fieldset>
          </form>
        ))}
      <p role="status">{busy ? 'Consultando…' : message}</p>
    </section>
  );
}
