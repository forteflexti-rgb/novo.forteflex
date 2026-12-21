import React, { useState } from 'react';
import type { IrogFactoryOverview } from '../../types';

const fmt = (n?: number | null, u = '') =>
  n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + u;
const date = (d: string) => d.split('-').reverse().join('/');
export function ExecutiveReview({
  current,
  previous,
  start,
  end,
}: {
  current: IrogFactoryOverview;
  previous: IrogFactoryOverview | null;
  start: string;
  end: string;
}) {
  const [error, fail] = useState(false);
  const [busy, set] = useState(false);
  const head = [
    'Máquina',
    'IROG',
    'Real (kg)',
    'Previsto (kg)',
    'Saldo (kg)',
    'Meta atingida',
    'Variação',
    'Cobertura',
    'A conferir',
  ];
  const rows = current.machines
    .map((m) => {
      const r = m.performanceReview,
        old = previous?.machines.find((p) => p.id === m.id)?.performanceReview;
      const check = !m.balance?.days
        ? ['Sem produção']
        : [
            !r?.stops && 'Paradas',
            (m.balance.loss == null || m.balance.daysWithoutLoss>0) && 'Perdas',
            !!m.balance.pending && 'Vínculos',
            !r?.scheduled && 'Turnos IEO',
            !!r?.pending && 'Metas ou apontamentos',
            !!m.incompleteCount && 'Base IROG',
          ].filter(Boolean);
      const delta =
        r?.attainment != null && old?.attainment != null && !r.pending && !old.pending
          ? r.attainment - old.attainment
          : null;
      return {
        difference: r?.difference,
        check,
        cells: [
          m.code || m.name,
          fmt(m.irogPercent, '%') + (check.length && m.irogPercent != null ? ' *' : ''),
          fmt(r?.covered),
          fmt(r?.planned),
          fmt(r?.difference),
          fmt(r?.attainment, '%'),
          fmt(delta, ' p.p.'),
          fmt(r?.coverage, '%'),
          check.join(' · ') || '—',
        ],
      };
    })
    .sort((a, b) => (a.difference ?? Infinity) - (b.difference ?? Infinity));
  const ready = current.operatorRanking?.filter((o) => o.efficiencyIndexPercent != null).length ?? 0;
  const provisional =
    current.operatorRanking?.filter((o) => o.preview?.efficiencyIndexPercent != null).length ?? 0;
  const first = rows.find((x) => x.difference != null && x.difference < 0);
  const text = first
    ? 'Maior déficit na parcela comparável · Máquina ' +
      first.cells[0] +
      ' · ' +
      fmt(Math.abs(first.difference!), ' kg')
    : rows.some((r) => r.difference != null)
      ? 'Nenhum déficit na parcela comparável'
      : 'Sem metas comparáveis no período';
  const meta =
    'IEO na seleção com escala · ' +
    ready +
    ' confirmado(s) · ' +
    provisional +
    ' parcial(is) · ' +
    ((current.operatorRanking?.length ?? 0) - ready - provisional) +
    ' indisponível(is)';
  const notes =
    'Real e previsto usam apenas OPs com peso, tempo e meta válidos. Cobertura indica a parcela do peso considerada. A variação compara o atingimento com o período anterior quando ambas as bases estão completas. * Confira as pendências antes de interpretar o IROG. Ausência de registro não comprova perda ou parada zero. Cada etapa processa material e os pesos não representam produto acabado.';
  async function pdf() {
    set(true);
    fail(false);
    try {
      const { jsPDF } = await import('jspdf');
      const { default: table } = await import('jspdf-autotable');
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(17);
      doc.text('ForteFlex | Produção e eficiência', 14, 18);
      doc.setFontSize(10);
      doc.text(
        'API Iniflex · ' +
          date(start) +
          ' a ' +
          date(end) +
          ' · IROG da seleção ' +
          fmt(current.factory.irogPercent, '%') +
          (rows.some((r) => r.check.length) ? ' (conferir base)' : ''),
        14,
        27,
      );
      doc.text(text, 14, 35);
      doc.text(meta, 14, 42);
      const lines = doc.splitTextToSize(notes, 263);
      doc.setFontSize(9);
      doc.text(lines, 14, 51);
      table(doc, {
        startY: 55 + lines.length * 4,
        head: [head],
        body: rows.map((r) => r.cells),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [15, 65, 81] },
      });
      doc.save('Diretoria-' + start + '-' + end + '.pdf');
    } catch {
      fail(true);
    } finally {
      set(false);
    }
  }
  return (
    <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="bg-[#0f2544] text-white flex flex-wrap items-center justify-between p-4 gap-3">
        <div>
          <h3 className="font-semibold">{text}</h3>
          <p className="text-xs mt-1 text-teal-100">{meta}</p>
        </div>
        <button
          disabled={busy || !rows.length}
          onClick={pdf}
          className="bg-white text-slate-900 font-semibold px-3 py-2 rounded-lg text-xs"
        >
          {busy ? 'Gerando…' : 'Baixar resumo em PDF'}
        </button>
      </div>
      {error && <p role="alert">Não foi possível gerar o resumo.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-right tabular-nums">
          <thead className="bg-slate-50">
            <tr>
              {head.map((h) => (
                <th className="p-3 whitespace-nowrap" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ cells, difference }, i) => (
              <tr key={i} className="border-t">
                {cells.map((c, j) => (
                  <td
                    key={j}
                    className={
                      'p-3 ' +
                      (j === 8
                        ? 'text-left text-amber-900 min-w-40'
                        : j === 4 && difference != null && difference < 0
                          ? 'text-red-700 font-bold'
                          : 'whitespace-nowrap')
                    }
                  >
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-600 p-4">{notes}</p>
    </section>
  );
}
