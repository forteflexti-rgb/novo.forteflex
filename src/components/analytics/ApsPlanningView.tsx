import SharedScenarios from './SharedScenarios';
import React, { useState, useEffect, useMemo } from 'react';
import { CalendarClock, RefreshCw } from 'lucide-react';
import type { CatalogData } from '../../types';
import { planQueue, type PlanningData } from '../../lib/analytics/aps';
import { todayBrt } from '../../lib/periods';
import { readPlanningData } from '../../lib/irog/supabaseApi';
import { KpiCard, SectionCard } from '../ui/EnterprisePrimitives';

const dateLabel = (d: string | null) => (d ? d.split('-').reverse().slice(0, 2).join('/') : '—');
const hours = (n: number | null) =>
  n === null ? 'Pendente' : (n / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' h';
const field = 'block mt-1 rounded-lg border border-slate-200 bg-white p-2 text-sm text-slate-900 max-w-full';

export function ApsPlanningView({ catalog }: { catalog: CatalogData }) {
  const [data, setData] = useState<PlanningData>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError(false);
    readPlanningData()
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [reload]);
  const refresh = (
    <button
      className="inline-flex items-center gap-2 text-blue-700 font-semibold text-sm"
      onClick={() => setReload((v) => v + 1)}
    >
      <RefreshCw size={15} /> Atualizar fila
    </button>
  );
  return data ? (
    <PlanningPanel data={data} catalog={catalog} refresh={refresh} />
  ) : error ? (
    <div role="alert">
      Não foi possível consultar as etapas e os calendários. Confira as permissões da sessão. {refresh}
    </div>
  ) : (
    <p role="status">Consultando etapas e calendários…</p>
  );
}

export function PlanningPanel({
  catalog,
  data,
  refresh,
}: {
  catalog: CatalogData;
  data: PlanningData;
  refresh?: React.ReactNode;
}) {
  const [h, setH] = useState(7),
    [factor, setFactor] = useState(1),
    [priority, setPriority] = useState(''),
    [resource, setResource] = useState(''),
    [query, setQuery] = useState('');
  const [offline, setOffline] = useState('');
  const [first, setFirst] = useState(0);
  const [last, setLast] = useState(0);
  const today = todayBrt();
  const machines = catalog.machines;
  const base = useMemo(() => planQueue(data, machines, today, h), [data, machines, today, h]);
  const plan = useMemo(
    () =>
      factor === 1 && !priority && !offline
        ? base
        : planQueue(
            data,
            machines,
            today,
            h,
            factor,
            priority,
            offline ? { resource: offline, from: base.days[first], until: base.days[last] } : undefined,
          ),
    [data, machines, today, h, factor, priority, base, offline, first, last],
  );
  const risk = (row: (typeof plan.rows)[number]) =>
    !!row.due &&
    (row.due < today ||
      (row.end ? row.end > row.due : row.reason === 'Além do horizonte' && row.due <= plan.days[h - 1]));
  const ops = new Set(plan.rows.map((r) => r.op.order_number));
  const rows = plan.rows.filter(
    (r) =>
      (!resource || (r.resource?.machine.id ?? '?') === resource) && r.op.order_number.includes(query.trim()),
  );
  const original = new Map(base.rows.map((r) => [r.op, r]));
  const changed = plan.rows.filter(
    (r) => r.end !== original.get(r.op)?.end || r.reason !== original.get(r.op)?.reason,
  );
  const missing = plan.rows.filter((r) => !r.resource).length;
  return (
    <div className="space-y-5 text-slate-800">
      <SectionCard
        title="Programação por recurso"
        subtitle="Simulação local em dias completos • horário de São Paulo • sem gravação no Iniflex"
        actions={refresh}
      >
        <div className="flex flex-wrap gap-4 text-xs items-end">
          <label>
            Horizonte
            <select
              className={field}
              value={h}
              onChange={(e) => {
                setH(+e.target.value);
                setFirst(0);
                setLast(0);
              }}
            >
              {[3, 7, 15, 30].map((n) => (
                <option value={n} key={n}>
                  {n} dias
                </option>
              ))}
            </select>
          </label>
          <label>
            Capacidade
            <select className={field} value={factor} onChange={(e) => setFactor(+e.target.value)}>
              {[0.5, 0.75, 0.9, 1, 1.1, 1.25].map((n) => (
                <option key={n} value={n}>
                  {Math.round(n * 100)}%
                </option>
              ))}
            </select>
          </label>
          <label>
            Priorizar OP
            <select className={field} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="">Por prazo</option>
              {[...ops].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Simular máquina parada
            <select className={field} value={offline} onChange={(e) => setOffline(e.target.value)}>
              <option value="">Nenhuma</option>
              {base.loads.map((m) => (
                <option key={m.machine.id} value={m.machine.id} disabled={m.available == null}>
                  {m.machine.code}
                  {m.available == null ? ' · sem calendário' : ''}
                </option>
              ))}
            </select>
          </label>
          {offline && (
            <>
              <label>
                Primeiro dia
                <select
                  className={field}
                  value={first}
                  onChange={(e) => {
                    setFirst(+e.target.value);
                    setLast(Math.max(last, +e.target.value));
                  }}
                >
                  {base.days.map((d, i) => (
                    <option key={d} value={i}>
                      {dateLabel(d)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Último dia
                <select className={field} value={last} onChange={(e) => setLast(+e.target.value)}>
                  {base.days.map(
                    (d, i) =>
                      i >= first && (
                        <option key={d} value={i}>
                          {dateLabel(d)}
                        </option>
                      ),
                  )}
                </select>
              </label>
            </>
          )}
          <button
            className="p-2 text-blue-700 font-semibold"
            onClick={() => {
              setFactor(1);
              setPriority('');
              setOffline('');
              setFirst(0);
              setLast(0);
            }}
          >
            Restaurar cenário
          </button>
        </div>
        <SharedScenarios
          scenario={{
            horizon: h,
            factor,
            priority: priority || null,
            resource_id: offline || null,
            first_day: first,
            last_day: last,
          }}
          apply={(v) => {
            if (v.priority && !ops.has(v.priority)) return false;
            const probe = planQueue(data, machines, today, v.horizon, Number(v.factor), v.priority ?? '');
            if (
              v.resource_id &&
              !probe.loads.some((m) => m.machine.id === v.resource_id && m.available != null)
            )
              return false;
            setFactor(Number(v.factor));
            setPriority(v.priority ?? '');
            setH(v.horizon);
            setOffline(v.resource_id ?? '');
            setFirst(v.first_day);
            setLast(v.last_day);
            setResource('');
            setQuery('');
            return true;
          }}
        />
      </SectionCard>
      {(offline || priority || factor !== 1) && (
        <SectionCard
          title="Impacto na fila original"
          subtitle="A simulação altera somente o cenário nesta tela. Paradas ocupam dias completos."
        >
          <p className="text-sm font-semibold">
            {changed.length} etapa(s) com mudança de previsão ou situação ·{' '}
            {new Set(changed.map((r) => r.op.order_number)).size} OP(s)
          </p>
          {changed.length > 0 && (
            <div className="overflow-x-auto max-h-64">
              <table className="text-xs text-left w-full">
                <thead>
                  <tr>
                    {['OP', 'Etapa', 'Máquina', 'Previsão original', 'Novo cenário'].map((v) => (
                      <th className="p-2" key={v}>
                        {v}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {changed.map((r) => {
                    const b = original.get(r.op)!;
                    return (
                      <tr className="border-t" key={data.operations.indexOf(r.op)}>
                        {[
                          r.op.order_number,
                          r.op.step_code,
                          r.op.resource_code,
                          b.reason || dateLabel(b.end),
                          r.reason || dateLabel(r.end),
                        ].map((v, i) => (
                          <td className="p-2" key={i}>
                            {v}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
      {base.loads.some((m) => m.available === null && m.tasks.length > 0) && (
        <p className="p-3 rounded-lg bg-amber-50 text-sm text-amber-900">
          Capacidade indisponível em{' '}
          {base.loads
            .filter((m) => m.available === null && m.tasks.length > 0)
            .map((m) => m.machine.code)
            .join(', ')}
          . Confirme a disponibilidade dos recursos sob demanda antes de prometer prazos.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Ordens em fila"
          value={ops.size}
          subtitle={plan.rows.length + ' etapas abertas • F e P'}
          tone="info"
        />
        <KpiCard
          label="OPs com etapa vencida"
          value={new Set(plan.rows.filter((r) => r.due && r.due < today).map((r) => r.op.order_number)).size}
          subtitle={'Em ' + today.split('-').reverse().join('/')}
        />
        <KpiCard
          label="Etapas em risco ou vencidas"
          value={plan.rows.filter(risk).length}
          subtitle={'Cenário inicial • ' + base.rows.filter(risk).length}
          tone="warning"
        />
        <KpiCard
          label="Recursos sobrecarregados"
          value={plan.loads.filter((m) => m.bottleneck).length}
          subtitle={'Cenário inicial • ' + base.loads.filter((m) => m.bottleneck).length}
        />
      </div>
      <SectionCard
        title="Carga total da fila"
        subtitle="A carga inclui todas as etapas abertas, mesmo as que ultrapassam o horizonte. Saldo negativo indica sobrecarga."
      >
        {missing > 0 && (
          <p className="text-amber-700 text-sm mb-3">
            {missing} etapa(s) sem recurso ativo. Consulte o filtro de recurso no Gantt.
          </p>
        )}
        <div className="overflow-auto">
          <table className="w-full text-sm text-left whitespace-nowrap tabular-nums">
            <thead>
              <tr>
                {['Recurso', 'Etapas', 'Carga', 'Capacidade', 'Saldo', 'Ocupação'].map((s) => (
                  <th className="p-2 text-slate-500" key={s}>
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {plan.loads.map((m) => (
                <tr key={m.machine.id} className="border-t border-slate-100">
                  <td className="p-2">
                    <button
                      onClick={() => {
                        setResource(m.machine.id);
                        setQuery('');
                      }}
                      className="text-blue-700 font-semibold"
                    >
                      {m.machine.code} · {m.machine.name}
                    </button>
                  </td>
                  <td>{m.tasks.length}</td>
                  <td>{hours(m.load)}</td>
                  <td>{hours(m.available)}</td>
                  <td>{hours(m.available === null || m.load === null ? null : m.available - m.load)}</td>
                  <td className={m.bottleneck ? 'font-bold text-rose-700' : ''}>
                    {m.percent === null
                      ? m.available === 0
                        ? 'Sem capacidade'
                        : 'Pendente'
                      : m.percent.toFixed(1) + '%'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
      <SectionCard
        title="Gantt por recurso"
        subtitle="Azul indica a janela do Iniflex. Verde indica as horas alocadas na simulação. As datas de prazo pertencem à etapa."
      >
        <div className="flex flex-wrap items-end gap-3 mb-4 text-xs">
          <label>
            Recurso
            <select className={field} value={resource} onChange={(e) => setResource(e.target.value)}>
              <option value="">Todos</option>
              <option value="?">Sem recurso ativo</option>
              {plan.loads.map((m) => (
                <option key={m.machine.id} value={m.machine.id}>
                  {m.machine.code} · {m.machine.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Buscar OP
            <input className={field} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <span className="flex items-center gap-1 p-2">
            <CalendarClock size={16} />
            {rows.length} etapas
          </span>
        </div>
        <div className="overflow-auto max-h-[540px]">
          <table className="w-full text-left whitespace-nowrap text-xs tabular-nums">
            <thead className="sticky top-0 bg-slate-50 z-10">
              <tr>
                {[
                  'OP / Etapa',
                  'Máquina',
                  'Prazo',
                  'Fim simulado',
                  'Situação',
                  ...plan.days.map(dateLabel),
                ].map((s) => (
                  <th className="p-2" key={s}>
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={JSON.stringify([r.op.order_number, r.op.step_code, r.op.resource_code])}
                  className="border-t border-slate-200"
                >
                  <td className="sticky left-0 bg-white p-2 font-semibold">
                    {r.op.order_number} / {r.op.step_code}
                  </td>
                  <td>{r.op.resource_code}</td>
                  <td title={r.due ?? ''}>{dateLabel(r.due)}</td>
                  <td>{dateLabel(r.end)}</td>
                  <td className={'p-2 ' + (risk(r) ? 'text-rose-700 font-bold' : '')}>
                    {r.reason || (risk(r) ? 'Prazo em risco' : !r.due ? 'Sem prazo' : 'Dentro do prazo')}
                  </td>
                  {plan.days.map((d, i) => (
                    <td key={d} className="min-w-16 px-1 border-l border-slate-100">
                      <div
                        className={
                          'h-1 rounded ' +
                          (r.start && r.due && r.start <= d && d <= r.due ? 'bg-blue-500' : '')
                        }
                      />
                      <div
                        className={
                          'text-center py-1 mt-1 rounded ' +
                          (r.allocation[i] ? 'bg-emerald-100 text-emerald-900' : 'text-slate-400')
                        }
                      >
                        {r.allocation[i] ? hours(r.allocation[i]) : '·'}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="text-sm p-4">Nenhuma etapa aberta visível para esta seleção.</p>}
        <p className="text-xs mt-4 leading-5 text-slate-600">
          Estimativa com tempo integral das etapas, inclusive as iniciadas. Primeiro as iniciadas, depois a
          prioridade escolhida e o prazo. Etapas sucessivas começam no próximo dia disponível após a anterior.
          O cenário usa até 24 h por dia e não verifica materiais ou setup adicional. Pendências podem
          subestimar a carga e o risco.
        </p>
      </SectionCard>
    </div>
  );
}
