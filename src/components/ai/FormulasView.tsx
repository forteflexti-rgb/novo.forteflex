import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calculator, CheckCircle2, ChevronDown, ChevronUp, Loader2, Mic, MicOff, Save, Sparkles, Target, Archive, X } from 'lucide-react';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { scopedQueryFilters } from '../GlobalFilterBar';
import { useSpeechInput } from './useSpeechInput';
import { AiHistoryList } from './AiHistoryList';
import { ClarifyBox, answeredQuestion } from './ClarifyBox';
import {
  archiveFormula,
  calculateFormula,
  listAiReports,
  listSavedFormulaRequestIds,
  goalStatus,
  listFormulas,
  requestAiReport,
  saveFormula,
  updateFormula,
  waitAiReport,
  type AiReportRow,
  type CustomFormula,
  type FormulaProposal,
  type FormulaResultRow,
} from '../../lib/aiReports';

const SUGGESTIONS = [
  'Percentual de perda sobre a produção em kg de cada máquina. A meta é ficar abaixo de 1,5%.',
  'Quantos kg por dia a fábrica precisa produzir até o fim do mês para fechar 100 toneladas no mês?',
  'Produção média em kg por hora apontada da extrusora 101. Meta de 70 kg/h.',
  'Minutos de parada por máquina no período. Meta de no máximo 300 minutos por máquina.',
  'Total de kg produzidos no período pela fábrica. Meta de 95.000 kg por mês.',
  'Aproveitamento do tempo programado de cada máquina (horas apontadas ÷ horas de turno). Meta de 85%.',
  'Quero a eficiência de cada máquina. Meta de 80%.',
];

const fmtDate = (d: string) => d.split('-').reverse().join('/');
const toNum = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const fmt = (v: number | null, d: number) => (v === null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const parseGoal = (s: string): number | null => {
  const t = s.trim().replace(/\./g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const goalText = (g: number | null) => (g === null ? '' : g.toLocaleString('pt-BR', { maximumFractionDigits: 4 }));

/** Valores da fórmula frente à meta: um número grande, ou uma tabela quando há vários itens. */
function ResultBlock({ rows, unit, decimals, goal, direction }: { rows: FormulaResultRow[]; unit: string; decimals: number; goal: number | null; direction: 'maior' | 'menor' }) {
  const items = rows.map((r) => ({ label: r.rotulo ?? null, value: toNum(r.valor) }));
  if (items.length === 0) return <div className="text-sm text-slate-500">Sem dados no período.</div>;

  if (items.length === 1 && !items[0].label) {
    const v = items[0].value;
    const st = goalStatus(v, goal, direction);
    const pct = st?.attainment === null || st?.attainment === undefined ? null : Math.max(0, Math.min(100, st.attainment));
    return (
      <div className="space-y-2">
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-bold font-display text-[#0f2544]">{fmt(v, decimals)}</span>
          <span className="text-sm text-slate-500">{unit}</span>
        </div>
        {st && (
          <>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full ${st.ok ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct ?? 0}%` }} />
            </div>
            <div className={`text-xs font-medium ${st.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
              {st.ok
                ? `Meta atingida (${direction === 'maior' ? 'mínimo' : 'máximo'} ${fmt(goal, decimals)} ${unit})`
                : `${direction === 'maior' ? 'Faltam' : 'Reduzir'} ${fmt(st.gap, decimals)} ${unit} para a meta de ${fmt(goal, decimals)} ${unit}`}
              {st.attainment !== null && ` · ${fmt(st.attainment, 0)}% da meta`}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto border border-slate-200 rounded-lg">
      <table className="min-w-full text-xs">
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Item</th>
            <th className="px-3 py-2 text-right font-semibold">Valor ({unit})</th>
            {goal !== null && <th className="px-3 py-2 text-left font-semibold">Meta {direction === 'maior' ? '≥' : '≤'} {fmt(goal, decimals)}</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((it, i) => {
            const st = goalStatus(it.value, goal, direction);
            return (
              <tr key={i}>
                <td className="px-3 py-1.5 text-slate-700">{it.label ?? '—'}</td>
                <td className="px-3 py-1.5 text-right font-semibold text-slate-800 tabular-nums">{fmt(it.value, decimals)}</td>
                {goal !== null && (
                  <td className={`px-3 py-1.5 ${st?.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {st ? (st.ok ? 'atingida' : `${direction === 'maior' ? 'faltam' : 'reduzir'} ${fmt(st.gap, decimals)}`) : '—'}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function GoalEditor({ goal, direction, onSave }: { goal: number | null; direction: 'maior' | 'menor'; onSave: (g: number | null, d: 'maior' | 'menor') => void }) {
  const [text, setText] = useState(goalText(goal));
  const [dir, setDir] = useState(direction);
  useEffect(() => {
    setText(goalText(goal));
    setDir(direction);
  }, [goal, direction]);
  const changed = parseGoal(text) !== goal || dir !== direction;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Target className="w-3.5 h-3.5 text-slate-400" />
      <span className="text-slate-500">Meta</span>
      <select value={dir} onChange={(e) => setDir(e.target.value as 'maior' | 'menor')} className="border border-slate-300 rounded-md px-1.5 py-1 bg-white">
        <option value="maior">no mínimo</option>
        <option value="menor">no máximo</option>
      </select>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="sem meta"
        inputMode="decimal"
        className="w-24 border border-slate-300 rounded-md px-2 py-1"
      />
      {changed && (
        <button type="button" onClick={() => onSave(parseGoal(text), dir)} className="px-2 py-1 rounded-md bg-teal-600 text-white font-medium cursor-pointer">
          Salvar meta
        </button>
      )}
    </div>
  );
}

function FormulaCard({ f, period, onChanged, onError }: { f: CustomFormula; period: { startDate: string; endDate: string }; onChanged: () => void; onError: (m: string) => void }) {
  const [rows, setRows] = useState<FormulaResultRow[] | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const goal = toNum(f.goal_value);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setCalcError(null);
    calculateFormula(f.sql, period)
      .then((r) => alive && setRows(r))
      .catch((e) => alive && setCalcError(e.message));
    return () => {
      alive = false;
    };
  }, [f.sql, period]);

  const save = async (g: number | null, d: 'maior' | 'menor') => {
    try {
      await updateFormula(f.id, { goal_value: g, goal_direction: d });
      onChanged();
    } catch (e: any) {
      onError(e.message);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Arquivar o indicador "${f.name}"? Ele sai da tela, mas continua salvo no histórico.`)) return;
    try {
      await archiveFormula(f.id);
      onChanged();
    } catch (e: any) {
      onError(e.message);
    }
  };

  return (
    <article className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col">
      <header className="flex items-start justify-between gap-2">
        <h3 className="font-display font-bold text-[#0f2544] leading-snug">{f.name}</h3>
        <button type="button" onClick={remove} title="Arquivar" aria-label="Arquivar indicador" className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer">
          <Archive className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1">
        {calcError ? (
          <div className="text-xs text-red-700">Não foi possível calcular: {calcError}</div>
        ) : rows === null ? (
          <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
        ) : (
          <ResultBlock rows={rows} unit={f.unit} decimals={f.decimals} goal={goal} direction={f.goal_direction} />
        )}
      </div>

      <GoalEditor goal={goal} direction={f.goal_direction} onSave={save} />

      <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs text-teal-700 font-medium inline-flex items-center gap-1 cursor-pointer self-start">
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} Como é calculado
      </button>
      {open && (
        <div className="text-xs text-slate-600 space-y-2 border-t border-slate-100 pt-2">
          <p>{f.explanation}</p>
          {f.path_to_goal.length > 0 && (
            <div>
              <div className="font-semibold text-slate-700">Caminho para a meta (quando foi criada)</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {f.path_to_goal.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
          {f.notes.length > 0 && (
            <ul className="list-disc pl-4 text-amber-800 space-y-0.5">
              {f.notes.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
          {f.request && <p className="italic text-slate-400">Pedido: “{f.request}”</p>}
          <pre className="whitespace-pre-wrap font-mono text-[10px] bg-slate-50 border border-slate-200 rounded p-2 text-slate-500">{f.sql}</pre>
        </div>
      )}
    </article>
  );
}

function ProposalView({ row, onSaved, onDiscard, onError }: { row: AiReportRow; onSaved: () => void; onDiscard: () => void; onError: (m: string) => void }) {
  const p = row.report as unknown as FormulaProposal;
  const [name, setName] = useState(p.nome);
  const [goal, setGoal] = useState<number | null>(p.meta_sugerida);
  const [dir, setDir] = useState<'maior' | 'menor'>(p.direcao);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await saveFormula({
        name: name.trim() || p.nome,
        request: row.question,
        explanation: p.explicacao,
        sql: p.sql,
        unit: p.unidade,
        decimals: Math.max(0, Math.min(4, Math.round(p.casas_decimais ?? 1))),
        goal_value: goal,
        goal_direction: dir,
        path_to_goal: p.caminho_para_meta,
        notes: p.observacoes,
        ai_report_id: row.id,
      });
      onSaved();
    } catch (e: any) {
      onError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border-2 border-teal-300 rounded-xl overflow-hidden">
      <header className="bg-teal-50 px-5 py-3 flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-teal-900 font-semibold text-sm">
          <Sparkles className="w-4 h-4" /> Fórmula proposta pela IA — confira e salve
        </div>
        <button type="button" onClick={onDiscard} title="Descartar" aria-label="Descartar proposta" className="p-1 rounded-md text-teal-700 hover:bg-teal-100 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="p-5 space-y-4">
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Nome do indicador</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-semibold text-[#0f2544]" />
        </label>

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
            Resultado de {fmtDate(row.period_start ?? '')} a {fmtDate(row.period_end ?? '')}
          </div>
          <ResultBlock rows={p.resultado} unit={p.unidade} decimals={p.casas_decimais ?? 1} goal={goal} direction={dir} />
          <p className="text-sm text-slate-700 mt-2">{p.resultado_comentado}</p>
        </div>

        <GoalEditor
          goal={goal}
          direction={dir}
          onSave={(g, d) => {
            setGoal(g);
            setDir(d);
          }}
        />

        <div className="text-sm text-slate-700">
          <div className="font-semibold text-slate-800">Como é calculado</div>
          <p>{p.explicacao}</p>
        </div>

        {p.caminho_para_meta.length > 0 && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
            <div className="font-semibold text-emerald-900 text-sm mb-1">Caminho para a meta</div>
            <ul className="list-disc pl-5 space-y-0.5 text-sm text-emerald-950">
              {p.caminho_para_meta.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {p.observacoes.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
            {p.observacoes.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onDiscard} className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-sm cursor-pointer">
            Descartar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar como indicador
          </button>
        </div>
      </div>
    </section>
  );
}

export function FormulasView() {
  const { filters: global } = useGlobalFilters();
  const q = useMemo(() => scopedQueryFilters('ai-formulas', global), [global]);
  const period = useMemo(() => ({ startDate: q.startDate, endDate: q.endDate }), [q.startDate, q.endDate]);
  const [formulas, setFormulas] = useState<CustomFormula[] | null>(null);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AiReportRow | null>(null);
  const [history, setHistory] = useState<AiReportRow[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const speech = useSpeechInput(request, setRequest, setError);

  const load = useCallback(async () => {
    try {
      const [f, h, s] = await Promise.all([listFormulas(), listAiReports('formula'), listSavedFormulaRequestIds()]);
      setFormulas(f);
      setHistory(h);
      setSavedIds(s);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (answerTo?: { row: AiReportRow; answer: string }) => {
    const pergunta = answerTo ? answeredQuestion(answerTo.row, answerTo.answer) : request.trim();
    if (pergunta.length < 5) {
      setError('Escreva ou dite o cálculo que você quer.');
      return;
    }
    speech.stop();
    setError(null);
    setNotice(null);
    setProposal(null);
    try {
      setBusy('Enviando o pedido para a IA…');
      const id = await requestAiReport({
        tipo: 'formula',
        anterior: answerTo?.row.id,
        pergunta,
        periodo: { inicio: period.startDate, fim: period.endDate },
        escopo: 'Fábrica inteira',
        indicadores: {},
      });
      const row = await waitAiReport(id, (n) =>
        setBusy(n ? `A IA está montando a fórmula… (${n} consulta${n > 1 ? 's' : ''} ao banco)` : 'A IA está montando a fórmula…'),
      );
      setProposal(row);
    } catch (e: any) {
      setError(e.message || 'Erro ao montar a fórmula.');
    } finally {
      setBusy(null);
      load();
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Calculator className="w-5 h-5 text-teal-600" />
          <h2 className="font-display font-bold text-[#0f2544]">Novo cálculo</h2>
        </div>
        <p className="text-xs text-slate-500">
          Descreva o cálculo e, se quiser, a meta. A IA monta a fórmula com os dados do sistema, testa em <b>{fmtDate(period.startDate)} a {fmtDate(period.endDate)}</b> e mostra
          o caminho para a meta. Salvo, o indicador se recalcula sozinho para o período escolhido na barra de filtros, sem usar a IA.
        </p>
        <div className="relative">
          <textarea
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
            }}
            rows={3}
            disabled={!!busy}
            placeholder="Ex.: Quanto cada operador da extrusora produz por hora? A meta é 70 kg/h."
            className="w-full rounded-xl border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-100 outline-none p-3 pr-14 text-sm resize-y"
          />
          {speech.supported && (
            <button
              type="button"
              onClick={speech.toggle}
              disabled={!!busy}
              title={speech.listening ? 'Parar de ouvir' : 'Falar o cálculo'}
              aria-label={speech.listening ? 'Parar de ouvir' : 'Falar o cálculo'}
              className={`absolute right-2 top-2 w-10 h-10 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors ${
                speech.listening ? 'bg-red-600 text-white animate-pulse' : 'bg-slate-100 text-slate-600 hover:bg-teal-50 hover:text-teal-700'
              }`}
            >
              {speech.listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          )}
        </div>
        {speech.listening && <div className="text-xs text-red-700 font-medium">Ouvindo… fale o cálculo e toque no microfone para parar.</div>}
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!!busy}
              onClick={() => setRequest(s)}
              title={s}
              className="text-left text-xs px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-200 text-slate-600 cursor-pointer max-w-full truncate"
            >
              {s.length > 70 ? `${s.slice(0, 68)}…` : s}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400">Ctrl+Enter envia · leva de 20 s a 2 min</span>
          <button
            type="button"
            onClick={() => submit()}
            disabled={!!busy}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Montar fórmula com IA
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
      {notice && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {proposal?.status === 'pergunta' && (
        <ClarifyBox row={proposal} busy={!!busy} onAnswer={(answer) => submit({ row: proposal, answer })} onCancel={() => setProposal(null)} />
      )}

      {proposal?.status === 'pronto' && proposal.report && (
        <ProposalView
          row={proposal}
          onSaved={() => {
            setProposal(null);
            setRequest('');
            setNotice('Indicador salvo. Ele aparece abaixo e se recalcula para o período escolhido.');
            load();
          }}
          onDiscard={() => setProposal(null)}
          onError={setError}
        />
      )}

      <section className="space-y-3">
        <h2 className="font-display font-bold text-[#0f2544] inline-flex items-center gap-2">
          <Target className="w-5 h-5 text-teal-600" /> Indicadores da empresa
          <span className="text-xs font-normal text-slate-500">
            {fmtDate(period.startDate)} a {fmtDate(period.endDate)}
          </span>
        </h2>
        {formulas === null ? (
          <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
        ) : formulas.length === 0 ? (
          <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-xl p-5">Nenhum indicador salvo ainda. Peça um cálculo acima.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {formulas.map((f) => (
              <FormulaCard key={f.id} f={f} period={period} onChanged={load} onError={setError} />
            ))}
          </div>
        )}
      </section>

      <AiHistoryList
        title="Histórico de cálculos pedidos"
        rows={history}
        onOpen={(h) => {
          setNotice(null);
          setProposal(h);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        badge={(h) => (savedIds.has(h.id) ? 'salvo como indicador' : null)}
      />
    </div>
  );
}
