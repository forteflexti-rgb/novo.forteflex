import React, { useEffect, useState } from 'react';
import { Server } from 'lucide-react';
import { api } from '../../lib/api';
import { AdminPortalSettings } from './AdminPortalSettings';

export function AdminSettingsView() {
  const [health, setHealth] = useState<{
    status: string;
    platform: string;
    database: string;
    supabaseConfigured: boolean;
  } | null>(null);
  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, []);

  return (
    <div className="max-w-4xl space-y-6">
      <AdminPortalSettings />
      <p className="rounded-xl border bg-white p-4">Operação com dados reais. Registros de demonstração ficam fora dos indicadores.</p>
      {/* Infrastructure & Supabase / Vercel Readiness */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Server className="w-5 h-5 text-[#0f2544] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-display font-bold text-[#0f2544]">
              Infraestrutura, Supabase e Hospedagem Vercel
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Configuração técnica do ambiente de persistência e prontidão para deploy em produção.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/50">
            <div className="text-xs text-slate-500">Banco de dados ativo neste servidor</div>
            <div className="font-medium text-slate-900 mt-1">
              SQLite Relacional (persistência local em disco)
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Autenticação via bcrypt + JWT com controle de perfil em todas as rotas.
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/50">
            <div className="text-xs text-slate-500">Integração Supabase (PostgreSQL + RLS)</div>
            <div className="font-medium text-slate-900 mt-1">
              {health?.supabaseConfigured
                ? 'Variáveis VITE_SUPABASE_URL e ANON_KEY configuradas'
                : 'Pronto para conexão (variáveis de ambiente não definidas)'}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Script SQL completo com 9 tabelas e políticas RLS disponível em <span className="font-mono">supabase/schema.sql</span>.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
