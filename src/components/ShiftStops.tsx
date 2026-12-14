import React, { useState } from 'react';
import { shiftWindow, shiftStops } from '../lib/mes/shiftStops';
import { readShiftStops } from '../lib/irog/supabaseApi';
import type { Shift } from '../types';

const stamp = (ms: number) =>
  new Date(ms).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });

export function ShiftStops({ machine, date, shifts }: { machine: string; date: string; shifts: Shift[] }) {
  const [id, setId] = useState('');
  const [result, setResult] = useState<
    ReturnType<typeof shiftStops> & { at: number; start: number; end: number }
  >();
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(false);
  const shift = shifts.find((s) => s.id === id);
  async function load() {
    if (!shift) return;
    setLoading(true);
    setError(false);
    setResult(undefined);
    try {
      const { start, end } = shiftWindow(date, shift);
      const rows = await readShiftStops(machine, start, end);
      const at = Date.now();
      setResult({ ...shiftStops(rows, start, end, at), at, start, end });
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="rounded-xl bg-white p-4 border border-slate-200 space-y-3 text-sm">
      <h3 className="font-semibold">Paradas por turno</h3>
      <p className="text-xs text-slate-600">
        Escolha o horário cadastrado para a data de início do turno. Inclui paradas iniciadas antes do turno e
        conta minutos simultâneos uma vez. Esta conferência é separada dos totais diários.
      </p>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Turno para conferência"
          className="max-w-full rounded-lg border border-slate-300 p-2"
          disabled={loading}
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setResult(undefined);
            setError(false);
          }}
        >
          <option value="">Escolher turno</option>
          {shifts
            .filter((s) => s.active)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
              </option>
            ))}
        </select>
        <button
          className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          disabled={loading || !shift}
          onClick={load}
        >
          {loading ? 'Consultando…' : 'Consultar turno'}
        </button>
      </div>
      {error && <p role="alert">Não foi possível conferir o turno. Verifique o horário e a conexão.</p>}
      {result && (
        <div aria-live="polite">
          <p>
            {stamp(result.start)} até {stamp(result.end)} · Consulta em {stamp(result.at)}
          </p>
          {result.at <= result.start ? (
            'O turno ainda não começou.'
          ) : !result.events.length ? (
            'Nenhuma parada com horário válido visível para o turno.'
          ) : (
            <>
              <p className="my-2 font-semibold">
                {result.minutes.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} min de parada registrada{' '}
                {result.at < result.end ? '· parcial' : ''}
              </p>
              {result.events.map((e) => (
                <p key={e.key} className="border-t border-slate-100 py-2">
                  {stamp(e.from)} – {stamp(e.to)} · {e.reason || 'Sem motivo'}{' '}
                  {e.carried ? '· Iniciada antes do turno' : ''} {e.open ? '· Em aberto na origem' : ''}
                </p>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
