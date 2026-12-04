import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDownRight, ArrowUpRight, Database, FileDown, Loader2, Mic, MicOff, Minus, Send, Sparkles, Trash2 } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api } from '../../lib/api';
import type { CatalogData } from '../../types';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { scopedQueryFilters } from '../GlobalFilterBar';
import { previousPeriod } from '../../lib/analytics/board';
import { buildIndicatorPack, deleteAiReport, getAiReport, listAiReports, requestAiReport, type AiReportContent, type AiReportRow } from '../../lib/aiReports';

const SUGGESTIONS = [
  'Faça um resumo executivo do período: IROG da fábrica, máquinas melhores e piores e o que mais puxou o resultado para baixo.',
  'Quais foram as maiores perdas do período, por motivo, máquina e operador? O que fazer para reduzir?',
  'Compare este período com o anterior e explique o que mudou na disponibilidade, no desempenho e na qualidade.',
  'Como foi a extrusora 101: produção em kg, kg/h, paradas e ranking dos operadores?',
  'Quais OPs atrasaram ou estão em fila, e qual a carga prevista por máquina?',
];

const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const fmtDateTime = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// Reconhecimento de voz do navegador (Chrome/Edge). Sem tipos no TypeScript padrão.
type SpeechCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
const speechCtor = (): SpeechCtor | null => {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

function exportPdf(row: AiReportRow) {
  const r = row.report as AiReportContent;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = 0;

  doc.setFillColor(15, 37, 68);
  doc.rect(0, 0, W, 62, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(doc.splitTextToSize(r.titulo, W - 2 * M)[0], M, 28);
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Período ${fmtDate(row.period_start)} a ${fmtDate(row.period_end)} · ${row.scope_label || 'Fábrica inteira'} · Gerado em ${fmtDateTime(row.created_at)}`, M, 46);
  y = 84;

  const ensure = (h: number) => {
    if (y + h > H - 40) {
      doc.addPage();
      y = 48;
    }
  };
  const heading = (t: string) => {
    ensure(28);
    doc.setFontSize(11.5);
    doc.setTextColor(15, 37, 68);
    doc.setFont('helvetica', 'bold');
    doc.text(t, M, y);
    doc.setFont('helvetica', 'normal');
    y += 16;
  };
  const para = (t: string, size = 9.5) => {
    doc.setFontSize(size);
    doc.setTextColor(30, 41, 59);
    for (const p of t.split(/\n\s*\n/)) {
      const lines = doc.splitTextToSize(p.trim(), W - 2 * M);
      for (const l of lines) {
        ensure(13);
        doc.text(l, M, y);
        y += 12.5;
      }
      y += 4;
    }
  };

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  for (const l of doc.splitTextToSize(`Pedido: ${row.question}`, W - 2 * M)) {
    doc.text(l, M, y);
    y += 11;
  }
  y += 8;

  heading('Resumo');
  para(r.resumo, 10);
  if (r.destaques.length) {
    ensure(40);
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [['Indicador', 'Valor', 'Comentário']],
      body: r.destaques.map((d) => [d.rotulo, d.valor, d.comentario]),
      styles: { fontSize: 8.5, cellPadding: 4 },
      headStyles: { fillColor: [15, 37, 68] },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }
  for (const s of r.secoes) {
    heading(s.titulo);
    if (s.texto) para(s.texto);
    if (s.colunas.length && s.linhas.length) {
      autoTable(doc, {
        startY: y,
        margin: { left: M, right: M },
        head: [s.colunas],
        body: s.linhas,
        styles: { fontSize: 8, cellPadding: 3.5 },
        headStyles: { fillColor: [15, 37, 68] },
        alternateRowStyles: { fillColor: [248, 250, 252] },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
    }
  }
  if (r.recomendacoes.length) {
    heading('Recomendações');
    para(r.recomendacoes.map((t, i) => `${i + 1}. ${t}`).join('\n\n'));
  }
  if (r.limitacoes.length) {
    heading('Ressalvas sobre os dados');
    para(r.limitacoes.map((t) => `• ${t}`).join('\n\n'), 8.5);
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Relatório gerado por IA (${row.model ?? 'Gemini'}) a partir dos dados do IROG ForteFlex / Iniflex · página ${i} de ${pages}`, M, H - 20);
  }
  doc.save(`relatorio-ia-${(row.period_start ?? '').replaceAll('-', '')}-${row.id.slice(0, 6)}.pdf`);
}

function ReportView({ row }: { row: AiReportRow }) {
  const r = row.report as AiReportContent;
  const [showQueries, setShowQueries] = useState(false);
  return (
    <article className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <header className="bg-[#0f2544] text-white px-5 py-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-lg leading-snug">{r.titulo}</h2>
          <p className="text-xs text-slate-300 mt-1">
            {fmtDate(row.period_start)} a {fmtDate(row.period_end)} · {row.scope_label || 'Fábrica inteira'} · {fmtDateTime(row.created_at)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => exportPdf(row)}
          className="shrink-0 min-h-[36px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <FileDown className="w-4 h-4" /> PDF
        </button>
      </header>

      <div className="p-5 space-y-6">
        <p className="text-xs text-slate-500 italic">“{row.question}”</p>
        <p className="text-[15px] leading-relaxed text-slate-800 font-medium">{r.resumo}</p>

        {r.destaques.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {r.destaques.map((d, i) => {
              const Icon = d.tendencia === 'bom' ? ArrowUpRight : d.tendencia === 'ruim' ? ArrowDownRight : Minus;
              const tone = d.tendencia === 'bom' ? 'text-emerald-700' : d.tendencia === 'ruim' ? 'text-red-700' : 'text-slate-500';
              return (
                <div key={i} className="border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{d.rotulo}</div>
                  <div className="text-xl font-bold font-display text-[#0f2544] flex items-center gap-1">
                    {d.valor} <Icon className={`w-4 h-4 ${tone}`} />
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{d.comentario}</div>
                </div>
              );
            })}
          </div>
        )}

        {r.secoes.map((s, i) => (
          <section key={i} className="space-y-2">
            <h3 className="font-display font-bold text-[#0f2544]">{s.titulo}</h3>
            {s.texto.split(/\n\s*\n/).map((p, j) => (
              <p key={j} className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                {p.trim()}
              </p>
            ))}
            {s.colunas.length > 0 && s.linhas.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      {s.colunas.map((c, k) => (
                        <th key={k} className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {s.linhas.map((l, k) => (
                      <tr key={k}>
                        {l.map((c, m) => (
                          <td key={m} className="px-3 py-1.5 text-slate-700 whitespace-nowrap">
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}

        {r.recomendacoes.length > 0 && (
          <section className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
            <h3 className="font-display font-bold text-emerald-900 mb-2">Recomendações</h3>
            <ol className="list-decimal pl-5 space-y-1 text-sm text-emerald-950">
              {r.recomendacoes.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
          </section>
        )}

        {r.limitacoes.length > 0 && (
          <section className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <h3 className="font-semibold text-amber-900 text-sm mb-1">Ressalvas sobre os dados</h3>
            <ul className="list-disc pl-5 space-y-0.5 text-xs text-amber-900">
              {r.limitacoes.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </section>
        )}

        <footer className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Gerado por IA ({row.model}) com os dados do IROG e do Iniflex. Confira os números antes de decisões importantes.</span>
          {row.queries.length > 0 && (
            <button type="button" onClick={() => setShowQueries((v) => !v)} className="inline-flex items-center gap-1 underline cursor-pointer">
              <Database className="w-3 h-3" /> {showQueries ? 'ocultar' : 'ver'} as {row.queries.length} consultas feitas ao banco
            </button>
          )}
        </footer>
        {showQueries && (
          <ul className="space-y-2">
            {row.queries.map((q, i) => (
              <li key={i} className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-2">
                <div className="text-slate-600 font-medium">
                  {q.motivo} {q.erro ? <span className="text-red-700">— erro: {q.erro}</span> : <span className="text-slate-400">— {q.linhas} linhas</span>}
                </div>
                <pre className="mt-1 whitespace-pre-wrap text-slate-500 font-mono">{q.sql}</pre>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

export function AiReportsView({ catalog }: { catalog: CatalogData }) {
  const { filters: global } = useGlobalFilters();
  const q = useMemo(() => scopedQueryFilters('ai-reports', global), [global]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<AiReportRow | null>(null);
  const [history, setHistory] = useState<AiReportRow[]>([]);
  const [listening, setListening] = useState(false);
  const recRef = useRef<InstanceType<SpeechCtor> | null>(null);
  const baseRef = useRef('');
  const voice = useMemo(() => speechCtor(), []);

  const scopeLabel = useMemo(() => {
    if (q.machineId) return catalog.machines.find((m) => m.id === q.machineId)?.name ?? 'Máquina';
    if (q.lineId) return `Linha ${catalog.lines.find((l) => l.id === q.lineId)?.name ?? ''}`;
    if (q.sectorId) return `Setor ${catalog.sectors.find((s) => s.id === q.sectorId)?.name ?? ''}`;
    return 'Fábrica inteira';
  }, [q, catalog]);

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await listAiReports());
    } catch (err: any) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadHistory();
    return () => recRef.current?.stop();
  }, [loadHistory]);

  const toggleVoice = () => {
    if (!voice) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new voice();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    baseRef.current = question ? `${question.trimEnd()} ` : '';
    rec.onresult = (e) => {
      let finals = '';
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finals += res[0].transcript;
        else interim += res[0].transcript;
      }
      setQuestion(baseRef.current + finals + interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') setError('O navegador bloqueou o microfone. Libere o acesso ao microfone para este site.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setError(`Falha no reconhecimento de voz (${e.error}).`);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setError(null);
    rec.start();
    setListening(true);
  };

  const submit = async () => {
    const pergunta = question.trim();
    if (pergunta.length < 5) {
      setError('Escreva ou dite o que você quer saber.');
      return;
    }
    recRef.current?.stop();
    setError(null);
    setCurrent(null);
    try {
      setBusy('Calculando os indicadores do período…');
      const base = { sectorId: q.sectorId, lineId: q.lineId, machineId: q.machineId, includeDemo: false };
      const prev = previousPeriod(q);
      const [cur, before] = await Promise.all([
        api.getIrogOverview({ ...base, startDate: q.startDate, endDate: q.endDate }),
        api.getIrogOverview({ ...base, ...prev }).catch(() => null),
      ]);
      setBusy('Enviando para a IA…');
      const id = await requestAiReport({
        pergunta,
        periodo: { inicio: q.startDate, fim: q.endDate },
        escopo: scopeLabel,
        indicadores: buildIndicatorPack(cur, before, q),
      });
      const started = Date.now();
      while (Date.now() - started < 8 * 60_000) {
        await new Promise((r) => setTimeout(r, 3000));
        const row = await getAiReport(id);
        if (!row) break;
        if (row.status === 'gerando') {
          const n = row.queries?.length ?? 0;
          setBusy(n ? `A IA está analisando os dados… (${n} consulta${n > 1 ? 's' : ''} ao banco)` : 'A IA está analisando os dados…');
          continue;
        }
        if (row.status === 'erro') throw new Error(row.error_message || 'A IA não conseguiu gerar o relatório.');
        setCurrent(row);
        setQuestion('');
        break;
      }
      if (Date.now() - started >= 8 * 60_000) throw new Error('O relatório demorou demais. Veja no histórico daqui a pouco.');
    } catch (err: any) {
      setError(err.message || 'Erro ao gerar o relatório.');
    } finally {
      setBusy(null);
      loadHistory();
    }
  };

  const remove = async (id: string) => {
    try {
      await deleteAiReport(id);
      if (current?.id === id) setCurrent(null);
      loadHistory();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-teal-600" />
          <h2 className="font-display font-bold text-[#0f2544]">O que você quer saber da fábrica?</h2>
        </div>
        <p className="text-xs text-slate-500">
          Período e escopo vêm da barra de filtros acima: <b>{fmtDate(q.startDate)} a {fmtDate(q.endDate)}</b> · <b>{scopeLabel}</b>. A IA usa os mesmos
          números do IROG e consulta o banco para os detalhes.
        </p>
        <div className="relative">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
            }}
            rows={4}
            disabled={!!busy}
            placeholder="Ex.: Quero um relatório das perdas de novembro por máquina e operador, com o que fazer para reduzir."
            className="w-full rounded-xl border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-100 outline-none p-3 pr-14 text-sm resize-y"
          />
          {voice && (
            <button
              type="button"
              onClick={toggleVoice}
              disabled={!!busy}
              title={listening ? 'Parar de ouvir' : 'Falar o pedido'}
              aria-label={listening ? 'Parar de ouvir' : 'Falar o pedido'}
              className={`absolute right-2 top-2 w-10 h-10 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors ${
                listening ? 'bg-red-600 text-white animate-pulse' : 'bg-slate-100 text-slate-600 hover:bg-teal-50 hover:text-teal-700'
              }`}
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          )}
        </div>
        {listening && <div className="text-xs text-red-700 font-medium">Ouvindo… fale o pedido e toque no microfone para parar.</div>}
        {!voice && <div className="text-xs text-slate-400">Comando de voz disponível no Chrome e no Edge.</div>}

        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!!busy}
              onClick={() => setQuestion(s)}
              className="text-left text-xs px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-200 text-slate-600 cursor-pointer max-w-full truncate"
              title={s}
            >
              {s.length > 70 ? `${s.slice(0, 68)}…` : s}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-slate-400">Ctrl+Enter envia · leva de 30 s a 2 min</span>
          <button
            type="button"
            onClick={submit}
            disabled={!!busy}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Gerar relatório
          </button>
        </div>
      </section>

      {busy && (
        <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-900 inline-flex items-center gap-2 w-full">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" /> {busy}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {current?.report && <ReportView row={current} />}

      <section className="bg-white border border-slate-200 rounded-xl">
        <h3 className="px-5 py-3 border-b border-slate-100 font-display font-bold text-[#0f2544] text-sm">Relatórios anteriores</h3>
        {history.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">Nenhum relatório ainda.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {history.map((h) => (
              <li key={h.id} className="px-5 py-3 flex items-start gap-3">
                <button
                  type="button"
                  disabled={h.status !== 'pronto'}
                  onClick={() => {
                    setCurrent(h);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex-1 min-w-0 text-left cursor-pointer disabled:cursor-default"
                >
                  <div className="text-sm font-medium text-slate-800 truncate">{h.report?.titulo || h.question}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {fmtDateTime(h.created_at)} · {fmtDate(h.period_start)} a {fmtDate(h.period_end)} · {h.scope_label || 'Fábrica inteira'}
                    {h.status === 'gerando' && ' · gerando…'}
                    {h.status === 'erro' && <span className="text-red-700"> · erro: {h.error_message}</span>}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => remove(h.id)}
                  title="Excluir"
                  aria-label="Excluir relatório"
                  className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
