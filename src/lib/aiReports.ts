/**
 * Relatórios com IA: monta o pacote de indicadores (os mesmos números das telas do IROG),
 * chama a Edge Function relatorio-ia e lê o histórico em ai_reports.
 */
import { supabase } from './supabase';
import type { IrogEntityMetrics, IrogFactoryOverview } from '../types';

export interface AiReportHighlight {
  rotulo: string;
  valor: string;
  comentario: string;
  tendencia: 'bom' | 'ruim' | 'neutro';
}

export interface AiReportSection {
  titulo: string;
  texto: string;
  colunas: string[];
  linhas: string[][];
}

export interface AiReportContent {
  titulo: string;
  resumo: string;
  destaques: AiReportHighlight[];
  secoes: AiReportSection[];
  recomendacoes: string[];
  limitacoes: string[];
}

export interface FormulaProposal {
  nome: string;
  explicacao: string;
  sql: string;
  unidade: string;
  casas_decimais: number;
  meta_sugerida: number | null;
  direcao: 'maior' | 'menor';
  resultado_comentado: string;
  caminho_para_meta: string[];
  observacoes: string[];
  resultado: FormulaResultRow[];
}

export interface FormulaResultRow {
  valor: number | string | null;
  rotulo?: string | null;
}

export interface CustomFormula {
  id: string;
  name: string;
  request: string | null;
  explanation: string;
  sql: string;
  unit: string;
  decimals: number;
  goal_value: number | null;
  goal_direction: 'maior' | 'menor';
  path_to_goal: string[];
  notes: string[];
  sort_order: number;
  active: boolean;
  ai_report_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface AiClarification {
  pergunta: string;
  opcoes: string[];
  motivo: string;
}

export interface AiReportRow {
  id: string;
  kind: 'relatorio' | 'formula';
  question: string;
  period_start: string | null;
  period_end: string | null;
  scope_label: string | null;
  /** "pergunta": a IA ficou em dúvida e perguntou antes de calcular (report.pergunta / report.opcoes). */
  status: 'gerando' | 'pronto' | 'erro' | 'pergunta';
  parent_id?: string | null;
  report: (AiReportContent & Partial<FormulaProposal> & Partial<AiClarification>) | null;
  error_message: string | null;
  model: string | null;
  queries: Array<{ motivo: string; sql: string; linhas: number | null; erro: string | null }>;
  input_tokens: number | null;
  output_tokens: number | null;
  created_at: string;
  finished_at: string | null;
  /** Quem pediu (perfil). */
  profiles?: { full_name: string | null } | null;
}

const r1 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

function entity(m: IrogEntityMetrics) {
  return {
    nome: m.name,
    irog: r1(m.irogPercent),
    disponibilidade: r1(m.availabilityPercent),
    desempenho: r1(m.performancePercent),
    qualidade: r1(m.qualityPercent),
    meta_irog: r1(m.targetIrogPercent),
    situacao: m.status,
    produzido: r1(m.producedQuantity),
    aprovado: r1(m.approvedQuantity),
    perda: r1(m.lossQuantity),
    minutos_programados: Math.round(m.plannedTimeMinutes),
    minutos_operacao: Math.round(m.operatingTimeMinutes),
    minutos_parada: Math.round(m.downtimeMinutes),
    registros: m.recordsCount,
    pendencias: m.incompleteCount,
  };
}

/** Resume o IROG do período (e do período anterior, para comparar) num pacote enxuto para a IA. */
export function buildIndicatorPack(cur: IrogFactoryOverview, prev: IrogFactoryOverview | null, period: { startDate: string; endDate: string }) {
  const days = (Date.parse(period.endDate) - Date.parse(period.startDate)) / 86_400_000 + 1;
  const c = cur.charts;
  return {
    observacao:
      'Valores do motor IROG do sistema (iguais às telas). Percentuais em %, quantidades na unidade de cada máquina (kg na maior parte), tempos em minutos.',
    fabrica: entity(cur.factory),
    periodo_anterior_mesma_duracao: prev ? entity(prev.factory) : null,
    maquinas: cur.machines.map(entity),
    setores: cur.sectors.map(entity),
    padroes_provisorios_em_uso: cur.provisionalStandards ?? null,
    por_mes: c.monthlyIrog.map((m) => ({
      mes: m.period,
      irog: r1(m.irog),
      disponibilidade: r1(m.availability),
      desempenho: r1(m.performance),
      qualidade: r1(m.quality),
      realizado: r1(m.realized),
      perda_kg: r1(m.lossKg),
      dias_pendentes: m.pendingDays ?? null,
    })),
    por_semana: days > 21 ? c.weeklyIrog.map((w) => ({ semana: w.period, irog: r1(w.irog), disponibilidade: r1(w.availability), desempenho: r1(w.performance), qualidade: r1(w.quality) })) : undefined,
    por_dia:
      days <= 45
        ? c.dailyIrog.map((d) => ({ dia: d.date, irog: r1(d.irog), disponibilidade: r1(d.availability), desempenho: r1(d.performance), qualidade: r1(d.quality), realizado: r1(d.realized) }))
        : undefined,
    por_turno: c.byShift.map((s) => ({ turno: s.name, irog: r1(s.irog), disponibilidade: r1(s.availability), desempenho: r1(s.performance), qualidade: r1(s.quality), realizado: r1(s.realized) })),
    paradas_por_motivo: c.downtimeByReason.slice(0, 20).map((d) => ({ motivo: d.reason, categoria: d.category, minutos: Math.round(d.minutes), ocorrencias: d.occurrences })),
    perdas_por_motivo: c.lossByReason.slice(0, 20).map((l) => ({ motivo: l.reason, categoria: l.category, quantidade: r1(l.quantity) })),
    operadores: (cur.operatorRanking ?? []).slice(0, 25).map((o) => ({
      nome: o.name,
      maquinas: o.machines,
      turnos: o.shiftCount,
      kg_produzido: r1(o.producedKg),
      kg_por_hora_apontada: r1(o.kgPerHour),
      kg_por_hora_de_turno: r1(o.avgKgPerShiftHour),
      meta_kg_h: r1(o.targetKgPerHour),
      desempenho: r1(o.performancePercent),
      aproveitamento: r1(o.utilizationPercent),
      qualidade: r1(o.qualityPercent),
      perda_kg: r1(o.lossKg),
      ieo: r1(o.efficiencyIndexPercent),
    })),
  };
}

function db() {
  if (!supabase) throw new Error('Supabase não configurado.');
  return supabase;
}

export async function requestAiReport(payload: {
  tipo?: 'relatorio' | 'formula';
  /** Pedido anterior, quando este responde a uma pergunta da IA. */
  anterior?: string;
  pergunta: string;
  periodo: { inicio: string; fim: string };
  escopo: string;
  indicadores: unknown;
}): Promise<string> {
  const { data, error } = await db().functions.invoke('relatorio-ia', { body: payload });
  if (error) {
    // Erros da função vêm com { erro } no corpo.
    let msg = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.erro) msg = body.erro;
    } catch {
      /* corpo não era JSON */
    }
    throw new Error(msg);
  }
  return (data as { id: string }).id;
}

const REPORT_COLUMNS = '*, profiles(full_name)';

export async function getAiReport(id: string): Promise<AiReportRow | null> {
  const { data, error } = await db().from('ai_reports').select(REPORT_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as AiReportRow | null;
}

/** Histórico permanente (não há exclusão): admin/TI/diretoria recebem os pedidos de todos. */
export async function listAiReports(kind: 'relatorio' | 'formula' = 'relatorio', limit = 300): Promise<AiReportRow[]> {
  const { data, error } = await db().from('ai_reports').select(REPORT_COLUMNS).eq('kind', kind).order('created_at', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as AiReportRow[];
}

/** Espera a IA terminar um pedido (consulta ai_reports a cada 3 s, até 8 min). */
export async function waitAiReport(id: string, onProgress: (queries: number) => void): Promise<AiReportRow> {
  const started = Date.now();
  while (Date.now() - started < 8 * 60_000) {
    await new Promise((r) => setTimeout(r, 3000));
    const row = await getAiReport(id);
    if (!row) throw new Error('O pedido sumiu do histórico.');
    if (row.status === 'gerando') {
      onProgress(row.queries?.length ?? 0);
      continue;
    }
    if (row.status === 'erro') throw new Error(row.error_message || 'A IA não conseguiu concluir.');
    return row;
  }
  throw new Error('A IA demorou demais. Veja no histórico daqui a pouco.');
}

// ---------- Fórmulas e Metas ----------

export async function listFormulas(): Promise<CustomFormula[]> {
  const { data, error } = await db().from('custom_formulas').select('*').eq('active', true).order('sort_order').order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as CustomFormula[];
}

export async function saveFormula(f: {
  name: string;
  request: string;
  explanation: string;
  sql: string;
  unit: string;
  decimals: number;
  goal_value: number | null;
  goal_direction: 'maior' | 'menor';
  path_to_goal: string[];
  notes: string[];
  ai_report_id: string | null;
}): Promise<void> {
  const { error } = await db().from('custom_formulas').insert(f);
  if (error) throw new Error(error.message);
}

export async function updateFormula(id: string, patch: Partial<Pick<CustomFormula, 'name' | 'goal_value' | 'goal_direction' | 'unit' | 'decimals'>>): Promise<void> {
  const { error } = await db().from('custom_formulas').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Arquiva o indicador (sai da tela, mas continua salvo no banco com quem e quando arquivou). */
export async function archiveFormula(id: string): Promise<void> {
  const { data: auth } = await db().auth.getUser();
  const { error } = await db()
    .from('custom_formulas')
    .update({ active: false, archived_at: new Date().toISOString(), archived_by: auth.user?.id ?? null })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

/** Ids dos pedidos de cálculo que viraram indicador (inclusive arquivados). */
export async function listSavedFormulaRequestIds(): Promise<Set<string>> {
  const { data, error } = await db().from('custom_formulas').select('ai_report_id, active').not('ai_report_id', 'is', null);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r: { ai_report_id: string }) => r.ai_report_id));
}

/** Calcula a fórmula no período (sem IA). */
export async function calculateFormula(sql: string, period: { startDate: string; endDate: string }): Promise<FormulaResultRow[]> {
  const { data, error } = await db().rpc('formula_calcular', { p_sql: sql, p_inicio: period.startDate, p_fim: period.endDate });
  if (error) throw new Error(error.message);
  return (data ?? []) as FormulaResultRow[];
}

export { goalStatus } from './formulaGoal';
