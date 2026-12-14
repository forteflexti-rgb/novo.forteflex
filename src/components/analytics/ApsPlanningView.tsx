import React, { useMemo, useState } from 'react';
import { CalendarClock, Gauge, Sliders, AlertTriangle } from 'lucide-react';
import type { CatalogData } from '../../types';
import { analyzeMachineLoad } from '../../lib/analytics/aps';
import { KpiCard, SectionCard, StatusBadge } from '../ui/EnterprisePrimitives';

export function ApsPlanningView({ catalog }: { catalog: CatalogData }) {
  const [horizonDays, setHorizonDays] = useState(7);
  const [capacityMultiplier, setCapacityMultiplier] = useState(1.0);
  const today = new Date().toISOString().slice(0, 10);

  const summary = useMemo(
    () =>
      analyzeMachineLoad({
        today,
        horizonDays,
        capacityMultiplier,
        machines: catalog.machines ?? [],
        orders: catalog.orders ?? [],
        calendars: catalog.calendars ?? [],
        standards: catalog.cycleStandards ?? [],
      }),
    [today, horizonDays, capacityMultiplier, catalog.machines, catalog.orders, catalog.calendars, catalog.cycleStandards],
  );

  const isSimulated = Math.abs(capacityMultiplier - 1) > 0.001;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600/10 text-blue-700 flex items-center justify-center shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-display font-bold text-slate-900">PCP & APS Analytics — Carga Máquina</h2>
              <StatusBadge
                label={isSimulated ? 'Cenário Simulado (Não altera Iniflex)' : 'Planejamento Oficial'}
                variant={isSimulated ? 'warning' : 'info'}
              />
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Analisa fila de OPs abertas contra a capacidade disponível em calendário. A programação oficial permanece no ERP Iniflex.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
            <span className="font-medium text-slate-700">Horizonte:</span>
            <select
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value))}
              className="bg-transparent font-semibold text-slate-900 focus:outline-none"
            >
              <option value={3}>3 dias</option>
              <option value={7}>7 dias</option>
              <option value={15}>15 dias</option>
              <option value={30}>30 dias</option>
            </select>
          </label>

          <label className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
            <Sliders className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-medium text-slate-700">Simulação Capacidade:</span>
            <select
              value={capacityMultiplier}
              onChange={(e) => setCapacityMultiplier(Number(e.target.value))}
              className="bg-transparent font-semibold text-slate-900 focus:outline-none"
            >
              <option value={0.8}>80% (Redução / Manutenção)</option>
              <option value={1}>100% (Calendário Oficial)</option>
              <option value={1.15}>115% (Hora Extra)</option>
              <option value={1.3}>130% (Turno Adicional)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="OPs em Aberto / Fila" value={summary.totalOpenOrders} subtitle="Ordens open / in_progress" tone="info" />
        <KpiCard
          label="OPs com Prazo Vencido"
          value={summary.totalDelayedOrders}
          subtitle={`Referência: ${today}`}
          tone={summary.totalDelayedOrders > 0 ? 'danger' : 'success'}
        />
        <KpiCard
          label="Recursos em Gargalo (>100%)"
          value={summary.bottleneckCount}
          subtitle={`Janela de ${horizonDays} dia(s)`}
          tone={summary.bottleneckCount > 0 ? 'danger' : 'success'}
        />
        <KpiCard
          label="Modo de Análise"
          value={isSimulated ? `${Math.round(capacityMultiplier * 100)}%` : 'Oficial'}
          subtitle={isSimulated ? 'Simulação isolada em memória' : 'Baseado no calendário vigente'}
          tone={isSimulated ? 'warning' : 'default'}
        />
      </div>

      <SectionCard
        title="Carga Comprometida vs. Capacidade Disponível por Máquina"
        subtitle="Quando não há padrão cadastrado para o recurso, a carga em horas fica zerada e exige cadastro em Administração > Cadastros."
      >
        <div className="space-y-4">
          {summary.machines.map((m) => {
            const pct = m.utilizationPercent ?? 0;
            const barColor =
              m.status === 'gargalo'
                ? 'bg-red-600'
                : m.status === 'atencao'
                  ? 'bg-amber-500'
                  : m.status === 'disponivel'
                    ? 'bg-emerald-600'
                    : 'bg-slate-300';
            return (
              <div key={m.machineId} className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-slate-600" />
                    <span className="font-semibold text-sm text-slate-900">{m.machineName}</span>
                    <span className="font-mono text-xs text-slate-500">({m.machineCode})</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-600">
                      {m.openOrdersCount} OP(s) · {m.delayedOrdersCount} atrasada(s)
                    </span>
                    <StatusBadge
                      label={
                        m.status === 'gargalo'
                          ? 'Gargalo'
                          : m.status === 'atencao'
                            ? 'Atenção (>=85%)'
                            : m.status === 'disponivel'
                              ? 'Capacidade OK'
                              : 'Sem Calendário'
                      }
                      variant={
                        m.status === 'gargalo'
                          ? 'danger'
                          : m.status === 'atencao'
                            ? 'warning'
                            : m.status === 'disponivel'
                              ? 'success'
                              : 'neutral'
                      }
                    />
                  </div>
                </div>

                <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                  <div className={`h-full ${barColor} transition-all`} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>

                <div className="flex flex-wrap justify-between text-xs text-slate-600 tabular-nums">
                  <span>Carga comprometida: {(m.committedMinutes / 60).toFixed(1)} h</span>
                  <span>
                    Disponível ({horizonDays}d): {(m.availableMinutes / 60).toFixed(1)} h · Ocupação:{' '}
                    <strong className="text-slate-900">{m.utilizationPercent !== null ? `${m.utilizationPercent}%` : '—'}</strong>
                  </span>
                </div>
              </div>
            );
          })}
          {summary.machines.length === 0 && (
            <div className="py-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Nenhuma máquina ativa encontrada no catálogo.</span>
            </div>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
