import { Materials } from './Materials';
import React from 'react';
import { Cpu, Layers, ShieldCheck, Wrench } from 'lucide-react';
import type { CatalogData } from '../../types';
import { SectionCard, StatusBadge } from '../ui/EnterprisePrimitives';

const MES_MODULES = [
  { name: 'Monitoramento & Painel do Recurso', status: 'Ativo por máquina', variant: 'success' as const, detail: 'Integrado via agente fabrica-01 (latência ~20 min).' },
  { name: 'Apontamentos, Paradas & Perdas', status: 'API Iniflex', variant: 'success' as const, detail: 'Apontamentos manuais ficam fora dos indicadores oficiais. Confira a cobertura de paradas e perdas.' },
  { name: 'Gestão de Setups (SMED)', status: 'Parcial', variant: 'warning' as const, detail: 'Perdas de setup isoladas no IEO; falta cronômetro de troca de OP.' },
  { name: 'Consumo de Materiais & Lotes', status: 'Integração parcial', variant: 'neutral' as const, detail: 'Composição disponível por OP. Baixas e lotes ainda sem integração confirmada.' },
  { name: 'Pesagem & Etiquetas', status: 'Aguardando Infraestrutura', variant: 'neutral' as const, detail: 'Sem balanças TCP/serial ou regra MES vs ERP definida.' },
  { name: 'Qualidade CEP (Cp/Cpk) & Manutenção (MTBF/MTTR)', status: 'Planejado', variant: 'neutral' as const, detail: 'Inspeções e manutenção disponíveis. Os índices dependem de medições estruturadas e tempos de falha confirmados.' },
];

const IOT_PROTOCOLS = [
  { protocol: 'OPC UA', mode: 'Somente Leitura', status: 'Planejado', note: 'Recomendado para CLPs modernos.' },
  { protocol: 'Modbus TCP / RTU', mode: 'Somente Leitura', status: 'Planejado', note: 'Para contadores de pulso e sensores.' },
  { protocol: 'MQTT', mode: 'Buffer Local + Heartbeat', status: 'Planejado', note: 'Para gateways de borda com fila offline.' },
];

export function PlatformHubView({ catalog, materials }: { catalog: CatalogData; materials: boolean }) {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
          <Layers className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-display font-bold text-slate-900">
            Hub da Plataforma — MES Complementar, IoT & Governança
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Visão transparente da prontidão operacional, pré-requisitos de automação industrial e postura de segurança/observabilidade.
          </p>
        </div>
      </div>

      <Materials allowed={materials} />
      <SectionCard
        title="Cobertura Modular MES & Pré-requisitos"
        subtitle={`${catalog.machines?.length ?? 0} máquina(s) e ${catalog.products.length} produto(s) ativos no catálogo operacional.`}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {MES_MODULES.map((m) => (
            <div key={m.name} className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-slate-500" />
                  {m.name}
                </span>
                <StatusBadge label={m.status} variant={m.variant} />
              </div>
              <p className="text-slate-600">{m.detail}</p>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="Preparação de Automação Industrial & IoT (Somente Leitura)"
        subtitle="As máquinas da fábrica ainda não possuem rede Ethernet confirmada nem CLPs inventariados. Nenhum comando de controle industrial é enviado."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {IOT_PROTOCOLS.map((p) => (
            <div key={p.protocol} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-blue-600" />
                  {p.protocol}
                </span>
                <StatusBadge label={p.status} variant="info" />
              </div>
              <div className="text-slate-500">Modalidade: {p.mode}</div>
              <p className="text-slate-600">{p.note}</p>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Postura de Segurança & Observabilidade" subtitle="Controles ativos verificados na auditoria técnica.">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-emerald-950">RLS + Zero service_role</div>
              <div className="text-emerald-800 mt-0.5">Todas as tabelas operacionais protegidas por Row Level Security.</div>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-emerald-950">IA Somente Leitura</div>
              <div className="text-emerald-800 mt-0.5">Consultas via ia_consulta (STABLE, SECURITY INVOKER, 8s, 300 linhas).</div>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-emerald-950">Audit Trail & Agente</div>
              <div className="text-emerald-800 mt-0.5">Triggers trg_audit_* e autenticação SHA-256 para fabrica-01.</div>
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
