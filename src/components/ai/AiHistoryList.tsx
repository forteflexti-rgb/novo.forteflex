import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, HelpCircle, History, Search, XCircle } from 'lucide-react';
import type { AiReportRow } from '../../lib/aiReports';

const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const fmtDateTime = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Histórico permanente dos pedidos à IA (não pode ser apagado): quem pediu, quando, o pedido,
 * a situação e o resultado. Administração, TI e diretoria veem os pedidos de todos.
 */
export function AiHistoryList({
  title,
  rows,
  onOpen,
  badge,
}: {
  title: string;
  rows: AiReportRow[];
  onOpen: (row: AiReportRow) => void;
  /** Etiqueta extra por linha (ex.: "salvo como indicador"). */
  badge?: (row: AiReportRow) => string | null;
}) {
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return rows;
    return rows.filter((r) =>
      [r.question, r.report?.titulo, r.report?.nome, r.profiles?.full_name, r.error_message].some((t) => (t ?? '').toLowerCase().includes(f)),
    );
  }, [rows, filter]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <header className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-[#0f2544] text-sm inline-flex items-center gap-2">
            <History className="w-4 h-4 text-teal-600" /> {title}
          </h3>
          <p className="text-[11px] text-slate-500">Todo pedido fica salvo para verificação, com quem pediu, quando e o resultado. O histórico não pode ser apagado.</p>
        </div>
        <label className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Buscar no histórico"
            className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
          />
        </label>
      </header>
      {shown.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">{rows.length === 0 ? 'Nenhum pedido ainda.' : 'Nada encontrado.'}</p>
      ) : (
        <ul className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
          {shown.map((h) => {
            const extra = badge?.(h);
            const title = h.report?.titulo || h.report?.nome;
            return (
              <li key={h.id}>
                <button
                  type="button"
                  disabled={h.status !== 'pronto' && h.status !== 'pergunta'}
                  onClick={() => onOpen(h)}
                  className="w-full px-5 py-3 flex items-start gap-3 text-left hover:bg-slate-50 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
                >
                  {h.status === 'pronto' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : h.status === 'pergunta' ? (
                    <HelpCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : h.status === 'erro' ? (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    {title && <div className="text-sm font-semibold text-slate-800">{title}</div>}
                    <div className={`text-sm ${title ? 'text-slate-500' : 'text-slate-800 font-medium'} line-clamp-2`}>“{h.question}”</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <b className="text-slate-600">{h.profiles?.full_name ?? 'usuário'}</b> · {fmtDateTime(h.created_at)} · período {fmtDate(h.period_start)} a{' '}
                      {fmtDate(h.period_end)}
                      {h.scope_label && h.scope_label !== 'Fábrica inteira' ? ` · ${h.scope_label}` : ''}
                      {h.status === 'gerando' && ' · gerando…'}
                      {h.status === 'pergunta' && <span className="text-amber-700"> · a IA perguntou: {h.report?.pergunta}</span>}
                      {h.status === 'erro' && <span className="text-red-700"> · não concluído: {h.error_message}</span>}
                      {extra && <span className="ml-1 rounded-full bg-teal-50 border border-teal-200 px-1.5 text-teal-800">{extra}</span>}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
