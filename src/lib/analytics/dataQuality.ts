/**
 * Motor de Qualidade dos Dados (FASE 04 — Quarentena Lógica, somente leitura).
 * Analisa eventos de produção, perdas, paradas e padrões sem alterar ou apagar registros.
 */

import { MAX_EVENT_MINUTES } from '../irog/engine';

export type DataIssueSeverity = 'critical' | 'warning' | 'info';

export type DataIssueType =
  | 'DURACAO_INVALIDA'
  | 'PESO_AUSENTE'
  | 'SOBREPOSICAO_RECURSO'
  | 'OPERADOR_AUSENTE'
  | 'PRODUTO_NAO_MAPEADO'
  | 'PARADA_SEM_CLASSIFICACAO'
  | 'PADRAO_SEM_ORIGEM'
  | 'PADRAO_PROVISORIO';

export interface DataQualityIssue {
  id: string;
  type: DataIssueType;
  severity: DataIssueSeverity;
  entity: 'production_events' | 'downtime_records' | 'resource_standards';
  recordId: string;
  resourceId: string | null;
  date: string | null;
  message: string;
}

export interface DataQualitySummary {
  totalEventsAnalyzed: number;
  totalStandardsAnalyzed: number;
  provisionalStandardsCount: number;
  officialStandardsCount: number;
  issuesCount: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  healthScorePercent: number | null;
  issues: DataQualityIssue[];
}

export function analyzeDataQuality(input: {
  period?: { from?: string; to?: string };
  events: Array<{
    id: string;
    resource_id: string;
    product_id: string | null;
    production_date: string;
    started_at: string | null;
    ended_at: string | null;
    net_weight_kg: number | null;
    operator_name?: string | null;
    source: string;
  }>;
  downtimes: Array<{
    id: string;
    resource_id: string | null;
    production_date: string | null;
    duration_minutes: number;
    reason_id: string | null;
    is_planned?: boolean | null;
    source?: string | null;
  }>;
  standards: Array<{
    id: string;
    resource_id: string;
    product_id: string | null;
    source?: string | null;
  }>;
}): DataQualitySummary {
  const issues: DataQualityIssue[] = [];
  const realEvents = input.events.filter((e) => e.source !== 'demo' && e.source !== 'iniflex_report_substituido');
  const realDowntimes = input.downtimes.filter((d) => {
    if (d.source === 'demo' || d.source === 'iniflex_report_substituido') return false;
    const { from, to } = input.period ?? {};
    if (!from && !to) return true;
    return !!d.production_date && (!from || d.production_date >= from) && (!to || d.production_date <= to);
  });

  const intervalsByResourceDay = new Map<string, Array<{ id: string; a: number; b: number; date: string; res: string }>>();

  for (const e of realEvents) {
    if (e.net_weight_kg === null || Number(e.net_weight_kg) <= 0) {
      issues.push({
        id: `peso-${e.id}`,
        type: 'PESO_AUSENTE',
        severity: 'warning',
        entity: 'production_events',
        recordId: e.id,
        resourceId: e.resource_id,
        date: e.production_date,
        message: 'Apontamento sem peso líquido (kg) válido — impede qualidade em peso.',
      });
    }
    if (!e.product_id) {
      issues.push({
        id: `prod-${e.id}`,
        type: 'PRODUTO_NAO_MAPEADO',
        severity: 'critical',
        entity: 'production_events',
        recordId: e.id,
        resourceId: e.resource_id,
        date: e.production_date,
        message: 'Apontamento sem produto vinculado no catálogo.',
      });
    }
    if (!e.operator_name?.trim()) {
      issues.push({
        id: `op-${e.id}`,
        type: 'OPERADOR_AUSENTE',
        severity: 'info',
        entity: 'production_events',
        recordId: e.id,
        resourceId: e.resource_id,
        date: e.production_date,
        message: 'Apontamento sem operador identificado (fica fora do IEO).',
      });
    }
    if (e.started_at && e.ended_at) {
      const a = Date.parse(e.started_at);
      const b = Date.parse(e.ended_at);
      const mins = (b - a) / 60000;
      if (!Number.isFinite(mins) || mins < 0 || mins > MAX_EVENT_MINUTES) {
        issues.push({
          id: `dur-${e.id}`,
          type: 'DURACAO_INVALIDA',
          severity: 'critical',
          entity: 'production_events',
          recordId: e.id,
          resourceId: e.resource_id,
          date: e.production_date,
          message: `Duração inválida (${Number.isFinite(mins) ? Math.round(mins) : 'NaN'} min).`,
        });
      } else if (mins > 0) {
        const key = `${e.resource_id}|${e.production_date}`;
        const list = intervalsByResourceDay.get(key) ?? [];
        list.push({ id: e.id, a, b, date: e.production_date, res: e.resource_id });
        intervalsByResourceDay.set(key, list);
      }
    }
  }

  for (const list of intervalsByResourceDay.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((x, y) => x.a - y.a);
    let maxEnd = sorted[0].b;
    let overlapCount = 0;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].a < maxEnd) overlapCount++;
      if (sorted[i].b > maxEnd) maxEnd = sorted[i].b;
    }
    if (overlapCount > 0) {
      issues.push({
        id: `ov-${sorted[0].res}-${sorted[0].date}`,
        type: 'SOBREPOSICAO_RECURSO',
        severity: 'info',
        entity: 'production_events',
        recordId: sorted[0].id,
        resourceId: sorted[0].res,
        date: sorted[0].date,
        message: `${overlapCount} sobreposição(ões) de horário detectada(s) no recurso (tratadas por união/rateio).`,
      });
    }
  }

  for (const d of realDowntimes) {
    if (d.is_planned === null || d.is_planned === undefined) {
      issues.push({
        id: `dt-${d.id}`,
        type: 'PARADA_SEM_CLASSIFICACAO',
        severity: 'critical',
        entity: 'downtime_records',
        recordId: d.id,
        resourceId: d.resource_id,
        date: d.production_date,
        message: 'Parada sem classificação programada/não programada (bloqueia Disponibilidade).',
      });
    }
  }

  let provisionalStandardsCount = 0;
  let officialStandardsCount = 0;
  for (const s of input.standards) {
    const origin = s.source?.trim();
    if (!origin) {
      issues.push({
        id: 'origem-' + s.id, type: 'PADRAO_SEM_ORIGEM', severity: 'warning',
        entity: 'resource_standards', recordId: s.id, resourceId: s.resource_id, date: null,
        message: 'Padrão sem origem. Confirme a fonte com a Engenharia antes de homologar.',
      });
    } else if (/^PROVIS/i.test(origin)) {
      provisionalStandardsCount++;
    } else {
      officialStandardsCount++;
    }
  }
  if (provisionalStandardsCount > 0) {
    issues.push({
      id: 'std-provisorios',
      type: 'PADRAO_PROVISORIO',
      severity: 'warning',
      entity: 'resource_standards',
      recordId: 'resource_standards',
      resourceId: null,
      date: null,
      message: `${provisionalStandardsCount} padrão(ões) provisório(s) (P90) aguardando substituição oficial da Engenharia.`,
    });
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;
  const total = realEvents.length;
  const blocking = issues.filter((i) => i.severity === 'critical' && i.entity === 'production_events').length;
  const healthScorePercent = total > 0 ? Math.max(0, Math.round(((total - blocking) / total) * 1000) / 10) : null;

  return {
    totalEventsAnalyzed: total,
    totalStandardsAnalyzed: input.standards.length,
    provisionalStandardsCount,
    officialStandardsCount,
    issuesCount: issues.length,
    criticalCount,
    warningCount,
    infoCount,
    healthScorePercent,
    issues,
  };
}
