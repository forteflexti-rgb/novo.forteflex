import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, ShieldAlert } from 'lucide-react';
import type { CatalogData } from '../../types';
import { api } from '../../lib/api';
import { analyzeDataQuality, type DataIssueSeverity } from '../../lib/analytics/dataQuality';
import { useGlobalFilters } from '../../context/GlobalFiltersContext';
import { KpiCard, SectionCard, StatusBadge } from '../ui/EnterprisePrimitives';

export function DataQualityView({ catalog }: { catalog: CatalogData }) {
  const { filters } = useGlobalFilters();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<'all' | DataIssueSeverity>('all');
  const [events, setEvents] = useState<any[]>([]);
  const [downtimes, setDowntimes] = useState<any[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getProductionRecords({ startDate: filters.startDate, endDate: filters.endDate, includeDemo: false }),
      api.getDowntimes(),
    ])
      .then(([recs, dts]) => {
        if (!active) return;
        const mappedEvents = (recs.records ?? []).map((r: any) => ({
          id: r.id,
          resource_id: r.resource_id || r.line_id,
          product_id: r.product_id,
          production_date: r.production_date,
          started_at: r.started_at ?? null,
          ended_at: r.ended_at ?? null,
          net_weight_kg: r.produced_quantity,
          operator_name: r.operator_names || r.operator_name || null,
          source: r.source || 'manual',
        }));
        const reasonMap = new Map((catalog.downtimeReasons ?? []).map((dr) => [dr.id, dr.is_planned]));
        const mappedDowntimes = (dts.downtimes ?? []).map((d: any) => ({
          id: d.id,
          resource_id: d.resource_id ?? d.machine_id ?? null,
          production_date: d.production_date ?? null,
          duration_minutes: Number(d.duration_minutes ?? 0),
          reason_id: d.reason_id ?? null,
          is_planned: d.reason_id && reasonMap.has(d.reason_id) ? reasonMap.get(d.reason_id)! : null,
          source: d.source ?? 'manual',
        }));
        setEvents(mappedEvents);
        setDowntimes(mappedDowntimes);
      })
      .catch((err: any) => {
        if (active) setError(err.message || 'Erro ao carregar auditoria de qualidade de dados.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters.startDate, filters.endDate, catalog.downtimeReasons]);

  const summary = useMemo(
    () =>
      analyzeDataQuality({
        events,
        downtimes,
        period: { from: filters.startDate, to: filters.endDate },
        standards: (catalog.cycleStandards ?? []).map((s: any) => ({
          id: s.id,
          resource_id: s.machine_id,
          product_id: s.product_id || null,
          source: s.source || '',
        })),
      }),
    [events, downtimes, catalog.cycleStandards, filters.startDate, filters.endDate],
  );

  const visibleIssues = useMemo(
    () => summary.issues.filter((i) => severityFilter === 'all' || i.severity === severityFilter),
    [summary.issues, severityFilter],
  );

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Saúde dos Registros"
          value={summary.healthScorePercent !== null ? `${summary.healthScorePercent}%` : '—'}
          subtitle={`${summary.totalEventsAnalyzed} registro(s) analisado(s) no período`}
          tone={summary.criticalCount === 0 ? 'success' : 'warning'}
        />
        <KpiCard
          label="Alertas Críticos"
          value={summary.criticalCount}
          subtitle="Bloqueiam cálculo ou exigem correção"
          tone={summary.criticalCount > 0 ? 'danger' : 'success'}
        />
        <KpiCard
          label="Avisos & Provisórios"
          value={summary.warningCount}
          subtitle={`${summary.provisionalStandardsCount} padrão(ões) P90 provisório(s)`}
          tone={summary.warningCount > 0 ? 'warning' : 'default'}
        />
        <KpiCard
          label="Padrões com origem informada"
          value={`${summary.officialStandardsCount} / ${summary.provisionalStandardsCount}`}
          subtitle="Sem indicação de provisório / Provisórios"
          tone="info"
        />
      </div>

      <SectionCard
        title="Quarentena Lógica & Diagnóstico de Inconsistências"
        subtitle="Nenhum registro é apagado automaticamente. Inconsistências são sinalizadas para auditoria e correção na origem."
        actions={
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as 'all' | DataIssueSeverity)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">Todas as severidades ({summary.issuesCount})</option>
            <option value="critical">Críticos ({summary.criticalCount})</option>
            <option value="warning">Avisos ({summary.warningCount})</option>
            <option value="info">Informativos ({summary.infoCount})</option>
          </select>
        }
      >
        {visibleIssues.length === 0 ? (
          <div className="py-10 text-center text-sm text-emerald-700 flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6" />
            <span>Nenhuma inconsistência encontrada para os filtros selecionados.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Severidade</th>
                  <th className="py-2.5 px-3 font-semibold">Tipo</th>
                  <th className="py-2.5 px-3 font-semibold">Origem</th>
                  <th className="py-2.5 px-3 font-semibold">Data</th>
                  <th className="py-2.5 px-3 font-semibold">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleIssues.slice(0, 100).map((issue) => (
                  <tr key={issue.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <StatusBadge
                        label={issue.severity === 'critical' ? 'Crítico' : issue.severity === 'warning' ? 'Aviso' : 'Info'}
                        variant={issue.severity === 'critical' ? 'danger' : issue.severity === 'warning' ? 'warning' : 'info'}
                      />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-800">{issue.type}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        {issue.severity === 'critical' ? <ShieldAlert className="w-3.5 h-3.5 text-red-500" /> : <Database className="w-3.5 h-3.5 text-slate-400" />}
                        {issue.entity}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{issue.date || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-700">{issue.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visibleIssues.length > 100 && (
              <div className="mt-3 text-xs text-slate-500 text-right">
                Exibindo os primeiros 100 de {visibleIssues.length} apontamentos.
              </div>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
