import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, FileCode2, Filter, Search, ShieldCheck } from 'lucide-react';
import {
  INDICATOR_CATALOG,
  type HomologationStatus,
  type IndicatorCategory,
  type IndicatorDefinition,
} from '../../lib/calculations/indicatorCatalog';

const CATEGORIES: Array<'Todas' | IndicatorCategory> = [
  'Todas',
  'MES / IROG',
  'Operadores / IEO',
  'Qualidade & Perdas',
  'PCP / OPs',
  'Planejado / Futuro',
];

const STATUS_META: Record<HomologationStatus, { label: string; className: string; icon: React.ComponentType<{ className?: string }> }> = {
  homologado: {
    label: 'Homologado',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
  },
  pendente_homologacao: {
    label: 'Pendente de Homologação',
    className: 'bg-amber-100 text-amber-900 border-amber-200',
    icon: ShieldCheck,
  },
  planejado: {
    label: 'Planejado (Não Exposto)',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Clock,
  },
};

export function IndicatorDictionaryView() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'Todas' | IndicatorCategory>('Todas');
  const [statusFilter, setStatusFilter] = useState<'all' | HomologationStatus>('all');
  const [selected, setSelected] = useState<IndicatorDefinition>(INDICATOR_CATALOG[0]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return INDICATOR_CATALOG.filter((item) => {
      if (category !== 'Todas' && item.category !== category) return false;
      if (statusFilter !== 'all' && item.homologationStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.formula.toLowerCase().includes(q)
      );
    });
  }, [search, category, statusFilter]);

  const counts = useMemo(
    () => ({
      total: INDICATOR_CATALOG.length,
      implemented: INDICATOR_CATALOG.filter((i) => i.homologationStatus !== 'planejado').length,
      planned: INDICATOR_CATALOG.filter((i) => i.homologationStatus === 'planejado').length,
    }),
    [],
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-600/10 text-teal-800 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-slate-900">
                Central de Dados — Dicionário de Indicadores
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Catálogo oficial de fórmulas, numeradores, denominadores, regras de exclusão, arredondamento e status de homologação.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
              {counts.total} indicadores catalogados
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-medium">
              {counts.implemented} ativos (em homologação)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-600 border border-slate-200 font-medium">
              {counts.planned} planejados
            </span>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, nome ou fórmula..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="relative">
            <Filter className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as 'Todas' | IndicatorCategory)}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  Categoria: {c}
                </option>
              ))}
            </select>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | HomologationStatus)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
          >
            <option value="all">Status: Todos</option>
            <option value="homologado">Somente Homologados</option>
            <option value="pendente_homologacao">Pendente de Homologação</option>
            <option value="planejado">Planejado (Futuro)</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Lista de Indicadores */}
        <div className="lg:col-span-5 space-y-2.5">
          {filtered.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
              Nenhum indicador encontrado para os filtros informados.
            </div>
          ) : (
            filtered.map((item) => {
              const meta = STATUS_META[item.homologationStatus];
              const StatusIcon = meta.icon;
              const isSelected = selected.code === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setSelected(item)}
                  className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/70 border-teal-500 shadow-sm'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                      {item.code}
                    </span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium ${meta.className}`}>
                      <StatusIcon className="w-3 h-3" />
                      {meta.label}
                    </span>
                  </div>
                  <div className="font-semibold text-sm text-slate-900">{item.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 flex items-center justify-between">
                    <span>{item.category}</span>
                    <span className="font-mono">v{item.version}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detalhamento Técnico do Indicador */}
        <div className="lg:col-span-7">
          {selected && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                      {selected.code}
                    </span>
                    <span className="text-xs font-medium text-teal-800 bg-teal-50 px-2 py-0.5 rounded">
                      {selected.category}
                    </span>
                    <span className="text-xs font-mono text-slate-500">Unidade: {selected.unit}</span>
                  </div>
                  <h3 className="text-base font-display font-bold text-slate-900">{selected.name}</h3>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <div>Versão: <span className="font-mono font-semibold text-slate-700">{selected.version}</span></div>
                  <div>Vigência: {selected.effectiveFrom}</div>
                </div>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed">{selected.description}</p>

              <div className="p-3.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto">
                <div className="text-[10px] uppercase tracking-wider text-teal-300 mb-1">Fórmula Oficial</div>
                {selected.formula}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/70">
                  <div className="font-semibold text-slate-800 mb-1">Numerador</div>
                  <div className="text-slate-600 leading-relaxed">{selected.numerator}</div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/70">
                  <div className="font-semibold text-slate-800 mb-1">Denominador</div>
                  <div className="text-slate-600 leading-relaxed">{selected.denominator}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Fonte de Dados</div>
                  <div className="font-mono text-slate-600 bg-slate-50 p-2.5 rounded border border-slate-200/60">
                    {selected.source}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Granularidade & Arredondamento</div>
                  <div className="text-slate-600 bg-slate-50 p-2.5 rounded border border-slate-200/60 space-y-1">
                    <div><span className="font-medium text-slate-700">Grão:</span> {selected.granularity}</div>
                    <div><span className="font-medium text-slate-700">Arredondamento:</span> {selected.roundingPolicy}</div>
                  </div>
                </div>
              </div>

              <div className="text-xs">
                <div className="font-semibold text-slate-800 mb-1.5">Regras de Exclusão & Auditoria</div>
                <ul className="list-disc pl-5 space-y-1 text-slate-600">
                  {selected.exclusionRules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </div>

              <div className="text-xs grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                <div>
                  <span className="font-semibold text-slate-800">Filtros aplicáveis: </span>
                  <span className="text-slate-600">{selected.applicableFilters.join(', ')}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Responsável pela homologação: </span>
                  <span className="text-slate-600">{selected.approvalOwner}</span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-teal-50/60 border border-teal-200/70 text-xs text-teal-900">
                <span className="font-semibold">Memória de cálculo: </span>
                {selected.calculationMemoryNote}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Arquivos de referência:</span>
                {selected.referenceFiles.map((file) => (
                  <span key={file} className="font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                    {file}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
