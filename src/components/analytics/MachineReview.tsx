import React, { useEffect, useMemo, useState } from 'react';
import type { CatalogData } from '../../types';
import type { IrogSourceData } from '../../lib/irog/overview';
import { loadMachineReview } from '../../lib/irog/supabaseApi';
import { machineReview, reviewTotals, progression } from '../../lib/analytics/machineReview';
import { lastClosed } from '../../lib/irog/extruderHistory';
import { previousPeriod } from '../../lib/analytics/board';

const fmt = (v: number | null, u = '') =>
  v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + u;
const date = (d: string) => d.split('-').reverse().join('/');
const field = 'block rounded-lg border border-slate-300 bg-white p-2 mt-1 max-w-full';
const box = 'rounded-xl bg-white border border-slate-200 p-4 space-y-3';
export default function MachineReview({ catalog }: { catalog: CatalogData }) {
  const machines = catalog.machines.filter((m) => m.active).sort((a, b) => a.code.localeCompare(b.code));
  const [id, setId] = useState(machines[0]?.id ?? '');
  const [end, setEnd] = useState(lastClosed());
  const [days, setDays] = useState(7);
  const [person, setPerson] = useState('');
  const [product, setProduct] = useState('');
  const [op, setOp] = useState('');
  const [reload, refresh] = useState(0);
  const [error, setError] = useState('');
  const [pdfError, setPdfError] = useState(false);
  const [data, setData] = useState<{ key: string; source: IrogSourceData }>();
  const key = JSON.stringify([id, end, days, reload]);
  const valid = !!id && end >= '2000-01-01' && end <= lastClosed() && Number.isFinite(Date.parse(end));
  const start = valid ? new Date(Date.parse(end) - (days - 1) * 86400000).toISOString().slice(0, 10) : '';
  const prev = valid ? previousPeriod({ startDate: start, endDate: end }) : null;
  const source = data?.key === key ? data.source : null;
  useEffect(() => {
    let alive = true;
    setError('');
    setPdfError(false);
    setPerson('');
    setOp('');
    setProduct('');
    if (valid && prev)
      loadMachineReview(id, prev.startDate, end)
        .then((source) => {
          if (alive) setData({ key, source });
        })
        .catch(() => {
          if (alive) setError('Falha ao consultar a máquina. Confira o acesso e tente novamente.');
        });
    return () => {
      alive = false;
    };
  }, [key]);
  const result = useMemo(
    () =>
      source && prev
        ? {
            now: machineReview(source, id, start, end),
            before: machineReview(source, id, prev.startDate, prev.endDate),
          }
        : null,
    [source, id, start, end],
  );
  const machine = machines.find((m) => m.id === id);
  const current = result?.now;
  const people = Array.from(new Set(current?.rows.map((r) => r.person))).sort();
  type Row = ReturnType<typeof machineReview>['rows'][number];
  const products = new Map(current?.rows.filter((r) => r.productId).map((r) => [r.productId, r.product]));
  const match = (r: Row) =>
    (!product || r.productId === product) &&
    (!person || r.person === person) &&
    (!op.trim() || r.op === op.trim());
  const rows = current?.rows.filter(match) ?? [];
  const total = reviewTotals(rows),
    old = reviewTotals(result?.before.rows.filter(match) ?? []);
  const partial = current?.report || result?.before.report;
  const change = partial || total.kg == null || old.kg == null ? null : total.kg - old.kg;
  const comparisons = progression(rows, result?.before.rows.filter(match) ?? [], !!partial);
  const columns = [
    'Operador',
    'Produto',
    'Atual (kg/h)',
    'Meta atingida',
    'Anterior',
    'Variação',
    'Déficit (kg)',
    'Conferência',
  ];
  const matrix = comparisons.map((r) => [
    r.person,
    r.product,
    fmt(r.now.rate),
    fmt(r.now.attainment, '%'),
    fmt(r.before.attainment, '%'),
    fmt(r.delta, ' p.p.'),
    fmt(r.gap),
    r.advice,
  ]);
  const cards = [
    ['Produção', fmt(total.kg, ' kg')],
    ['Variação', fmt(change, ' kg')],
    ['Ritmo', fmt(total.rate, ' kg/h')],
    ['Meta atingida', fmt(total.attainment, '%')],
    ['Cobertura', fmt(total.coverage, '%')],
  ];
  const issues = new Map<string, { count: number; ops: Set<string> }>();
  for (const row of rows) {
    if (!row.issue) continue;
    const group = issues.get(row.issue) ?? { count: 0, ops: new Set<string>() };
    group.count++;
    group.ops.add(row.op);
    issues.set(row.issue, group);
  }
  const comparison =
    total.planned == null
      ? 'Sem base válida para comparar a produção com a meta.'
      : 'Na parcela comparável, foram produzidos ' +
        fmt(total.covered, ' kg') +
        ' de ' +
        fmt(total.planned, ' kg') +
        ' previstos para os minutos trabalhados. Diferença de ' +
        fmt(total.difference, ' kg') +
        '.';
  const heads = [
    'Dia',
    'OP',
    'Operador',
    'Produto',
    'kg',
    'Min',
    'kg/h',
    'Meta kg/h',
    'Previsto kg',
    'Base ou pendência',
  ];
  const body = rows.map((r) => [
    date(r.day),
    r.op,
    r.person,
    r.product,
    fmt(r.kg),
    fmt(r.minutes),
    fmt(r.rate),
    fmt(r.target),
    fmt(r.expected),
    r.issue ?? r.basis,
  ]);
  const summary = people
    .map((name) => [name, reviewTotals(rows.filter((r) => r.person === name))] as const)
    .filter(([, v]) => v.kg != null);
  const daily = Array.from(new Set(rows.map((r) => r.day)))
    .sort()
    .map((day) => {
      const v = reviewTotals(rows.filter((r) => r.day === day));
      return { day, ...v };
    });
  const peak = Math.max(1, ...daily.map((v) => v.kg ?? 0));
  const caption = 'Máquina ' + machine?.code + ' · ' + date(start) + ' a ' + date(end);
  const notes = [
    'API Iniflex · ' +
      (person || 'Todos os operadores') +
      ' · ' +
      (op.trim() ? 'OP ' + op.trim() : 'Todas as OPs'),
    product ? 'Produto · ' + products.get(product) : '',
    prev ? 'Período anterior de ' + date(prev.startDate) + ' a ' + date(prev.endDate) : '',
    partial ? 'Período parcial. Dias com relatório ficam fora da ficha e a variação foi suspensa.' : '',
    comparison,
    'Evolução por produto em pontos percentuais de atingimento. Sem variação quando faltam dados comparáveis. O déficit representa a diferença para a meta na parcela válida, sem atribuição de causa.',
    total.pending +
      ' registro(s) excluído(s) da comparação. O ritmo usa minutos por operador, com rateio entre OPs simultâneas.',
    'Indicadores de produção por nome registrado. O IEO exige turnos próprios e perdas confirmadas.',
    !person && !product && !op.trim() && current
      ? 'Perdas da máquina · ' +
        (current.balance.records
          ? fmt(current.balance.loss, ' kg') + ' · ' + fmt(current.balance.lossPerTon, ' kg/t')
          : 'sem registro') +
        ' · ' +
        current.balance.pending +
        ' lançamento(s) sem operador confirmado.'
      : '',
  ].filter(Boolean);
  async function download() {
    try {
      const { jsPDF } = await import('jspdf');
      const { default: table } = await import('jspdf-autotable');
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(15);
      doc.text(caption, 12, 14);
      doc.setFontSize(9);
      const lines = doc.splitTextToSize(notes.join('\n'), 270);
      doc.text(lines, 12, 22);
      table(doc, {
        startY: 25 + lines.length * 4,
        head: [cards.map((c) => c[0])],
        body: [cards.map((c) => c[1])],
      });
      table(doc, {
        head: [['Dia', 'Produção kg', 'Ritmo kg/h', 'Atingimento %', 'Cobertura %']],
        body: daily.map((v) => [date(v.day), fmt(v.kg), fmt(v.rate), fmt(v.attainment), fmt(v.coverage)]),
      });
      if (matrix.length) table(doc, { head: [columns], body: matrix, styles: { fontSize: 8 } });
      table(doc, { head: [heads], body, styles: { fontSize: 8 }, headStyles: { fillColor: [13, 105, 94] } });
      doc.save('maquina-' + machine?.code + '-' + end + '.pdf');
    } catch {
      setPdfError(true);
    }
  }
  return (
    <div className="space-y-4 text-sm text-slate-800">
      <section className={box}>
        <h2 className="text-lg font-semibold">Desempenho por máquina</h2>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="max-w-full">
            Máquina
            <select className={field} value={id} onChange={(e) => setId(e.target.value)}>
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name.startsWith(m.code) ? m.name : m.code + ' · ' + m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Período
            <select className={field} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 7, 14, 30, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} dia{d > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Último dia fechado
            <input
              className={field}
              type="date"
              value={end}
              max={lastClosed()}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <button className="p-2 font-semibold text-teal-800" onClick={() => refresh((v) => v + 1)}>
            Atualizar
          </button>
        </div>
        {current && (
          <div className="flex flex-wrap gap-3 items-end">
            <label className="max-w-full">
              Operador
              <select className={field} value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Todos</option>
                {people.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="max-w-full">
              Produto
              <select className={field} value={product} onChange={(e) => setProduct(e.target.value)}>
                <option value="">Todos os produtos</option>
                {[...products].map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ordem de produção
              <input
                className={field}
                placeholder="Número exato"
                value={op}
                onChange={(e) => setOp(e.target.value)}
              />
            </label>
            <button
              disabled={!rows.length}
              onClick={download}
              className="bg-teal-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-40"
            >
              Baixar PDF
            </button>
          </div>
        )}
        {pdfError && <p role="alert">Falha ao gerar PDF.</p>}
      </section>
      {!valid ? (
        <p>Selecione uma máquina e um dia já encerrado.</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !current ? (
        <p>Consultando Iniflex…</p>
      ) : (
        <>
          <section className={box}>
            <h3 className="font-bold">{caption}</h3>
            <div className="grid grid-cols-2 xl:grid-cols-5 gap-2">
              {cards.map(([label, value]) => (
                <div key={label} className="bg-teal-50 rounded-lg p-3">
                  <div className="text-xs">{label}</div>
                  <div className="font-bold text-lg text-teal-900">{value}</div>
                </div>
              ))}
            </div>
            {notes.map((t) => (
              <p key={t} className="text-xs">
                {t}
              </p>
            ))}
          </section>
          {issues.size > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3 text-sm text-amber-950">
              <h3 className="font-bold">Pendências para conferir no Iniflex</h3>
              <p>
                Selecione uma OP para conferir os apontamentos. Dados incompletos não indicam baixo
                desempenho.
              </p>
              {Array.from(issues, ([reason, group]) => (
                <div key={reason} className="flex gap-2 items-center flex-wrap">
                  <strong>
                    {reason} ({group.count})
                  </strong>
                  {Array.from(group.ops, (number) => (
                    <button
                      type="button"
                      key={number}
                      onClick={() => setOp(number)}
                      className="rounded-md bg-white border border-amber-300 px-2 py-1 hover:underline"
                    >
                      {number === 'Sem OP' ? number : 'OP ' + number}
                    </button>
                  ))}
                </div>
              ))}
              {op && (
                <button type="button" className="underline" onClick={() => setOp('')}>
                  Limpar filtro de OP
                </button>
              )}
            </section>
          )}
          {comparisons.length > 0 && (
            <section className={box}>
              <h3 className="font-bold">Evolução por operador e produto</h3>
              <p className="text-xs text-slate-600">
                Mesma máquina e mesmo produto. Selecione uma linha para conferir as ordens. Uma diferença de
                produção pode refletir condições do processo.
              </p>
              {(person || product || op) && (
                <button
                  className="text-teal-800 underline"
                  onClick={() => {
                    setPerson('');
                    setProduct('');
                    setOp('');
                  }}
                >
                  Ver todos os operadores e produtos
                </button>
              )}
              <div className="overflow-auto max-h-96">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className="p-2">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.map((line, i) => (
                      <tr
                        key={JSON.stringify([line[0], comparisons[i].productId])}
                        className="border-t hover:bg-teal-50"
                      >
                        {line.map((cell, j) => (
                          <td key={j} className="p-2">
                            {j === 0 ? (
                              <button
                                className="underline font-bold text-teal-800"
                                onClick={() => {
                                  setPerson(comparisons[i].person);
                                  setProduct(comparisons[i].productId);
                                }}
                              >
                                {cell}
                              </button>
                            ) : (
                              cell
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {daily.length > 0 && (
            <section className={box}>
              <h3 className="font-bold">Evolução nos dias com produção</h3>
              <div className="overflow-auto max-h-80 space-y-2">
                {daily.map((v) => (
                  <div
                    key={v.day}
                    className="grid grid-cols-[5rem_1fr_6rem] sm:grid-cols-[6rem_1fr_7rem_7rem_7rem] gap-2 items-center text-xs tabular-nums"
                  >
                    <span>{date(v.day)}</span>
                    <div className="h-3 rounded bg-slate-100">
                      <div
                        className="h-3 rounded bg-teal-600"
                        style={{ width: (100 * (v.kg ?? 0)) / peak + '%' }}
                      />
                    </div>
                    <span className="text-right font-semibold">{fmt(v.kg, ' kg')}</span>
                    <span className="hidden sm:block text-right">{fmt(v.rate, ' kg/h')}</span>
                    <span className="hidden sm:block text-right">{fmt(v.attainment, '% da meta')}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {!person && summary.length > 0 && (
            <section className={box}>
              <h3 className="font-bold">Comparar operadores</h3>
              {summary.map(([name, v]) => (
                <button
                  key={name}
                  className="w-full flex flex-wrap justify-between text-left gap-2 border-t py-2 hover:text-teal-700"
                  onClick={() => setPerson(name)}
                >
                  <strong>{name}</strong>
                  <span>
                    {fmt(v.kg, ' kg')} · {fmt(v.rate, ' kg/h')} · {fmt(v.attainment, '%')} da meta · cobertura{' '}
                    {fmt(v.coverage, '%')}
                  </span>
                </button>
              ))}
            </section>
          )}
          <section className={box}>
            <h3 className="font-bold">Apontamentos por ordem e produto</h3>
            {!rows.length ? (
              <p>Nenhum apontamento da API nesta seleção.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="text-xs whitespace-nowrap w-full text-left">
                  <thead>
                    <tr>
                      {heads.map((h) => (
                        <th className="p-2 bg-slate-100" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {body.map((cells, i) => (
                      <tr className="border-t" key={rows[i].id}>
                        {cells.map((v, j) => (
                          <td className="p-2" key={j}>
                            {v}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
